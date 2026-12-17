"""Collect everything the interactive dashboard shows and write it as one offline HTML file.

Post texts are left out on purpose: the boards' terms do not allow republishing them, and the file is easy to
share. Posts appear as hourly counts and average mood. News appears as headlines with links.
"""
from __future__ import annotations

import base64
import json
from pathlib import Path
from urllib.parse import urlsplit

import jinja2
import numpy as np
import pandas as pd
import yaml
from plotly.offline import get_plotlyjs

from . import features as F
from . import model as M
from . import predict
from .common import DATA, EVAL, PROCESSED, REPORTS, ROOT, config, tickers, utcnow
from .report import SOURCES, reader_votes
from .sentiment.compare import IDENTITY
from .sentiment.evaluate import LABELS

MOOD_EDGE = 0.1      # |score| below this counts as neutral, the same edge the report uses
HOURLY_SESSIONS = 45
WEB = Path(__file__).parent / "web"
ASSETS = Path(__file__).parent / "assets"
JS_ORDER = [
    "core.js",
    "charts.js",
    "views/overview.js",
    "views/stock.js",
    "views/mood.js",
    "views/news.js",
    "views/tests.js",
    "views/audit.js",
    "views/korean.js",
    "main.js",
]
LOGO_MIME = {".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}


def _read(name: str) -> pd.DataFrame:
    p = PROCESSED / f"{name}.parquet"
    return pd.read_parquet(p) if p.exists() else pd.DataFrame()


def _clean(x):
    """JSON has no NaN: missing values become null, never zero."""
    if isinstance(x, dict):
        return {k: _clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple, np.ndarray)):
        return [_clean(v) for v in x]
    if isinstance(x, (bool, np.bool_)):
        return bool(x)
    if x is None or x is pd.NaT or isinstance(x, float) and not np.isfinite(x):
        return None
    if isinstance(x, (float, np.floating)):
        return None if not np.isfinite(x) else float(f"{x:.6g}")
    if isinstance(x, np.integer):
        return int(x)
    if isinstance(x, pd.Timestamp):
        return x.isoformat()
    return x


def _records(df: pd.DataFrame) -> list[dict]:
    return _clean(df.to_dict("records"))


def _local(ts: pd.Series, tz: str, fmt: str = "%Y-%m-%d %H:%M") -> list[str]:
    return ts.dt.tz_convert(tz).dt.strftime(fmt).tolist()


def _shown(news: pd.DataFrame) -> pd.Series:
    """When to show an article. A date without a time is held back until that day ends, so step back into the day itself."""
    tz = news["exchange"].map(lambda e: config()["exchanges"][e]["tz"])
    late = pd.Series([a.tz_convert(z) == a.tz_convert(z).normalize() for a, z in zip(news["available_utc"], tz)], index=news.index, dtype=bool)
    at = news["available_utc"] - pd.to_timedelta(late.astype(int), unit="min")
    return at.where(at <= news["collected_utc"], news["collected_utc"])


def _assets(t: dict) -> list[dict]:
    a = predict.asset_table().join(reader_votes(), on="symbol")
    news = t["news"].groupby("symbol")["score"].agg(news="size", news_mood="mean") if len(t["news"]) else pd.DataFrame(columns=["news", "news_mood"])
    a = a.join(news, on="symbol")
    for c in ("as_of", "hour_target_utc", "day_target_utc"):
        a[c] = [pd.Timestamp(v).tz_convert(config()["exchanges"][e]["tz"]).strftime("%a %d %b, %H:%M") for v, e in zip(a[c], a["exchange"])]
    return _records(a)


def _prices(t: dict) -> dict:
    out = {}
    for a in tickers():
        tz = config()["exchanges"][a["exchange"]]["tz"]
        d = t["daily"][t["daily"]["symbol"] == a["symbol"]]
        b = t["bars"][t["bars"]["symbol"] == a["symbol"]]
        b = b[b["session"].isin(sorted(b["session"].unique())[-HOURLY_SESSIONS:])]
        out[a["symbol"]] = _clean(dict(day=[str(x) for x in d["session"]], open=(d["open"] if "open" in d.columns else d["close"]).tolist(), close=d["close"].tolist(), high=d["high"].tolist(), low=d["low"].tolist(),
                                       volume=d["volume"].tolist(), hour=_local(b["close_utc"], tz), hour_close=b["close"].tolist()))
    return out


