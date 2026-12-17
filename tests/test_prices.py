import datetime as dt

import pandas as pd

from hsent.ingest.prices import build_bars, next_target, session_table

U = lambda s: pd.Timestamp(s, tz="UTC")  # noqa: E731


def frame(tz, rows):
    idx = pd.DatetimeIndex([pd.Timestamp(t, tz=tz) for t, *_ in rows])
    return pd.DataFrame([r[1:] for r in rows], columns=["Close", "Volume"], index=idx)


def test_korea_gets_its_missing_last_bar_from_the_official_close():
    day = dt.date(2026, 12, 15)
    hourly = frame("Asia/Seoul", [(f"2026-12-15 {h:02d}:00", 100 + h, 10) for h in range(9, 15)])
    daily = frame("Asia/Seoul", [("2026-12-15", 150, 100)])
    b = build_bars(hourly, daily, session_table("KRX", day, day), U("2026-12-15 12:00"))
    assert len(b) == 7
    last = b.iloc[-1]
    assert (last["close"], last["volume"], last["source"], last["is_last"]) == (150, 40, "official_daily_close", True)
    assert last["close_utc"] == U("2026-12-15 06:30")      # 15:30 KST
    assert b.iloc[0]["close_utc"] == U("2026-12-15 01:00")  # 10:00 KST


def test_hong_kong_lunch_and_closing_auction():
    day = dt.date(2026, 12, 15)
    hourly = frame("Asia/Hong_Kong", [(f"2026-12-15 {h:02d}:30", 10 + h, 5) for h in range(9, 16)])
    daily = frame("Asia/Hong_Kong", [("2026-12-15", 99, 50)])
    b = build_bars(hourly, daily, session_table("HKEX", day, day), U("2026-12-15 12:00"))
    assert list(b["close_utc"].dt.strftime("%H:%M")) == ["02:30", "03:30", "04:00", "05:30", "06:30", "07:30", "08:10"]
    assert b.iloc[-1]["close"] == 99


def test_unfinished_bars_are_dropped():
    day = dt.date(2026, 12, 15)
    hourly = frame("Asia/Seoul", [("2026-12-15 09:00", 1, 1), ("2026-12-15 10:00", 2, 1)])
    daily = frame("Asia/Seoul", [("2026-12-15", 2, 2)])
    b = build_bars(hourly, daily, session_table("KRX", day, day), U("2026-12-15 01:30"))
    assert len(b) == 1 and not b["is_last"].any()


def test_next_target_crosses_lunch_night_and_weekend():
    assert next_target("HKEX", U("2026-12-16 04:00"), "hour") == U("2026-12-16 05:30")   # over lunch
    assert next_target("HKEX", U("2026-12-18 08:10"), "hour") == U("2026-12-21 02:30")   # Friday to Monday
    assert next_target("KRX", U("2026-12-18 06:30"), "day") == U("2026-12-21 06:30")
    assert next_target("KRX", U("2026-12-24 06:30"), "day") == U("2026-12-28 06:30")     # Christmas


def test_korean_constitution_day_is_closed():
    assert session_table("KRX", "2026-07-16", "2026-07-20").index.tolist() == [dt.date(2026, 7, 16), dt.date(2026, 7, 20)]
    assert next_target("KRX", U("2026-07-16 06:30"), "day") == U("2026-07-20 06:30")


def test_korean_exam_day_hours():
    s = session_table("KRX", "2026-11-19", "2026-11-19").iloc[0]
    assert (s["open"], s["close"]) == (U("2026-11-19 01:00"), U("2026-11-19 07:30"))
