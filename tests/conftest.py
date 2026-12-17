"""Tests run against a temporary data folder, so made-up test data can never reach the real one."""
import os
import tempfile

os.environ["HSENT_DATA"] = tempfile.mkdtemp(prefix="hsent-test-")

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import pytest  # noqa: E402

from hsent.common import config, tickers  # noqa: E402
from hsent.ingest.prices import build_bars, session_table  # noqa: E402

NOW = pd.Timestamp("2026-12-16T12:00Z")


def make_prices(seed=1, days=420, shock=None):
    """Random-walk hourly and daily prices on the real trading calendar."""
    rng, bars, daily = np.random.default_rng(seed), [], []
    for ex, e in config()["exchanges"].items():
        ses = session_table(ex, NOW.date() - pd.Timedelta(days=days), NOW.date())
        for t in tickers(ex):
            rows, level = [], 4.6
            for date, s in ses.iterrows():
                start = s["open"]
                while start < s["close"]:
                    level += rng.normal(0, 0.004) + (shock(t["symbol"], start) if shock else 0)
                    rows.append((start.tz_convert(e["tz"]), np.exp(level), 1000.0))
                    start += pd.Timedelta(hours=1)
            h = pd.DataFrame(rows, columns=["ts", "Close", "Volume"]).set_index("ts")
            g = h.groupby(h.index.date)
            d = pd.DataFrame({"High": g["Close"].max(), "Low": g["Close"].min(), "Close": g["Close"].last(), "Volume": g["Volume"].sum()})
            b = build_bars(h, d.set_index(pd.DatetimeIndex(d.index).tz_localize(e["tz"])), ses, NOW)
            bars.append(b.assign(symbol=t["symbol"], exchange=ex))
            d = d.rename(columns=str.lower).assign(session=d.index, symbol=t["symbol"], exchange=ex)
            d["close_utc"] = d["session"].map(ses["final_utc"])
            daily.append(d.reset_index(drop=True))
    return pd.concat(bars, ignore_index=True), pd.concat(daily, ignore_index=True)


@pytest.fixture(scope="session")
def market():
    return make_prices()
