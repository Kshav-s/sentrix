"""Live n+1 predictions, trading signal, and a log that is checked against real prices later."""
from __future__ import annotations

import shutil
from pathlib import Path

import numpy as np
import pandas as pd

from . import features as F
from . import model as M
from .common import DATA, PROCESSED, ROOT, config, tickers, utcnow
from .ingest.prices import latest_price, next_target
from .levels import levels

LOG = DATA / "predictions" / "log.csv"
SIGNAL_MIN_MOVE = 0.25      # predicted move must exceed this share of one typical move


def load() -> dict[str, pd.DataFrame]:
    """Processed tables. Scored posts and news are optional; without them sentiment stays missing."""
    def read(name, cols):
        p = PROCESSED / f"{name}.parquet"
        return pd.read_parquet(p) if p.exists() else pd.DataFrame(columns=cols)
    return {"bars": pd.read_parquet(PROCESSED / "bars.parquet"),
            "daily": pd.read_parquet(PROCESSED / "daily.parquet"),
            "posts": read("posts_scored", ["symbol", "source", "created_utc", "score", "window"]),
            "news": read("news_scored", ["symbol", "available_utc", "score"]),
            "coverage": read("coverage", ["source", "symbol", "start_utc", "end_utc", "complete"])}


def train() -> dict:
    t = load()
    if t["posts"].empty:
        t["coverage"] = t["coverage"].iloc[:0]     # collected but unscored posts cannot be used yet
    scores, status, links, live = [], {}, [], []
    for horizon in ("hour", "day"):
        rows = F.add_sentiment(F.price_table(t["bars"], t["daily"], horizon), t["posts"], t["news"], t["coverage"])
        F.check_no_lookahead(rows)
        long, tested = M.run_long(rows, horizon)
        window, status[horizon], link = M.run_window(rows, horizon)
        scores += long + window
        links += link
        known = rows[rows["y"].notna()]
        latest = rows.loc[rows.groupby("symbol")["cutoff_utc"].idxmax()].copy()
        latest["price_only"] = M.fit(known, M.PRICE).predict(latest[M.PRICE])
        latest["price_sentiment"] = np.nan
        for ex, st in status[horizon].items():
            ready = (latest["exchange"] == ex) & latest[st["feats"]].notna().all(axis=1)
            if st["enough"] and ready.any():
                cols = [*M.PRICE, *st["feats"]]
                usable = known[(known["exchange"] == ex) & known[st["feats"]].notna().all(axis=1)]
                latest.loc[ready, "price_sentiment"] = M.fit(usable, cols).predict(latest.loc[ready, cols])
        resid = (tested["y"] - tested["pred"]).groupby(tested["exchange"])
        low, high = resid.quantile(0.1), resid.quantile(0.9)
        table = pd.DataFrame(scores)
        for _, r in latest.iterrows():
            leader = M.headline_model(table, horizon, r["exchange"], status[horizon][r["exchange"]]["enough"])
            # Sentiment only drives the shown prediction once it has earned it in testing.
            which = "price_sentiment" if leader == "price_sentiment" and pd.notna(r["price_sentiment"]) else "price_only"
            z, ex = r[which], r["exchange"]
            side = "Long" if z > 0 else "Short"
            live.append(dict(
                made_utc=pd.Timestamp(utcnow()), horizon=horizon, symbol=r["symbol"], exchange=ex,
                cutoff_utc=r["cutoff_utc"], target_utc=next_target(ex, r["cutoff_utc"], horizon), price=r["close"],
                model=which, predicted=r["close"] * np.exp(z * r["vol"]),
                low=r["close"] * np.exp((z + low[ex]) * r["vol"]), high=r["close"] * np.exp((z + high[ex]) * r["vol"]),
                move_pct=(np.exp(z * r["vol"]) - 1) * 100, leader=leader,
                # A position needs a model that beat no-change in testing AND a move worth acting on.
                position=side if leader == which and abs(z) >= SIGNAL_MIN_MOVE else "None"))
    live = pd.DataFrame(live)
    pd.DataFrame(scores).to_parquet(PROCESSED / "scores.parquet")
    pd.DataFrame(links).to_parquet(PROCESSED / "links.parquet")
    pd.DataFrame([{"horizon": h, "exchange": ex, **s} for h, by in status.items() for ex, s in by.items()]).to_parquet(PROCESSED / "comparison_status.parquet")
    live.to_parquet(PROCESSED / "live.parquet")
    _log(live)
    return {"scores": pd.DataFrame(scores), "status": status, "links": pd.DataFrame(links), "live": live}


def record(name: str) -> Path:
    """Freeze the newest comparison with its inputs, so a later engine is judged on exactly the same data."""
    folder = DATA / "baselines" / name
    if folder.exists():
        raise SystemExit(f"{folder} already exists. Baselines are never overwritten; choose another name.")
    folder.mkdir(parents=True)
    for t in ("scores", "comparison_status", "links"):
        pd.read_parquet(PROCESSED / f"{t}.parquet").to_csv(folder / f"{t}.csv", index=False)
    for t in ("bars", "daily", "posts_scored", "news_scored", "coverage"):
        shutil.copy2(PROCESSED / f"{t}.parquet", folder)
    shutil.copy2(ROOT / "config" / "universe.yaml", folder)
    return folder