def _mood(t: dict) -> list[dict]:
    """Posts and news per stock and local hour: counts, summed score, and how many lean each way."""
    rows = []
    for kind, df, when in (("posts", t["posts"], "created_utc"), ("news", t["news"].assign(shown=_shown(t["news"])), "shown")):
        if df.empty:
            continue
        if kind == "posts":
            df = df[df["window"] == "latest"]
        ex = {a["symbol"]: a["exchange"] for a in tickers()}
        for s, g in df.groupby("symbol"):
            hour = g[when].dt.tz_convert(config()["exchanges"][ex[s]]["tz"]).dt.strftime("%Y-%m-%d %H:00")
            x = g.groupby(hour)["score"].agg(n="size", total="sum", up=lambda v: (v > MOOD_EDGE).sum(), down=lambda v: (v < -MOOD_EDGE).sum())
            rows += [[kind, s, h, int(r.n), round(float(r.total), 3), int(r.up), int(r.down)] for h, r in zip(x.index, x.itertuples())]
    return rows


def _news(t: dict) -> list[dict]:
    n = t["news"].assign(shown=_shown(t["news"])).sort_values("shown", ascending=False)
    zone = {a["symbol"]: config()["exchanges"][a["exchange"]]["tz"] for a in tickers()}
    return [dict(s=r.symbol, title=r.title[:180], url=r.url if urlsplit(r.url).scheme in ("http", "https") else "",
                 site=(urlsplit(r.url).hostname or "").removeprefix("www."), lang=r.lang, score=round(float(r.score), 3),
                 at=r.shown.tz_convert(zone[r.symbol]).strftime("%Y-%m-%d %H:%M"), timed=r.available_utc <= r.shown)
            for r in n.itertuples()] if len(n) else []


def _tests(t: dict) -> dict:
    """Every test prediction behind the comparison, and every row behind the sentiment links."""
    preds, links = [], []
    for h in ("hour", "day"):
        rows = F.add_sentiment(F.price_table(t["bars"], t["daily"], h), t["posts"], t["news"], t["coverage"])
        for ex in sorted(rows["exchange"].unique()):
            tz = config()["exchanges"][ex]["tz"]
            r, feats = M.sentiment_rows(rows[rows["y"].notna() & (rows["exchange"] == ex)])
            if r.empty:
                continue
            actual = (np.exp(r["y"] * r["vol"]) - 1) * 100
            for i, when in zip(r.index, _local(r["cutoff_utc"], tz)):
                links.append([h, ex, r.at[i, "symbol"], when, *(r.at[i, f] if f in feats else None for f in (*F.SENT, F.NEWS)), actual[i]])
            ses = sorted(r["session"].unique())
            if len(ses) <= M.MIN_TRAIN_SESSIONS:
                continue
            a, b = (M.walk_forward(r, cols, r["session"], ses[M.MIN_TRAIN_SESSIONS]) for cols in (F.PRICE, [*F.PRICE, *feats]))
            for i, when in zip(r.index, _local(r["target_utc"], tz)):
                if pd.notna(a[i]):
                    preds.append([h, ex, r.at[i, "symbol"], when, r.at[i, "close"], r.at[i, "target_close"],
                                  *((np.exp(p[i] * r.at[i, "vol"]) - 1) * 100 for p in (a, b)), actual[i]])
    return _clean(dict(preds=preds, links=links))


def _baselines() -> list[dict]:
    out = []
    for f in sorted((DATA / "baselines").glob("*/scores.csv"), key=lambda p: p.stat().st_mtime):
        s = pd.read_csv(f)
        s = s[(s["experiment"] == "window") & (s["segment"] == "all_tests") & (s["n"] > 0)]
        out.append(dict(name=f.parent.name, rows=_records(s[["horizon", "exchange", "model", "n", "n_cutoffs", "mae", "mae_no_change", "skill", "skill_lo", "skill_hi", "gain", "gain_lo", "gain_hi", "verdict"]])))
    return out


def _findings() -> dict:
    files = sorted((ROOT / "docs").glob("audit_*.yaml"))
    return yaml.safe_load(files[-1].read_text(encoding="utf-8")) if files else {"date": None, "findings": []}


