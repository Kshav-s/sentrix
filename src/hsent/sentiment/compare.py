"""Compare the pre-trained Korean engines on the Naver posts we already hold, and find the posts they are least sure about.

Nothing is trained here and the engine in use does not change. Two kinds of evidence, kept apart:
  labelled posts   how often each engine agrees with the label: a person's if there is one, otherwise an AI draft
  every post       how sure the engines are and how often they contradict each other, which needs no label
"""
from __future__ import annotations

import time

import numpy as np
import pandas as pd

from ..common import CACHE, PROCESSED, config
from . import forum
from .engines import ENGINES, by_length
from .evaluate import LABELS

BENCHMARK = "forum"                                             # XLM-R + BGE-M3, the best on the development posts
PARTS = {"forum": ("xlmr", "bge")}                              # engines that are an average of others
MODELS = ("nli", "xlmr", "bge", "finbert", "lexicon")           # the ones that are really run
JUDGES = ("nli", "xlmr", "bge")                                 # vote on uncertainty; the other two mostly answer "neutral"
SPEED_POSTS = 1000
# Who made each model and what it learned from, as stated on its Hugging Face page (read 2026-12-17).
IDENTITY = {
    "nli": ("MoritzLaurer/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7", "Sentence-pair reasoning in 27 languages. We ask it whether the author expects the price to rise or fall"),
    "forum": ("XLM-R and BGE-M3", "The average of the two models below"),
    "bge": ("MoritzLaurer/bge-m3-zeroshot-v2.0", "General text classification in many languages. We ask it three questions in Korean"),
    "xlmr": ("cardiffnlp/twitter-xlm-roberta-base-sentiment", "Tweets labelled for sentiment in 8 languages, Korean not among them"),
    "finbert": ("snunlp/KR-FinBert-SC", "Korean finance news and analyst reports"),
    "lexicon": ("Our own short word list", "Counts words for rising and falling prices"),
}


def _cached(engine: str, texts: list[str]) -> np.ndarray:
    """(bearish, neutral, bullish) per text. Saved by text, so only new posts are ever scored."""
    path = CACHE / f"korean_{engine}.parquet"
    have = pd.read_parquet(path) if path.exists() else pd.DataFrame(columns=LABELS, dtype="float32")
    todo = [t for t in dict.fromkeys(texts) if t not in have.index]
    if todo:
        model = ENGINES[engine]()
        for i in range(0, len(todo), 10000):                    # save as we go: a full pass takes minutes
            part = todo[i:i + 10000]
            p = by_length(model.probs, part, ["ko"] * len(part)).astype("float32")
            have = pd.concat([have, pd.DataFrame(p, index=part, columns=LABELS)]) if len(have) else pd.DataFrame(p, index=part, columns=LABELS)
            CACHE.mkdir(parents=True, exist_ok=True)
            have.to_parquet(path)
            print(f"  {engine}: {i + len(part):,} of {len(todo):,} new posts", flush=True)
    return have.loc[texts, LABELS].to_numpy()


def probabilities(texts: list[str], models=MODELS) -> dict[str, np.ndarray]:
    p = {m: _cached(m, texts) for m in models}
    return {**p, **{k: sum(p[x] for x in v) / len(v) for k, v in PARTS.items() if set(v) <= set(p)}}


def uncertainty(p: dict[str, np.ndarray]) -> np.ndarray:
    """0 = every model gives the same confident answer, 1 = no idea. Entropy of the models' average answer."""
    mean = np.clip(sum(p[m] for m in JUDGES) / len(JUDGES), 1e-9, 1)
    return -(mean * np.log(mean)).sum(1) / np.log(3)