def _log(live: pd.DataFrame) -> None:
    """Append only genuine forecasts: made before the target time. The first one per target is kept."""
    new = live[live["made_utc"] < live["target_utc"]].drop(columns=["leader"]).assign(actual=np.nan)
    if LOG.exists():
        new = pd.concat([_read_log(), new], ignore_index=True)
    LOG.parent.mkdir(parents=True, exist_ok=True)
    new.drop_duplicates(["symbol", "horizon", "target_utc"], keep="first").to_csv(LOG, index=False)


def _read_log() -> pd.DataFrame:
    log = pd.read_csv(LOG)
    for c in ("made_utc", "cutoff_utc", "target_utc"):
        log[c] = pd.to_datetime(log[c], utc=True, format="ISO8601")
    return log


def verify() -> pd.DataFrame:
    """Fill in what really happened for logged predictions whose target time has passed."""
    if not LOG.exists():
        raise SystemExit("No predictions logged yet. Run the `train` step first.")
    log = _read_log()
    bars = pd.read_parquet(PROCESSED / "bars.parquet", columns=["symbol", "close_utc", "close"])
    actual = {(s, c): p for s, c, p in bars.itertuples(index=False)}
    log["actual"] = [actual.get((s, c), a) for s, c, a in zip(log["symbol"], log["target_utc"], log["actual"])]
    log.to_csv(LOG, index=False)
    done = log[log["actual"].notna()].copy()
    done["err_pct"] = (done["predicted"] / done["actual"] - 1).abs() * 100
    done["no_change_err_pct"] = (done["price"] / done["actual"] - 1).abs() * 100
    done["in_range"] = done["actual"].between(done["low"], done["high"])
    return done


def _mood(x: float) -> str:
    return "Bullish" if x > 0.1 else "Bearish" if x < -0.1 else "Neutral"


def asset_table() -> pd.DataFrame:
    """One row per asset with everything the report shows. Missing inputs stay empty."""
    t = load()
    live = pd.read_parquet(PROCESSED / "live.parquet")
    raw_path = PROCESSED / "posts.parquet"
    raw = pd.read_parquet(raw_path) if raw_path.exists() else t["posts"]
    out = []
    for a in tickers():
        s = a["symbol"]
        price, cut = latest_price(t["bars"], s)
        d = t["daily"][t["daily"]["symbol"] == s]
        lv = levels(d, price, cut)
        sup, res = lv["support"] or {}, lv["resistance"] or {}
        sma, ret5 = d["close"].tail(20).mean(), (price / d["close"].iloc[-6] - 1) * 100
        trend = "Up" if price > sma and ret5 > 0 else "Down" if price < sma and ret5 < 0 else "Mixed"
        row = dict(symbol=s, code=a["code"], name=a["name"], local=a["local"], exchange=a["exchange"],
                   currency=config()["exchanges"][a["exchange"]]["currency"], price=price, as_of=cut,
                   day_pct=(price / d["close"].iloc[-2] - 1) * 100, ret5=ret5, trend=trend,
                   support=sup.get("price"), support_touches=sup.get("touches"),
                   resistance=res.get("price"), resistance_touches=res.get("touches"),
                   mentions=None, mentions_at_least=False, sentiment=None, mood=None, notes=[])
        cov = t["coverage"][t["coverage"]["symbol"] == s]
        if len(cov):
            mine = raw[(raw["symbol"] == s) & (raw["window"] == "latest")]
            row["mentions"], row["mentions_at_least"] = len(mine), not cov["complete"].astype(bool).all()
            last_day = (mine["created_utc"] > cov["end_utc"].max() - pd.Timedelta(hours=24)).sum()
            if len(mine) >= 20 and last_day > 2 * len(mine) / config()["window_days"]:
                row["notes"].append("Mentions spiking")
        p = t["posts"][(t["posts"]["symbol"] == s) & (t["posts"]["window"] == "latest")]
        if len(p):
            row["sentiment"] = float(p["score"].mean() * len(p) / (len(p) + F.SHRINK))
            row["mood"] = _mood(row["sentiment"])
            if (row["mood"] == "Bullish" and ret5 < -2) or (row["mood"] == "Bearish" and ret5 > 2):
                row["notes"].append("Mood and price disagree")
            by = p.groupby("source")["score"].agg(["mean", "size"])
            by = by[by["size"] >= 10]["mean"]
            if len(by) >= 2 and by.max() > 0.1 and by.min() < -0.1:
                row["notes"].append("Sources disagree")
        for h in ("hour", "day"):
            x = live[(live["symbol"] == s) & (live["horizon"] == h)].iloc[0]
            row.update({f"{h}_{k}": x[k] for k in ("predicted", "low", "high", "move_pct", "position", "target_utc", "model")})
        out.append(row)
    return pd.DataFrame(out)
