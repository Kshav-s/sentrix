"""Build the standalone HTML report: one file, no network needed."""
from __future__ import annotations

import json
from pathlib import Path

import jinja2
import pandas as pd
from plotly.offline import get_plotlyjs

from . import predict
from .common import PROCESSED, REPORTS, config, utcnow
from .model import MODELS

SOURCES = {"lihkg": "LIHKG", "aastocks": "AAStocks reader votes", "naver": "Naver Finance", "daum": "Daum Finance"}


def _read(name: str) -> pd.DataFrame:
    p = PROCESSED / f"{name}.parquet"
    return pd.read_parquet(p) if p.exists() else pd.DataFrame()


def _local(ts, exchange: str) -> str:
    tz = config()["exchanges"][exchange]["tz"]
    return f"{pd.Timestamp(ts).tz_convert(tz):%a %d %b, %H:%M} {'HKT' if exchange == 'HKEX' else 'KST'}"


def money(x, currency: str) -> str:
    if pd.isna(x):
        return "–"
    return f"{x:,.0f}" if currency == "KRW" else f"{x:,.2f}"


def reader_votes() -> pd.DataFrame:
    """Share of bullish votes per ticker in the newest reading."""
    v = _read("votes")
    if v.empty:
        return pd.DataFrame(columns=["votes", "bullish_share"])
    v = v[v["collected_utc"] >= v["collected_utc"].max() - pd.Timedelta(hours=1)]
    g = v.groupby("symbol")[["bullish", "bearish"]].sum()
    votes = g["bullish"] + g["bearish"]
    return pd.DataFrame(dict(votes=votes, bullish_share=g["bullish"] / votes.where(votes > 0)))


def _sources() -> list[dict]:
    posts, cov, news, out = _read("posts"), _read("coverage"), _read("news"), []
    for ex, e in config()["exchanges"].items():
        for s in e["sources"]:
            on_hold = s in ("naver", "daum") and not config()["korean_boards_approved"]
            row = dict(exchange=ex, source=SOURCES[s], latest=None, historical=None, span="–",
                       state="On hold: checking whether this site may be used" if on_hold else "Not collected yet")
            if s == "daum" and not config()["daum_authorised_method"]:
                row["state"] = "Proposed source. Not collected: no authorised method yet"
            v = _read("votes") if s == "aastocks" else pd.DataFrame()
            if len(v):
                times, n = v["collected_utc"], v["reading"].nunique()
                row.update(latest=int(v.loc[v["reading"] == v.loc[times.idxmax(), "reading"], "item_id"].nunique()),
                           span=f"{times.min():%d %b} to {times.max():%d %b %Y}",
                           state=f"{n} reading{'s' if n > 1 else ''} of votes on news items. Shown only, not used in predictions")
            c = cov[cov["source"] == s] if len(cov) else cov
            if len(c):
                p = posts[posts["source"] == s]
                row.update(latest=int((p["window"] == "latest").sum()), historical=int((p["window"] == "historical").sum()),
                           span=f"{c['start_utc'].min():%d %b} to {c['end_utc'].max():%d %b %Y}",
                           state="Full window" if c["complete"].all() else "Partly capped: counts are minimums")
            out.append(row)
        n = news[news["exchange"] == ex] if len(news) else news
        out.append(dict(exchange=ex, source="News (Exa)", latest=len(n) or None, historical=None,
                        span=f"{n['available_utc'].min():%d %b} to {n['available_utc'].max():%d %b %Y}" if len(n) else "–",
                        state="Collected" if len(n) else "Not collected yet"))
    return out


