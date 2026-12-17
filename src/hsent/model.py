"""Ridge models judged by walk-forward tests against "the price will not change".

Two separate experiments, never mixed:
  long    price features only, about two years of history. Says nothing about sentiment.
  window  price-only and price+sentiment, both trained and tested on the same rows, limited to the
          period where sentiment was really collected.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from .features import NEWS, PRICE, SENT

ALPHAS = (1.0, 10.0, 100.0, 1000.0, 10000.0)
CLIP = 4.0                  # training targets only, in units of recent volatility
MIN_TEST_ROWS = 30
MIN_TEST_CUTOFFS = 8        # ten tickers at one moment are not ten independent tests
MIN_TRAIN_SESSIONS = 4
HOLDOUT_SESSIONS = 2
MODELS = {"no_change": "No change", "price_only": "Price only", "price_sentiment": "Price + sentiment"}


def fit(train: pd.DataFrame, feats: list[str]):
    """Pick the ridge penalty on the newest fifth of the training sessions, then refit on all of them."""
    train = train.sort_values("cutoff_utc")
    y = train["y"].clip(-CLIP, CLIP)
    sessions = np.sort(train["session"].unique())
    split = sessions[-max(1, len(sessions) // 5)]
    inner, val = train["session"] < split, train["session"] >= split
    inner &= train["target_utc"] <= train.loc[val, "cutoff_utc"].min()
    best = ALPHAS[-1]
    if inner.sum() >= 20:
        errs = []
        for a in ALPHAS:
            m = make_pipeline(StandardScaler(), Ridge(alpha=a)).fit(train.loc[inner, feats], y[inner])
            errs.append((y[val] - m.predict(train.loc[val, feats])).abs().mean())
        best = ALPHAS[int(np.argmin(errs))]
    return make_pipeline(StandardScaler(), Ridge(alpha=best)).fit(train[feats], y)


def walk_forward(rows: pd.DataFrame, feats: list[str], blocks: pd.Series, first_test) -> pd.Series:
    """Predict each block from rows whose outcome was already known when the block began."""
    pred = pd.Series(np.nan, index=rows.index)
    for b in sorted(blocks[blocks >= first_test].unique()):
        test = rows[blocks == b]
        train = rows[rows["target_utc"] <= test["cutoff_utc"].min()]
        if len(train) >= 20:
            pred[test.index] = fit(train, feats).predict(test[feats])
    return pred


def metrics(rows: pd.DataFrame, pred: pd.Series, cluster: str, seed: int = 0) -> dict:
    """Errors in percent of price. The interval resamples whole clusters because tickers move together."""
    d = pd.DataFrame({"p": pred, "y": rows["y"], "v": rows["vol"], "c": rows[cluster]}).dropna()
    if d.empty:
        return {"n": 0, "n_cutoffs": 0}
    actual = np.exp(d["y"] * d["v"])
    d["e"] = (np.exp(d["p"] * d["v"]) - actual).abs() / actual * 100
    d["e0"] = (1 - actual).abs() / actual * 100
    moved = (d["y"] != 0) & (d["p"] != 0)
    d["hit"] = np.where(moved, np.sign(d["p"]) == np.sign(d["y"]), np.nan)
    agg = d.groupby("c").agg(e=("e", "sum"), e0=("e0", "sum"), hits=("hit", "sum"), moved=("hit", "count"))
    pick = np.random.default_rng(seed).integers(0, len(agg), (2000, len(agg)))
    a = agg.to_numpy(dtype=float)[pick].sum(1)
    with np.errstate(invalid="ignore", divide="ignore"):
        skill, acc = 1 - a[:, 0] / a[:, 1], a[:, 2] / a[:, 3]
    has_dir = moved.any()
    return dict(n=len(d), n_cutoffs=int(rows.loc[d.index, "cutoff_utc"].nunique()), mae=d["e"].mean(), mae_no_change=d["e0"].mean(),
                skill=1 - d["e"].sum() / d["e0"].sum(), skill_lo=np.nanquantile(skill, .025), skill_hi=np.nanquantile(skill, .975),
                accuracy=d["hit"].mean() if has_dir else np.nan, acc_lo=np.nanquantile(acc, .025) if has_dir else np.nan,
                acc_hi=np.nanquantile(acc, .975) if has_dir else np.nan)


def _too_few(m: dict, rows: int = MIN_TEST_ROWS) -> bool:
    return m["n"] < rows or m["n_cutoffs"] < MIN_TEST_CUTOFFS


def _hide_ranges(m: dict) -> dict:
    """A 95% range from a handful of moments looks precise and is not, so it is left empty."""
    return {k: np.nan if k.endswith(("_lo", "_hi")) else v for k, v in m.items()}


def verdict(m: dict) -> str:
    if not m.get("n"):
        return "no test rows"
    if _too_few(m):
        return "not enough data to say"
    if m["skill_lo"] > 0:
        return "beat the no-change baseline"
    if m["skill_hi"] < 0:
        return "did worse than the no-change baseline"
    return "did not beat the no-change baseline"


def _score(rows, pred, experiment, horizon, model, segment, cluster):
    out = []
    for ex in ("All", *sorted(rows["exchange"].unique())):
        r = rows if ex == "All" else rows[rows["exchange"] == ex]
        m = metrics(r, pred.reindex(r.index), cluster)
        out.append(dict(experiment=experiment, horizon=horizon, model=model, segment=segment, exchange=ex, **m, verdict=verdict(m)))
    return out


def run_long(rows: pd.DataFrame, horizon: str) -> tuple[list[dict], pd.DataFrame]:
    """Price-only walk-forward over the last year, refitted monthly."""
    r = rows[rows["y"].notna()]
    month = r["cutoff_utc"].dt.strftime("%Y-%m")
    months = sorted(month.unique())
    pred = walk_forward(r, PRICE, month, months[-12])
    tested = r[pred.notna()].assign(pred=pred[pred.notna()], horizon=horizon)
    return _score(tested, tested["pred"], "long", horizon, "price_only", "walk_forward", "session"), tested


def _resample(values: pd.DataFrame, clusters: pd.Series, seed: int = 0) -> np.ndarray:
    """Column totals for 2000 redraws of whole clusters."""
    agg = values.groupby(clusters).sum().to_numpy(dtype=float)
    return agg[np.random.default_rng(seed).integers(0, len(agg), (2000, len(agg)))].sum(1)


def gain(rows: pd.DataFrame, base: pd.Series, other: pd.Series, cluster: str = "cutoff_utc") -> dict:
    """How much smaller `other`'s misses are than `base`'s on the same predictions, as a share of `base`'s."""
    d = pd.DataFrame({"a": base, "b": other, "y": rows["y"], "v": rows["vol"], "c": rows[cluster]}).dropna()
    if d.empty:
        return {}
    actual = np.exp(d["y"] * d["v"])
    miss = pd.DataFrame({k: (np.exp(d[k] * d["v"]) - actual).abs() / actual for k in "ab"})
    t = _resample(miss, d["c"])
    draws = 1 - t[:, 1] / t[:, 0]
    return dict(gain=1 - miss["b"].sum() / miss["a"].sum(), gain_lo=np.quantile(draws, .025), gain_hi=np.quantile(draws, .975))


