import numpy as np
import pandas as pd
import pytest
from conftest import NOW, make_prices

from hsent import features as F
from hsent import model as M
from hsent.common import tickers
from hsent.levels import levels

HOUR = pd.Timedelta(hours=1)
NO_NEWS = pd.DataFrame({"symbol": pd.Series(dtype=str), "available_utc": pd.Series(dtype="datetime64[ns, UTC]"), "score": pd.Series(dtype=float)})


def posts_for(start, score_at, per_hour=3, days=10):
    rows = []
    for t in tickers():
        src = "lihkg" if t["exchange"] == "HKEX" else "naver"
        for k in range(days * 24 * per_hour):
            at = start + k * HOUR / per_hour
            rows.append(dict(symbol=t["symbol"], source=src, created_utc=at, score=score_at(t["symbol"], at)))
    return pd.DataFrame(rows)


def coverage(start, end):
    return pd.DataFrame([dict(symbol=t["symbol"], source="lihkg" if t["exchange"] == "HKEX" else "naver", start_utc=start, end_utc=end,
                              complete=True) for t in tickers()])


def test_features_do_not_change_when_the_future_changes(market):
    bars, daily = market
    cut = bars["close_utc"].quantile(0.8)
    changed = bars.copy()
    changed.loc[changed["close_utc"] > cut, ["close", "volume"]] *= 3
    cols = ["symbol", "cutoff_utc", "vol", *F.PRICE]
    a, b = (F.price_table(x, daily, "hour") for x in (bars, changed))
    a, b = (x.loc[x["cutoff_utc"] <= cut, cols].reset_index(drop=True) for x in (a, b))
    pd.testing.assert_frame_equal(a, b)


def test_posts_and_news_after_the_cutoff_are_ignored(market):
    bars, daily = market
    rows = F.price_table(bars, daily, "hour").groupby("symbol").tail(1)
    cut, start = rows["cutoff_utc"].min(), NOW - pd.Timedelta(days=10)
    rows = rows[rows["cutoff_utc"] == cut]
    posts = posts_for(start, lambda s, at: 0.5 if at <= cut else -1.0)
    news = pd.DataFrame([dict(symbol=s, available_utc=cut + d, score=v) for s in rows["symbol"] for d, v in ((-HOUR, 0.2), (HOUR, -1.0))])
    out = F.add_sentiment(rows, posts, news, coverage(start, NOW))
    F.check_no_lookahead(out)
    assert (out["sent_24h"] > 0).all() and np.allclose(out[F.NEWS], 0.2)


def test_lookahead_check_really_fails():
    bad = pd.DataFrame({"cutoff_utc": [NOW], "last_input_utc": [NOW + HOUR], "target_utc": [NOW + 2 * HOUR]})
    with pytest.raises(AssertionError):
        F.check_no_lookahead(bad)


def test_uncollected_time_stays_missing_but_silence_is_a_true_zero(market):
    bars, daily = market
    rows = F.price_table(bars, daily, "hour")
    start = NOW - pd.Timedelta(days=10)
    none = posts_for(start, lambda s, at: 0.0).iloc[:0]
    out = F.add_sentiment(rows, none, NO_NEWS, coverage(start, NOW))
    before, after = out[out["cutoff_utc"] < start + 24 * HOUR], out[out["cutoff_utc"] >= start + 24 * HOUR]
    assert before[[*F.SENT, "n_posts_24h"]].isna().all().all()
    assert (after["n_posts_24h"] == 0).all() and after["sent_24h"].isna().all()


def test_levels_ignore_later_sessions(market):
    _, daily = market
    d = daily[daily["symbol"] == "0700.HK"].reset_index(drop=True)
    cut = d["close_utc"].iloc[-40]
    price = d["close"].iloc[-40]
    assert levels(d, price, cut) == levels(d.iloc[:-39], price, cut)
    x = levels(d, price, cut)
    assert (x["support"] is None or x["support"]["price"] < price) and (x["resistance"] is None or x["resistance"]["price"] > price)


def test_walk_forward_trains_only_on_known_outcomes(market, monkeypatch):
    rows = F.price_table(*market, "hour")
    rows = rows[rows["y"].notna()].tail(4000)
    seen = []
    monkeypatch.setattr(M, "fit", lambda train, feats: seen.append(train["target_utc"].max()) or type("P", (), {"predict": lambda s, x: np.zeros(len(x))})())
    sessions = sorted(rows["session"].unique())
    M.walk_forward(rows, F.PRICE, rows["session"], sessions[-5])
    first = [rows.loc[rows["session"] == s, "cutoff_utc"].min() for s in sessions[-5:]]
    assert len(seen) == 5 and all(a <= b for a, b in zip(seen, first))