def _sources() -> list[dict]:
    posts, news, cov, votes = _read("posts"), _read("news"), _read("coverage"), _read("votes")
    out = []
    for ex, e in config()["exchanges"].items():
        for s in e["sources"]:
            n = int(((posts["source"] == s) & (posts["window"] == "latest")).sum()) if len(posts) else 0
            c = cov[cov["source"] == s] if len(cov) else cov
            note = "Delivering posts" if n else "Proposed source. Not collected: no authorised method yet" if s == "daum" else "Nothing collected"
            if s == "aastocks" and len(votes):
                n, note = int(votes["item_id"].nunique()), "Vote totals, read once. Not used in predictions"
            out.append(dict(exchange=ex, source=SOURCES[s], items=n, note=note, full=bool(len(c) and c["complete"].all())))
        out.append(dict(exchange=ex, source="News (Exa)", items=int((news["exchange"] == ex).sum()) if len(news) else 0, note="Delivering articles", full=True))
    return out


def _korean(top: int = 20) -> dict | None:
    """The Korean engines on every post: how often they differ, how unsure they are, and the least certain posts (no texts)."""
    k = _read("korean_posts")
    if k.empty:
        return None
    bands, notes_file = _read("korean_bands"), EVAL / "korean_post_notes.csv"
    edge = float(bands.set_index("band").at["high", "lo"]) if "high" in set(bands.get("band", [])) else None
    k["high"] = k["uncertainty"] >= edge if edge else np.nan
    cross = k.groupby(["nli", "forum"])["uncertainty"].agg(["size", "mean"])
    cell = lambda a, b, c: cross.at[(a, b), c] if (a, b) in cross.index else 0 if c == "size" else None  # noqa: E731
    e = _read("forum_engines")
    m = sum(np.array(json.loads(x)) for x in e.loc[e["engine"] == "nli", "matrix"]) if len(e) else np.zeros((3, 3), int)
    answers = [dict(answer=a, n=int((k["nli"] == a).sum()), uncertainty=k.loc[k["nli"] == a, "uncertainty"].mean(), labelled=int(m[:, i].sum()),
                    agree=m[i, i] / m[:, i].sum() if m[:, i].sum() else None, bearish=int(m[0, i])) for i, a in enumerate(LABELS)]
    stocks = k.groupby("symbol").agg(n=("high", "size"), now=("nli_score", "mean"), benchmark=("forum_score", "mean"), high=("high", "mean"), opposite=("opposite", "mean"))
    notes = pd.read_csv(notes_file, dtype=str).set_index("post_id") if notes_file.exists() else pd.DataFrame(columns=["english", "hard"])
    worst = k.sort_values("uncertainty", ascending=False, kind="stable").drop_duplicates(["symbol", "nli_score", "forum_score"]).head(top)
    worst = worst.join(notes, on="post_id").assign(at=lambda d: _local(d["created_utc"], "Asia/Seoul"))
    worst["url"] = worst["url"].where(worst["url"].str.startswith("https://"), "")
    return dict(n=len(k), differ=(k["nli"] != k["forum"]).mean(), opposite=k["opposite"].mean(), high=k["high"].mean() if edge else None, edge=edge,
                cross=[[int(cell(a, b, "size")) for b in LABELS] for a in LABELS], unsure=[[cell(a, b, "mean") for b in LABELS] for a in LABELS],
                answers=answers, stocks=stocks.reset_index().to_dict("records"), bands=bands.to_dict("records"), speed=_read("korean_speed").to_dict("records"),
                identity={e: dict(id=i, learned=l) for e, (i, l) in IDENTITY.items()},
                posts=worst[["symbol", "at", "url", "uncertainty", "nli", "xlmr", "bge", "english", "hard"]].to_dict("records"))


def _logos() -> dict[str, str]:
    folder = ASSETS / "logos"
    if not folder.exists():
        return {}
    out = {}
    for a in tickers():
        sym = a["symbol"]
        for ext, mime in LOGO_MIME.items():
            p = folder / f"{sym}{ext}"
            if p.exists():
                out[sym] = f"data:{mime};base64,{base64.b64encode(p.read_bytes()).decode('ascii')}"
                break
    return out


def _brand_logo() -> str:
    p = ASSETS / "sentrix_mark.png"
    return f"data:image/png;base64,{base64.b64encode(p.read_bytes()).decode('ascii')}" if p.exists() else ""


