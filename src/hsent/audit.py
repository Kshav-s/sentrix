"""Data checks that can be run again after every collection: `python -m hsent audit`.

Every check belongs to one of four groups and ends as ok, warn (a known limit) or fail (fix before trusting results).
"""
from __future__ import annotations

from urllib.parse import urlsplit

import numpy as np
import pandas as pd

from . import features as F
from . import predict
from .common import PROCESSED, config, tickers
from .ingest.prices import session_table
from .model import MIN_TEST_CUTOFFS, MIN_TEST_ROWS
from .normalize import PRINTED, language

GROUPS = {"labels": "Sentiment label quality", "leakage": "Historical data leakage",
          "testing": "Insufficient testing period", "sources": "Data source quality"}


def replay(t: dict, horizon: str, every: int = 1) -> tuple[int, int]:
    """Rebuild features with everything after each prediction time deleted. Returns (values compared, values that changed)."""
    cols = ["vol", *F.PRICE, *F.SENT, F.NEWS]
    full = F.add_sentiment(F.price_table(t["bars"], t["daily"], horizon), t["posts"], t["news"], t["coverage"])
    full = full[full[[*F.SENT, F.NEWS]].notna().any(axis=1)]
    seen = changed = 0
    for cut in sorted(full["cutoff_utc"].unique())[::every]:
        cover = t["coverage"].assign(end_utc=t["coverage"]["end_utc"].clip(upper=cut))
        prices = F.price_table(t["bars"][t["bars"]["close_utc"] <= cut], t["daily"][t["daily"]["close_utc"] <= cut], horizon)
        past = F.add_sentiment(prices[prices["cutoff_utc"] == cut], t["posts"][t["posts"]["created_utc"] <= cut],
                               t["news"][t["news"]["available_utc"] <= cut], cover[cover["end_utc"] > cover["start_utc"]])
        a = full[full["cutoff_utc"] == cut].set_index("symbol")[cols].sort_index().astype(float)
        b = past.set_index("symbol")[cols].reindex(a.index).astype(float)
        seen += a.size
        changed += int((~np.isclose(a, b, equal_nan=True, atol=1e-9)).sum())
    return seen, changed


def _printed_after_use(news: pd.DataFrame) -> tuple[int, int]:
    """Articles whose own page shows a time later than the moment we let the model use them."""
    late = n = 0
    for text, ex, usable, seen in zip(news["text"], news["exchange"], news["available_utc"], news["collected_utc"]):
        stamps = [pd.Timestamp(f"{m[1]}-{m[2]}-{m[3]} {m[4]}:{m[5]}", tz=config()["exchanges"][ex]["tz"]) for m in PRINTED.finditer(text[:500])]
        stamps = [s for s in stamps if s <= seen]
        if stamps:
            n += 1
            late += max(stamps) > usable
    return n, late


# Words for a fall or a cut, and for a rise, in headlines. Headlines with both are skipped.
FELL = {"zh": "下跌|急跌|大跌|下調|下调|走弱", "ko": "급락|하락|하향|약세|폭락",
        "en": r"(?i)\b(?:falls?|drops?|slips?|slides?|plunges?|cuts?|lowers?|downgrades?|tumbles?|declines?)\b"}
ROSE = {"zh": "上漲|上涨|大漲|大涨|上調|上调|走強|走强|飆升", "ko": "급등|상승|상향|강세|폭등",
        "en": r"(?i)\b(?:rises?|jumps?|surges?|gains?|raises?|upgrades?|soars?|climbs?)\b"}


def falls_scored_bullish(news: pd.DataFrame) -> dict[str, tuple[int, int]]:
    """Per language: headlines that report a fall or cut but score bullish, and how many report one."""
    out = {}
    for lang in FELL:
        n = news[news["lang"] == lang]
        n = n[n["title"].str.contains(FELL[lang]) & ~n["title"].str.contains(ROSE[lang])]
        out[lang] = int((n["score"] > 0.1).sum()), len(n)
    return out


