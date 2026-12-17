"""Support and resistance from clustered swing highs and lows in daily bars."""
from __future__ import annotations

import numpy as np
import pandas as pd


def atr(d: pd.DataFrame, n: int = 14) -> float:
    prev = d["close"].shift()
    tr = pd.concat([d["high"] - d["low"], (d["high"] - prev).abs(), (d["low"] - prev).abs()], axis=1).max(axis=1)
    return float(tr.tail(n).mean())


def levels(daily: pd.DataFrame, price: float, cutoff: pd.Timestamp, lookback: int = 126, wing: int = 3) -> dict:
    """Nearest level on each side of `price`, using only sessions closed by `cutoff`.

    A swing high/low needs `wing` sessions on both sides, so the newest sessions cannot be swings yet.
    Swings within half an ATR merge into one level; more touches and recent touches rank higher.
    """
    d = daily[daily["close_utc"] <= cutoff].tail(lookback).reset_index(drop=True)
    width = atr(d)
    swings = []
    for i in range(wing, len(d) - wing):
        around = d.iloc[i - wing:i + wing + 1]
        if d.at[i, "high"] == around["high"].max():
            swings.append((d.at[i, "high"], i))
        if d.at[i, "low"] == around["low"].min():
            swings.append((d.at[i, "low"], i))
    clusters: list[list] = []
    for p, i in sorted(swings):
        if clusters and p - np.mean([q for q, _ in clusters[-1]]) <= 0.5 * width:
            clusters[-1].append((p, i))
        else:
            clusters.append([(p, i)])
    found = [dict(price=float(np.mean([p for p, _ in c])), touches=len(c),
                  strength=sum(0.5 ** ((len(d) - i) / 42) for _, i in c)) for c in clusters]
    below = sorted((x for x in found if x["price"] < price), key=lambda x: -x["price"])
    above = sorted((x for x in found if x["price"] > price), key=lambda x: x["price"])
    return {"support": below[0] if below else None, "resistance": above[0] if above else None, "atr": width, "all": found}