def collect() -> dict:
    t = predict.load()
    scores = _read("scores")
    checked = predict.verify() if predict.LOG.exists() else pd.DataFrame()
    forum_file = EVAL / "forum_ko.csv"
    labels = pd.read_csv(forum_file, encoding="utf-8-sig", dtype=str, keep_default_na=False) if forum_file.exists() else pd.DataFrame(columns=["split", "label"])
    return dict(
        generated=f"{utcnow():%d %b %Y, %H:%M} UTC", edge=MOOD_EDGE, engine=config()["sentiment_engine"],
        exchanges={k: dict(currency=e["currency"], zone="HKT" if k == "HKEX" else "KST") for k, e in config()["exchanges"].items()},
        assets=_assets(t), prices=_prices(t), mood=_mood(t), news=_news(t), **_tests(t),
        window=_records(scores[(scores["experiment"] == "window") & (scores["segment"] == "all_tests") & (scores["n"] > 0)]),
        long=_records(scores[scores["experiment"] == "long"]), ranks=_records(_read("links")), status=_records(_read("comparison_status").drop(columns="feats", errors="ignore")),
        baselines=_baselines(), forward=_records(checked[["symbol", "horizon", "predicted", "price", "actual", "err_pct", "no_change_err_pct", "in_range"]]) if len(checked) else [],
        korean=_clean(_korean()), audit=_records(_read("audit")), findings=_findings(), sources=_sources(),
        engines=_records(_read("forum_engines")), pilot=_records(_read("finetune_pilot")), evaluation=_records(_read("sentiment_eval")),
        labels=[dict(split=s, total=int(len(g)), checked=int((g["label"] != "").sum())) for s, g in labels.groupby("split")],
        logos=_logos(),
        brand_logo=_brand_logo(),
    )


def _js_bundle() -> str:
    bundle = "\n;\n".join((WEB / rel).read_text(encoding="utf-8") for rel in JS_ORDER)
    assert "</script" not in bundle.lower(), "JS bundle must not contain </script"
    return bundle


def build(data: dict | None = None) -> Path:
    data = collect() if data is None else data
    js_data = json.dumps(data, ensure_ascii=False, allow_nan=False, default=str)
    REPORTS.mkdir(exist_ok=True)
    (REPORTS / "dashboard_data.json").write_text(js_data, encoding="utf-8")

    css = (WEB / "theme.css").read_text(encoding="utf-8")
    js_bundle = _js_bundle()
    font = ASSETS / "fonts" / "outfit-latin-wght.woff2"
    font_b64 = base64.b64encode(font.read_bytes()).decode("ascii") if font.exists() else ""

    env = jinja2.Environment(loader=jinja2.FileSystemLoader(WEB), autoescape=True)
    html = env.get_template("dashboard.html.j2").render(
        mode="offline",
        plotly=get_plotlyjs(),
        data=js_data.replace("</", "<\\/"),
        css=css,
        js=js_bundle,
        font_b64=font_b64,
    )
    path = REPORTS / "dashboard.html"
    path.write_text(html, encoding="utf-8")
    return path


def build_site(data: dict | None = None) -> Path:
    """Write a deployable multi-file static website in reports/site/ sharing the same UI source."""
    data = collect() if data is None else data
    js_data = json.dumps(data, ensure_ascii=False, allow_nan=False, default=str)
    site_dir = REPORTS / "site"
    assets_dir = site_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)

    (site_dir / "data.json").write_text(js_data, encoding="utf-8")

    font = ASSETS / "fonts" / "outfit-latin-wght.woff2"
    font_css = ""
    if font.exists():
        (assets_dir / font.name).write_bytes(font.read_bytes())
        font_css = (
            '@font-face{font-family:"Outfit";src:url("./outfit-latin-wght.woff2") format("woff2");'
            "font-weight:100 900;font-style:normal;font-display:swap;}\n"
        )

    css = font_css + (WEB / "theme.css").read_text(encoding="utf-8")
    (assets_dir / "theme.css").write_text(css, encoding="utf-8")
    (assets_dir / "app.js").write_text(_js_bundle(), encoding="utf-8")
    (assets_dir / "plotly.min.js").write_text(get_plotlyjs(), encoding="utf-8")
    mark = ASSETS / "sentrix_mark.png"
    if mark.exists():
        (assets_dir / "favicon.png").write_bytes(mark.read_bytes())
    (assets_dir / "favicon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
        '<circle cx="16" cy="16" r="16" fill="#55FFCC"/>'
        '<path d="M7 21c3.5-1.2 6-7 9.5-10.5 2.4 4.8 4.8 7.2 9.5 6" fill="none" stroke="#0B0F19" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="16.5" cy="10.5" r="2.2" fill="#0B0F19"/></svg>',
        encoding="utf-8",
    )

    env = jinja2.Environment(loader=jinja2.FileSystemLoader(WEB), autoescape=True)
    html = env.get_template("dashboard.html.j2").render(mode="hosted")
    index = site_dir / "index.html"
    index.write_text(html, encoding="utf-8")
    return index