def rank_link(rows: pd.DataFrame, feature: str, cluster: str = "cutoff_utc") -> dict:
    """Rank correlation between a feature and the next move. No model is fitted, so every known row counts."""
    d = rows[[feature, "y", cluster]].dropna()
    if len(d) < 10 or d[feature].nunique() < 3:
        return dict(n=len(d), n_cutoffs=d[cluster].nunique(), link=np.nan, link_lo=np.nan, link_hi=np.nan)
    x, y = d[feature].rank(), d["y"].rank()
    parts = pd.DataFrame({"n": 1.0, "x": x, "y": y, "xx": x * x, "yy": y * y, "xy": x * y})

    def corr(t):
        n, sx, sy, xx, yy, xy = np.atleast_2d(t).T
        with np.errstate(invalid="ignore", divide="ignore"):
            return (n * xy - sx * sy) / np.sqrt((n * xx - sx**2) * (n * yy - sy**2))

    draws = corr(_resample(parts, d[cluster]))
    out = dict(n=len(d), n_cutoffs=d[cluster].nunique(), link=float(corr(parts.sum().to_numpy())[0]),
               link_lo=np.nanquantile(draws, .025), link_hi=np.nanquantile(draws, .975))
    return _hide_ranges(out) if _too_few(out) else out


def sentiment_rows(r: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    """Rows with complete sentiment, and the features used.

    Posts and news each join only if they exist for at least 80% of rows since they were first collected.
    Hong Kong has almost no posts, so there the test falls back to news instead of having no rows at all.
    """
    feats = []
    for group in (SENT, [NEWS]):
        have = r[group].notna().all(axis=1)
        if have.any() and have[r["cutoff_utc"] >= r.loc[have, "cutoff_utc"].min()].mean() >= 0.8:
            feats += group
    return (r[r[feats].notna().all(axis=1)] if feats else r.iloc[:0]), feats


def run_window(rows: pd.DataFrame, horizon: str) -> tuple[list[dict], dict, list[dict]]:
    """Price-only vs price+sentiment on identical rows, one separate experiment per exchange.

    Returns (scores, status per exchange, links between each sentiment feature and the next move).
    Segment `all_tests` is every test row; `walk_forward` and `holdout` (last two sessions) split it.
    """
    scores, status, links = [], {}, []
    need = f"The comparison needs {MIN_TEST_ROWS} test rows at {MIN_TEST_CUTOFFS} or more different times"
    for ex in sorted(rows["exchange"].unique()):
        r, feats = sentiment_rows(rows[rows["y"].notna() & (rows["exchange"] == ex)])
        sessions = sorted(r["session"].unique())
        base = dict(enough=False, n_rows=len(r), n_sessions=len(sessions), n_test=0, n_cutoffs=0, feats=feats)
        links += [dict(horizon=horizon, exchange=ex, feature=f, **rank_link(r, f)) for f in feats]
        if len(sessions) <= MIN_TRAIN_SESSIONS:
            why = "No usable sentiment yet" if r.empty else f"Sentiment covers only {len(sessions)} completed sessions"
            status[ex] = {**base, "reason": f"{why}. {need}."}
            continue
        held = r["session"].isin(sessions[-HOLDOUT_SESSIONS:])
        preds = {name: walk_forward(r, cols, r["session"], sessions[MIN_TRAIN_SESSIONS])
                 for name, cols in (("price_only", PRICE), ("price_sentiment", [*PRICE, *feats]))}
        for seg, mask in (("all_tests", held | ~held), ("walk_forward", ~held), ("holdout", held)):
            for name, pred in preds.items():
                m = metrics(r[mask], pred[mask], "cutoff_utc")
                extra = gain(r[mask], preds["price_only"][mask], pred[mask]) if name == "price_sentiment" else {}
                row = dict(experiment="window", horizon=horizon, model=name, segment=seg, exchange=ex, **m, verdict=verdict(m), **extra)
                scores.append(_hide_ranges(row) if _too_few(m) else row)
                if seg == "all_tests":
                    base.update(n_test=m["n"], n_cutoffs=m["n_cutoffs"])
        enough = base["n_test"] >= MIN_TEST_ROWS and base["n_cutoffs"] >= MIN_TEST_CUTOFFS
        reason = f"{base['n_test']} test rows at {base['n_cutoffs']} different times." + ("" if enough else f" {need}.")
        status[ex] = {**base, "enough": enough, "reason": reason}
    return scores, status, links


def headline_model(scores: pd.DataFrame, horizon: str, exchange: str, window_enough: bool) -> str:
    """Fixed rule: a model leads only if it clearly beat no-change, and sentiment must also clearly beat price only."""
    s = scores[(scores["horizon"] == horizon) & (scores["segment"] == "walk_forward") & (scores["exchange"] == exchange)]
    if "skill_lo" not in s:
        return "no_change"
    if window_enough:
        w = s[s["experiment"] == "window"].set_index("model")
        if {"price_only", "price_sentiment"} <= set(w.index) and w.at["price_sentiment", "skill_lo"] > 0 \
                and w.at["price_sentiment", "gain_lo"] > 0:
            return "price_sentiment"
    long = s[s["experiment"] == "long"]
    return "price_only" if len(long) and long["skill_lo"].iloc[0] > 0 else "no_change"