def window_result(linked: bool):
    """Prices that follow (or ignore) the mood of the previous hours."""
    rng, start = np.random.default_rng(3), NOW - pd.Timedelta(days=10)
    mood = {(t["symbol"], k): rng.choice([-0.8, 0.8]) for t in tickers() for k in range(-1, 12)}
    at_day = lambda s, at: mood[(s, (at - start) // pd.Timedelta(days=1))]  # noqa: E731
    shock = (lambda s, at: 0.006 * np.sign(at_day(s, at)) if at > start else 0) if linked else None
    bars, daily = make_prices(seed=5, days=120, shock=shock)
    rows = F.add_sentiment(F.price_table(bars, daily, "hour"), posts_for(start, at_day), NO_NEWS, coverage(start, NOW))
    scores, status, links = M.run_window(rows, "hour")
    s = pd.DataFrame(scores)
    s = s[(s["exchange"] == "KRX") & (s["segment"] == "all_tests")].set_index("model")
    return s, status["KRX"], pd.DataFrame(links).set_index(["exchange", "feature"])


def test_a_planted_signal_is_found():
    s, status, links = window_result(linked=True)
    assert status["enough"]
    assert s.at["price_sentiment", "skill_lo"] > 0 and s.at["price_sentiment", "gain"] > 0
    assert links.at[("KRX", "sent_24h"), "link_lo"] > 0


@pytest.mark.parametrize("real", [True, False])
def test_sentiment_is_credited_only_for_what_prices_do_not_show(market, real):
    """The mood moves the next price directly, so momentum cannot give it away."""
    rows = F.price_table(*market, "hour")
    rows = rows[rows["cutoff_utc"] > NOW - pd.Timedelta(days=10)].reset_index(drop=True)
    rng = np.random.default_rng(2)
    rows[F.NEWS], rows["mentions_rel"], rows["sent_24h"] = np.nan, rng.normal(size=len(rows)), rng.normal(size=len(rows))
    if real:
        rows["y"] += rows["sent_24h"]
    scores, _, _ = M.run_window(rows, "hour")
    gains = [s["gain_lo"] for s in scores if s["segment"] == "all_tests" and s["model"] == "price_sentiment"]
    assert len(gains) == 2 and all((g > 0) == real for g in gains)


def test_unrelated_sentiment_is_not_credited():
    s, _, links = window_result(linked=False)
    assert s.at["price_sentiment", "skill_lo"] <= 0 and s.at["price_sentiment", "gain_lo"] <= 0
    assert links.at[("KRX", "sent_24h"), "link_lo"] <= 0


def test_little_data_is_called_out(market):
    rows = F.price_table(*market, "day")
    start = NOW - pd.Timedelta(days=10)
    out = F.add_sentiment(rows, posts_for(start, lambda s, at: 0.3), NO_NEWS, coverage(start, NOW))
    scores, status, links = M.run_window(out, "day")
    assert {s["verdict"] for s in scores} <= {"not enough data to say", "no test rows"}
    assert all(np.isnan(s.get("skill_lo", np.nan)) for s in scores) and all(np.isnan(x["link_lo"]) for x in links)
    assert not status["KRX"]["enough"] and "needs" in status["KRX"]["reason"]


def test_an_exchange_without_posts_is_tested_on_news_alone(market):
    """Hong Kong has news but no posts; Korea has both. Neither may borrow the other's data."""
    rows, start = F.price_table(*market, "hour"), NOW - pd.Timedelta(days=10)
    rng = np.random.default_rng(1)
    news = pd.DataFrame([dict(symbol=t["symbol"], available_utc=start + k * 6 * HOUR, score=rng.uniform(-1, 1)) for t in tickers() for k in range(40)])
    cov = coverage(start, NOW)
    posts = posts_for(start, lambda s, at: rng.uniform(-1, 1))
    out = F.add_sentiment(rows, posts[posts["source"] == "naver"], news, cov[cov["source"] == "naver"])
    scores, status, _ = M.run_window(out, "hour")
    assert status["HKEX"]["feats"] == [F.NEWS] and status["KRX"]["feats"] == [*F.SENT, F.NEWS]
    assert status["HKEX"]["enough"] and {s["exchange"] for s in scores} == {"HKEX", "KRX"}


def test_gain_compares_models_on_the_same_predictions():
    rows = pd.DataFrame(dict(y=[1.0, -1.0, 1.0, -1.0], vol=0.01, cutoff_utc=[NOW + i * HOUR for i in range(4)]))
    same, perfect = M.gain(rows, rows["y"] * 0, rows["y"] * 0), M.gain(rows, rows["y"] * 0, rows["y"])
    assert same["gain"] == 0 and np.isclose(perfect["gain"], 1) and M.gain(rows, rows["y"] * 0, rows["y"] * np.nan) == {}
