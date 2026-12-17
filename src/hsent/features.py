"""One row per (ticker, cutoff) and horizon.

The cutoff is the moment a closing price becomes known. Every input is filtered to "public at or
before the cutoff", and `last_input_utc` records the newest input actually used so `check_no_lookahead`
can prove it. Missing sentiment stays missing: it is never set to zero or filled in.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

PRICE = ["mom_1", "mom_mid", "mom_long", "peers_1", "volume_rel", "ends_session"]
SENT = ["sent_24h", "mentions_rel"]
NEWS = "news_72h"
HALF_LIFE_H = 8
SHRINK = 5          # a mean over n posts is scaled by n / (n + SHRINK)


def price_table(bars: pd.DataFrame, daily: pd.DataFrame, horizon: str) -> pd.DataFrame:
    if horizon == "hour":
        d = bars.sort_values(["symbol", "close_utc"]).copy()
        d["slot"] = d.groupby(["symbol", "session"]).cumcount()
        mid, long, vol_n, vol_group = 3, 7, 35, ["symbol", "slot"]
        d["ends_session"] = d["is_last"].astype(float)
    else:
        d = daily.sort_values(["symbol", "close_utc"]).copy()
        mid, long, vol_n, vol_group = 5, 20, 20, ["symbol"]
        d["ends_session"] = 0.0
    g = d.groupby("symbol")["close"]
    r = np.log(d["close"] / g.shift(1))
    d["vol"] = r.groupby(d["symbol"]).transform(lambda x: x.rolling(vol_n).std())
    d["mom_1"] = r / d["vol"]
    d["mom_mid"] = np.log(d["close"] / g.shift(mid)) / (d["vol"] * mid**0.5)
    d["mom_long"] = np.log(d["close"] / g.shift(long)) / (d["vol"] * long**0.5)
    d["peers_1"] = d.groupby(["exchange", "close_utc"])["mom_1"].transform("mean")
    usual = d.groupby(vol_group)["volume"].transform(lambda x: x.rolling(20, min_periods=10).mean().shift(1))
    # Unknown volume counts as "normal" (0), so a gap in Yahoo's data neither drops the row nor looks like a quiet hour.
    d["volume_rel"] = np.log((d["volume"] + 1) / (usual + 1)).clip(-3, 3).where(d["volume"].notna(), 0.0)
    d["target_close"], d["target_utc"] = g.shift(-1), d.groupby("symbol")["close_utc"].shift(-1)
    if horizon == "hour":
        # If a session lost its final bar, the next row is not the next trading hour.
        jumps = d["session"] != d.groupby("symbol")["session"].shift(-1)
        d.loc[jumps & ~d["is_last"] & d["target_utc"].notna(), ["target_close", "target_utc"]] = [np.nan, pd.NaT]
    d["y"] = np.log(d["target_close"] / d["close"]) / d["vol"]
    d = d.rename(columns={"close_utc": "cutoff_utc"})
    d["last_input_utc"] = d["cutoff_utc"]
    keep = ["symbol", "exchange", "session", "cutoff_utc", "close", "vol", *PRICE, "target_utc", "target_close", "y", "last_input_utc"]
    return d.loc[d[["vol", *PRICE]].notna().all(axis=1) & (d["vol"] > 0), keep].reset_index(drop=True)


def _merge(intervals: list[tuple]) -> list[list]:
    out: list[list] = []
    for a, b in sorted(intervals):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def add_sentiment(rows: pd.DataFrame, posts: pd.DataFrame, news: pd.DataFrame, coverage: pd.DataFrame) -> pd.DataFrame:
    rows = rows.copy()
    for c in (*SENT, NEWS):
        rows[c] = np.nan
    rows["n_posts_24h"] = np.nan
    day, three = pd.Timedelta(hours=24), pd.Timedelta(hours=72)
    if coverage.empty and news.empty:
        return rows
    cover = {k: _merge(list(zip(g["start_utc"], g["end_utc"]))) for k, g in coverage.groupby(["symbol", "source"])}
    starts = [a for iv in cover.values() for a, _ in iv] + ([news["available_utc"].min()] if len(news) else [])
    live = rows.index[rows["cutoff_utc"] >= min(starts)]
    by_post = {k: g.sort_values("created_utc") for k, g in posts.groupby(["symbol", "source"])}
    by_news = {k: g for k, g in news.groupby("symbol")}
    for i in live:
        sym, cut = rows.at[i, "symbol"], rows.at[i, "cutoff_utc"]
        used, rel, newest, covered = [], [], rows.at[i, "last_input_utc"], False
        for (s, src), spans in cover.items():
            if s != sym:
                continue
            span = next((x for x in spans if x[0] <= cut - day and cut <= x[1]), None)
            if span is None:
                continue        # this source was not collected over the full 24 hours: unknown, not zero
            covered = True
            g = by_post.get((sym, src))
            if g is None:
                rel.append(0.0)
                continue
            t = g["created_utc"]
            past = g[(t >= span[0]) & (t <= cut)]
            last = past[past["created_utc"] > cut - day]
            days = (cut - span[0]) / day
            rel.append(np.log1p(len(last)) - np.log1p(len(past) / days))
            used.append(last)
        if covered:
            rows.at[i, "mentions_rel"] = float(np.mean(rel))
            got = pd.concat(used) if used else posts.iloc[:0]
            rows.at[i, "n_posts_24h"] = len(got)
            if len(got):
                age = (cut - got["created_utc"]) / pd.Timedelta(hours=1)
                w = 0.5 ** (age / HALF_LIFE_H)
                rows.at[i, "sent_24h"] = float((w * got["score"]).sum() / w.sum() * len(got) / (len(got) + SHRINK))
                newest = max(newest, got["created_utc"].max())
        n = by_news.get(sym)
        if n is not None:
            m = n[(n["available_utc"] <= cut) & (n["available_utc"] > cut - three)]
            if len(m):
                rows.at[i, NEWS] = float(m["score"].mean())
                newest = max(newest, m["available_utc"].max())
        rows.at[i, "last_input_utc"] = newest
    return rows


def check_no_lookahead(rows: pd.DataFrame) -> None:
    bad = rows[rows["last_input_utc"] > rows["cutoff_utc"]]
    if len(bad):
        raise AssertionError(f"{len(bad)} feature rows used information published after their cutoff")
    bad = rows[rows["target_utc"].notna() & (rows["target_utc"] <= rows["cutoff_utc"])]
    if len(bad):
        raise AssertionError(f"{len(bad)} rows have a target that is not in the future")
