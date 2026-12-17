"""Hourly and daily prices from Yahoo, turned into bars with an explicit close time.

`close_utc` is the moment a bar's closing price becomes known. Everything downstream
(feature cutoffs, targets, splits) is built on it.

Yahoo quirk: for KRX it omits the final 15:00-15:30 bar. The official daily close is the
price at the end of that bar, so we add the bar using it. `source` marks those rows.
"""
from __future__ import annotations

import exchange_calendars as xc
import pandas as pd
import yfinance as yf

from ..common import PROCESSED, config, tickers, utcnow

YAHOO_DELAY = pd.Timedelta(minutes=20)
HK_AUCTION = pd.Timedelta(minutes=10)  # closing auction ends up to 10 min after the 16:00 close


def session_table(exchange: str, start, end) -> pd.DataFrame:
    """One row per trading session: open/close and lunch break, in UTC."""
    cal = xc.get_calendar(config()["exchanges"][exchange]["calendar"])
    s = cal.schedule.loc[pd.Timestamp(start):pd.Timestamp(end), ["open", "break_start", "break_end", "close"]].copy()
    s.index = pd.DatetimeIndex(s.index).date
    closed = [x["session"] for x in config().get("extra_holidays") or [] if x["exchange"] == exchange]
    s = s[~s.index.isin(closed)]
    tz = config()["exchanges"][exchange]["tz"]
    for x in config().get("special_hours") or []:
        if x["exchange"] == exchange and x["session"] in s.index:
            for col in ("open", "close"):
                s.loc[x["session"], col] = pd.Timestamp(f"{x['session']} {x[col]}", tz=tz).tz_convert("UTC")
    s["final_utc"] = s["close"] + (HK_AUCTION if exchange == "HKEX" else pd.Timedelta(0))
    return s


def build_bars(hourly: pd.DataFrame, daily: pd.DataFrame, sessions: pd.DataFrame, now) -> pd.DataFrame:
    """Pure function: raw Yahoo frames (tz-aware index) -> completed bars for one ticker."""
    rows = []
    daily_by_date = {ts.date(): r for ts, r in daily.iterrows()}
    for date, day in hourly.groupby(hourly.index.date):
        if date not in sessions.index:
            continue
        ses, official = sessions.loc[date], daily_by_date.get(date)
        day_rows = []
        for ts, r in day.iterrows():
            start = ts.tz_convert("UTC")
            if start >= ses["close"]:
                continue
            end = min(start + pd.Timedelta(hours=1), ses["close"])
            # A bar that runs into lunch stops trading when lunch starts.
            if pd.notna(ses["break_start"]) and start < ses["break_start"] < end:
                end = ses["break_start"]
            day_rows.append(dict(start_utc=start, close_utc=end, close=r["Close"], volume=r["Volume"], source="yahoo_1h"))
        if not day_rows:
            continue
        if official is not None and pd.notna(official["Close"]):
            last = day_rows[-1]
            if last["close_utc"] < ses["close"]:
                traded = sum(x["volume"] for x in day_rows)
                day_rows.append(dict(start_utc=last["close_utc"], close_utc=ses["final_utc"], close=official["Close"],
                                     volume=max(official["Volume"] - traded, 0), source="official_daily_close"))
            else:
                traded = sum(x["volume"] for x in day_rows[:-1])  # Yahoo sometimes reports 0 here
                last.update(close=official["Close"], close_utc=ses["final_utc"], volume=max(official["Volume"] - traded, 0))
        for x in day_rows:
            rows.append({**x, "session": date, "is_last": x["close_utc"] == ses["final_utc"]})
    bars = pd.DataFrame(rows)
    if bars.empty:
        return bars
    # Yahoo reports 0 for many opening hours. That volume is unknown, and the closing bar, which is worked out as
    # "the day's total minus the rest", would absorb it. Mark both as unknown.
    lost = (bars["volume"] == 0) & ~bars["is_last"]
    bars.loc[lost | bars["is_last"] & lost.groupby(bars["session"]).transform("any"), "volume"] = float("nan")
    bars = bars[(bars["close_utc"] + YAHOO_DELAY <= now) & bars["close"].notna()]
    return bars.sort_values("close_utc").reset_index(drop=True)


def fetch() -> tuple[pd.DataFrame, pd.DataFrame]:
    now = pd.Timestamp(utcnow())
    all_bars, all_daily = [], []
    for ex in config()["exchanges"]:
        sessions = session_table(ex, now.date() - pd.Timedelta(days=740), now.date())
        for t in tickers(ex):
            tk = yf.Ticker(t["symbol"])
            hourly = tk.history(period="730d", interval="1h", auto_adjust=False)
            daily = tk.history(period="2y", interval="1d", auto_adjust=False)
            if hourly.empty or daily.empty:
                raise RuntimeError(f"No prices returned for {t['symbol']}")
            bars = build_bars(hourly, daily, sessions, now)
            bars.insert(0, "symbol", t["symbol"])
            bars.insert(1, "exchange", ex)
            all_bars.append(bars)
            d = daily[["Open", "High", "Low", "Close", "Volume"]].rename(columns=str.lower)
            d["session"] = d.index.date
            d["symbol"], d["exchange"] = t["symbol"], ex
            d["close_utc"] = d["session"].map(sessions["final_utc"])
            d = d[d["close_utc"].notna() & d["close"].notna() & (d["close_utc"] + YAHOO_DELAY <= now)]
            all_daily.append(d.reset_index(drop=True))
            print(f"  {t['symbol']:<10} {len(bars):>5} hourly bars, {len(d):>4} daily, last close {d['close'].iloc[-1]:,.2f}")
    bars, daily = pd.concat(all_bars, ignore_index=True), pd.concat(all_daily, ignore_index=True)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    bars.to_parquet(PROCESSED / "bars.parquet")
    daily.to_parquet(PROCESSED / "daily.parquet")
    return bars, daily


def next_target(exchange: str, after: pd.Timestamp, horizon: str) -> pd.Timestamp:
    """Close time of the next regular trading hour, or of the next session, after `after`."""
    ses = session_table(exchange, after.date() - pd.Timedelta(days=2), after.date() + pd.Timedelta(days=20))
    if horizon == "day":
        today_close = ses["final_utc"][ses["final_utc"] >= after]
        # `after` is itself a session close, so the target is the following one.
        return today_close[today_close > after].iloc[0]
    step = pd.Timedelta(hours=1)
    for _, s in ses.iterrows():
        if s["final_utc"] <= after:
            continue
        start = s["open"]
        while start < s["close"]:
            end = min(start + step, s["close"])
            if pd.notna(s["break_start"]) and start < s["break_start"] < end:
                end = s["break_start"]
            if end == s["close"]:
                end = s["final_utc"]
            in_lunch = pd.notna(s["break_start"]) and start >= s["break_start"] and start + step <= s["break_end"]
            if end > after and not in_lunch:
                return end
            start += step
    raise RuntimeError("No upcoming session found")


def latest_price(bars: pd.DataFrame, symbol: str) -> tuple[float, pd.Timestamp]:
    b = bars[bars["symbol"] == symbol].iloc[-1]
    return float(b["close"]), b["close_utc"]