def _charts(assets: pd.DataFrame) -> dict:
    t, out = predict.load(), {}
    for a in assets.to_dict("records"):
        d = t["daily"][t["daily"]["symbol"] == a["symbol"]].tail(126)
        item = dict(name=a["name"], currency=a["currency"], dates=[str(x) for x in d["session"]], close=d["close"].round(4).tolist(),
                    support=None if pd.isna(a["support"]) else a["support"],
                    resistance=None if pd.isna(a["resistance"]) else a["resistance"], sent_t=[], sent_v=[], sent_n=[])
        p = t["posts"][(t["posts"]["symbol"] == a["symbol"]) & (t["posts"]["window"] == "latest")]
        if len(p):
            day = p["created_utc"].dt.tz_convert(config()["exchanges"][a["exchange"]]["tz"]).dt.date
            g = p.groupby(day)["score"].agg(["mean", "size"])
            item.update(sent_t=[str(x) for x in g.index], sent_v=g["mean"].round(3).tolist(), sent_n=g["size"].tolist())
        out[a["symbol"]] = item
    return out


def build() -> Path:
    assets = predict.asset_table()
    scores, status, links = _read("scores"), _read("comparison_status"), _read("links")
    scores = scores[scores["n"] > 0].assign(model_name=lambda d: d["model"].map(MODELS))
    long, window = (scores[scores["experiment"] == e] for e in ("long", "window"))
    # One row per exchange and horizon: every test prediction, both models side by side.
    window = window[window["segment"] == "all_tests"]
    order = {"HKEX": 0, "KRX": 1}
    window = window.sort_values(["horizon", "exchange"], key=lambda c: c.map({**order, "hour": 0, "day": 1}), kind="stable")
    ps = window[window["model"] == "price_sentiment"].merge(status[["horizon", "exchange", "enough"]], on=["horizon", "exchange"])
    tested = ps[ps["enough"].astype(bool)]
    helped = [dict(horizon=r.horizon, exchange=r.exchange) for r in tested.itertuples() if r.gain_lo > 0]
    overall = long[long["exchange"] == "All"].set_index("horizon")
    words = {"hour": "the next trading hour", "day": "the next close"}
    beat = [words[h] for h in words if overall.at[h, "skill_lo"] > 0]
    checked = predict.verify() if predict.LOG.exists() else pd.DataFrame()
    if len(checked):
        checked = checked.groupby("horizon").agg(n=("err_pct", "size"), err=("err_pct", "mean"),
                                                 base=("no_change_err_pct", "mean"), inside=("in_range", "mean"))
    exchanges, votes = [], reader_votes()
    assets = assets.join(votes, on="symbol")
    for ex, e in config()["exchanges"].items():
        rows = assets[assets["exchange"] == ex]
        if rows["mentions"].notna().any():
            rows = rows.sort_values(["mentions", "sentiment"], ascending=False, na_position="last")
        exchanges.append(dict(key=ex, currency=e["currency"], rows=rows.to_dict("records"),
                              has_posts=bool(rows["mentions"].notna().any()), has_votes=bool(rows["votes"].notna().any()), has_mood=bool(rows["sentiment"].notna().any()),
                              as_of=_local(rows["as_of"].max(), ex), hour=_local(rows["hour_target_utc"].iloc[0], ex),
                              day=_local(rows["day_target_utc"].iloc[0], ex)))
    env = jinja2.Environment(loader=jinja2.FileSystemLoader(Path(__file__).parent), autoescape=True,
                             trim_blocks=True, lstrip_blocks=True)
    env.filters["money"], env.globals["isna"] = money, pd.isna
    html = env.get_template("report.html.j2").render(
        generated=f"{utcnow():%d %b %Y, %H:%M} UTC", exchanges=exchanges, sources=_sources(), beat=beat, words=words,
        overall=overall.to_dict("index"), long=long.to_dict("records"), window=window.to_dict("records"),
        status=status.to_dict("records"), links=links.to_dict("records"), helped=helped, n_tested=len(tested), evaluation=_read("sentiment_eval").to_dict("records"), engine=config()["sentiment_engine"],
        any_sentiment=bool(assets["sentiment"].notna().any()), checked=checked.to_dict("index") if len(checked) else {},
        plotly=get_plotlyjs(), data=json.dumps(_charts(assets), ensure_ascii=False, allow_nan=False).replace("</", "<\\/"))
    REPORTS.mkdir(exist_ok=True)
    path = REPORTS / "report.html"
    path.write_text(html, encoding="utf-8")
    return path
