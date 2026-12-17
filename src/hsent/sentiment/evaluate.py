"""Measure each engine on hand-labelled posts, one language at a time, before choosing."""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import f1_score, recall_score

from ..common import EVAL, PROCESSED
from .engines import ENGINES, GENERAL

LABELS = ["bearish", "neutral", "bullish"]


def sample(per_lang: int = 100) -> None:
    """Write one CSV per language with an empty `label` column. Existing files are never overwritten."""
    posts = pd.read_parquet(PROCESSED / "posts.parquet")
    news = pd.read_parquet(PROCESSED / "news.parquet").assign(source="news")
    pool = pd.concat([posts[["symbol", "source", "lang", "text", "url"]], news[["symbol", "source", "lang", "text", "url"]]])
    pool = pool[pool["text"].str.len().between(8, 900)].drop_duplicates("text")
    EVAL.mkdir(parents=True, exist_ok=True)
    for lang in ("zh", "ko", "en"):
        path, p = EVAL / f"labels_{lang}.csv", pool[pool["lang"] == lang]
        if path.exists():
            print(f"  {path.name} already exists, left alone")
            continue
        if p.empty:
            print(f"  {lang}: no posts collected yet")
            continue
        # Spread the sample across tickers and sources so one busy board does not dominate.
        p = p.sample(frac=1, random_state=7)
        p = p.assign(_n=p.groupby(["symbol", "source"]).cumcount()).sort_values("_n").head(per_lang)
        p = p.drop(columns="_n").assign(label="", labelled_by="", checked_by="")
        p.to_csv(path, index=False, encoding="utf-8-sig")
        print(f"  wrote {len(p)} posts to {path.name}; fill in `label` with {', '.join(LABELS)}")


def evaluate(engines: list[str] | None = None) -> pd.DataFrame:
    rows, rng = [], np.random.default_rng(0)
    sets = {}
    for path in sorted(EVAL.glob("labels_*.csv")):
        d = pd.read_csv(path, encoding="utf-8-sig", dtype=str, keep_default_na=False)
        d = d[d["label"].str.strip().str.lower().isin(LABELS)]
        if len(d):
            sets[path.stem.split("_")[1]] = d.assign(label=d["label"].str.strip().str.lower())
    if not sets:
        raise SystemExit("No labelled posts found in data/eval. Run `hsent label-sample` and fill in the labels first.")
    for name in engines or GENERAL:
        engine = ENGINES[name]()
        for lang, d in sets.items():
            y = d["label"].map(LABELS.index).to_numpy()
            hat = engine.probs(d["text"].tolist(), [lang] * len(d)).argmax(1)
            f1 = lambda i: f1_score(y[i], hat[i], average="macro", labels=[0, 1, 2], zero_division=0)  # noqa: E731
            boot = [f1(rng.integers(0, len(y), len(y))) for _ in range(500)]
            rec = recall_score(y, hat, average=None, labels=[0, 1, 2], zero_division=0)
            rows.append(dict(engine=name, lang=lang, n=len(y), macro_f1=f1(np.arange(len(y))), f1_lo=np.quantile(boot, .025),
                             f1_hi=np.quantile(boot, .975), **{f"recall_{l}": r for l, r in zip(LABELS, rec)},
                             human_checked=int((d["checked_by"].str.strip() != "").sum())))
    out = pd.DataFrame(rows)
    out.to_parquet(PROCESSED / "sentiment_eval.parquet")
    return out