def labelled() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Every engine against the labels, and whether the uncertainty number means anything."""
    d = forum.load()
    d = d.assign(y=forum.truth(d))
    d = d[(d["y"] != "") & d["split"].isin(["dev", "test"])].reset_index(drop=True)
    p, y, now = probabilities(d["text"].tolist()), d["y"].map(LABELS.index).to_numpy(), config()["sentiment_engine"]["ko"]
    rows, bands = [], []
    for split in ("dev", "test"):
        i = np.flatnonzero(d["split"] == split)
        for e in (BENCHMARK, "bge", "xlmr", "nli", "finbert", "lexicon"):
            hat, m = p[e][i].argmax(1), np.zeros((3, 3), int)
            np.add.at(m, (y[i], hat), 1)
            gain = forum.f1_difference(y[i], p[now][i].argmax(1), hat) if e == BENCHMARK and now != e else (np.nan,) * 3
            rows.append(dict(split=split, engine=e, **forum.score(y[i], hat), matrix=str(m.tolist()), human=int((d["label"].iloc[i] != "").sum()),
                             gain_over_nli=gain[0], gain_lo=gain[1], gain_hi=gain[2]))
    u = uncertainty(p)
    third = pd.qcut(pd.Series(u).rank(method="first"), 3, labels=["low", "middle", "high"])
    for b in ("low", "middle", "high"):
        i = np.flatnonzero(third == b)
        if not len(i):
            continue
        bands.append(dict(band=b, n=len(i), lo=float(u[i].min()), hi=float(u[i].max()), unsure=float((d["unsure"].iloc[i] == "yes").mean()),
                          **{e: float((p[e][i].argmax(1) == y[i]).mean()) for e in ("nli", BENCHMARK)}))
    return pd.DataFrame(rows), pd.DataFrame(bands)


def every_post() -> pd.DataFrame:
    """Each Korean post in the 10-day window: what the engine in use says, what the benchmark says, and how unsure they are."""
    posts = pd.read_parquet(PROCESSED / "posts.parquet")
    posts = posts[(posts["source"] == "naver") & (posts["lang"] == "ko") & (posts["window"] == "latest")].reset_index(drop=True)
    if posts.empty:
        return pd.DataFrame()
    p = probabilities(posts["text"].tolist(), JUDGES)
    out = posts[["post_id", "symbol", "created_utc", "url"]].assign(uncertainty=uncertainty(p), length=posts["text"].str.len())
    for e in (*JUDGES, BENCHMARK):
        out[e] = np.array(LABELS)[p[e].argmax(1)]
        out[f"{e}_sure"] = p[e].max(1)
        out[f"{e}_score"] = p[e][:, 2] - p[e][:, 0]
    a, b = out["nli"], out[BENCHMARK]
    out["opposite"] = ((a == "bullish") & (b == "bearish")) | ((a == "bearish") & (b == "bullish"))
    return out


def speed() -> pd.DataFrame:
    """Posts per second and memory on this computer, on the same posts for every engine."""
    import torch
    posts = pd.read_parquet(PROCESSED / "posts.parquet")
    texts = posts.loc[(posts["source"] == "naver") & (posts["lang"] == "ko"), "text"].drop_duplicates()
    texts = texts.sample(min(SPEED_POSTS, len(texts)), random_state=1).tolist()
    gpu, rows = torch.cuda.is_available(), []
    for e in ("nli", BENCHMARK, "bge", "xlmr", "finbert"):
        model = ENGINES[e]()
        model.probs(texts[:64], ["ko"] * 64)                    # warm up
        if gpu:
            torch.cuda.reset_peak_memory_stats()
        start = time.perf_counter()
        by_length(model.probs, texts, ["ko"] * len(texts))      # returns plain arrays, so the GPU has finished
        rows.append(dict(engine=e, posts_per_second=len(texts) / (time.perf_counter() - start), gpu_gb=torch.cuda.max_memory_allocated() / 1e9 if gpu else np.nan,
                         device=torch.cuda.get_device_name() if gpu else "processor"))
        del model
        if gpu:
            torch.cuda.empty_cache()
    return pd.DataFrame(rows)


def run(measure_speed: bool = True) -> dict[str, pd.DataFrame]:
    out = {}
    if forum.FILE.exists() and (forum.truth(forum.load()) != "").any():
        out["forum_engines"], out["korean_bands"] = labelled()
    out["korean_posts"] = every_post()
    if measure_speed:
        out["korean_speed"] = speed()
    for name, df in out.items():
        if len(df):
            df.to_parquet(PROCESSED / f"{name}.parquet")
    return out