def run() -> pd.DataFrame:
    from .sentiment import forum
    rows = []

    def add(group, check, status, result):
        rows.append(dict(group=group, check=check, status=status, result=result))

    t, (bars, daily, posts, news) = predict.load(), (None,) * 4
    bars, daily, posts, news = t["bars"], t["daily"], t["posts"], t["news"]

    if forum.FILE.exists():
        d = forum.load()
        d = d[d["split"] != "train"]
        n = int((d["label"] != "").sum())
        add("labels", "Korean forum labels checked by a person", "ok" if n == len(d) else "fail", f"{n} of {len(d)}")
        shared = d[d["author_hash"] != ""].groupby("author_hash")["split"].nunique().gt(1).sum()
        add("labels", "Authors appearing in more than one label set", "ok" if not shared else "fail", f"{shared}")
    p = PROCESSED / "forum_engines.parquet"
    if p.exists():
        e = pd.read_parquet(p)
        e = e[(e["split"] == "test") & (e["engine"] == config()["sentiment_engine"]["ko"])]
        if len(e):
            e = e.iloc[0]
            add("labels", f"Korean engine against always answering 'bearish', on {int(e['n'])} forum posts",
                "ok" if e["accuracy"] > e["always_bearish"] + 0.05 else "fail", f"{e['accuracy']:.0%} right against {e['always_bearish']:.0%}")

    for lang, (bad, n) in falls_scored_bullish(news).items():
        if n:
            add("labels", f"{dict(zh='Chinese', en='English', ko='Korean')[lang]} headlines about a fall or cut that score bullish",
                "fail" if bad > 0.25 * n else "ok", f"{bad} of {n}")

    for h, every in (("hour", 3), ("day", 1)):
        seen, changed = replay(t, h, every)
        add("leakage", f"Inputs that change when the future is deleted (next {h})", "fail" if changed else "ok", f"{changed} of {seen:,}")
    n, late = _printed_after_use(news)
    add("leakage", "Articles used before the time printed on their own page", "fail" if late else "ok", f"{late} of {n}")
    early = int((posts["created_utc"] > posts["collected_utc"]).sum())
    add("leakage", "Posts dated after they were collected", "fail" if early else "ok", f"{early} of {len(posts):,}")

    st = pd.read_parquet(PROCESSED / "comparison_status.parquet")
    sc = pd.read_parquet(PROCESSED / "scores.parquet")
    for r in st.itertuples():
        days = max(r.n_sessions - 4, 0)
        ok = r.n_test >= MIN_TEST_ROWS and r.n_cutoffs >= MIN_TEST_CUTOFFS
        add("testing", f"Sentiment test, {r.exchange} next {'hour' if r.horizon == 'hour' else 'close'}", "warn" if ok else "fail",
            f"{r.n_test} predictions at {r.n_cutoffs} times" + (f", over {days} trading days" if ok else f"; needs {MIN_TEST_ROWS} at {MIN_TEST_CUTOFFS}"))
    long = sc[(sc["experiment"] == "long") & (sc["exchange"] == "All")].set_index("horizon")
    for h in long.index:
        add("testing", f"Price-only test, next {'hour' if h == 'hour' else 'close'}", "ok", f"{int(long.at[h, 'n']):,} predictions over 12 months")

    latest = posts[posts["window"] == "latest"]
    for ex, e in config()["exchanges"].items():
        got = sorted(latest.loc[latest["exchange"] == ex, "source"].unique())
        add("sources", f"Forum sources delivering posts, {ex}", "ok" if len(got) >= 2 else "fail", f"{len(got)} of 2 ({', '.join(got) or 'none'})")
    per = latest.groupby("symbol").size().reindex([x["symbol"] for x in tickers()], fill_value=0)
    add("sources", "Stocks with fewer than 10 posts a day", "fail" if (per < 100).any() else "ok",
        f"{int((per < 100).sum())} of {len(per)}")
    korean = posts[posts["exchange"] == "KRX"]
    wrong = int((korean["lang"] != [language(x, True) for x in korean["text"]]).sum())
    add("sources", "Korean-board posts with the wrong language tag", "fail" if wrong else "ok", f"{wrong} of {len(korean):,}")
    host = news["url"].map(lambda u: (urlsplit(u).hostname or "").removeprefix("www."))
    banned = int(host.str.endswith(tuple(config()["news_excluded_sites"])).sum())
    add("sources", "Articles from sites whose terms rule out this use", "fail" if banned else "ok", f"{banned} of {len(news)}")
    today = pd.to_datetime(news["published"], utc=True).dt.date == news["collected_utc"].dt.date
    per_site = today.groupby(host).agg(["size", "mean"])
    stamped = per_site.index[(per_site["size"] >= 5) & (per_site["mean"] > 0.8)].tolist()
    add("leakage", "Publishers that date nearly every article on the day we collected it", "fail" if stamped else "ok", ", ".join(stamped) or "0")
    family = host.value_counts()
    add("sources", "Largest single news publisher", "warn" if family.iloc[0] > 0.1 * len(news) else "ok", f"{family.index[0]}: {family.iloc[0] / len(news):.0%} of articles")
    for ex in config()["exchanges"]:
        b = bars[bars["exchange"] == ex]
        gap = sorted(set(session_table(ex, b["session"].min(), b["session"].max()).index) - set(b["session"]))
        add("sources", f"Trading days without prices, {ex}", "warn" if gap else "ok", ", ".join(map(str, gap)) or "0")
        unknown = b["volume"].isna().mean()
        add("sources", f"Trading hours without volume, {ex}", "warn" if unknown > 0.01 else "ok", f"{unknown:.1%}")
    out = pd.DataFrame(rows).sort_values("group", key=lambda g: g.map({"labels": 0, "leakage": 1, "testing": 2, "sources": 3}), kind="stable")
    out.to_parquet(PROCESSED / "audit.parquet")
    return out
