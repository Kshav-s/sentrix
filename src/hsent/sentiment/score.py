"""Score posts and news with the chosen engine per language. Results are cached by text."""
from __future__ import annotations

import hashlib

import pandas as pd

from ..common import CACHE, PROCESSED, config
from .engines import ENGINES


def _key(engine: str, lang: str, text: str) -> str:
    return hashlib.sha1(f"{engine}|{lang}|{text}".encode()).hexdigest()


def run() -> None:
    chosen = config()["sentiment_engine"]
    path = CACHE / "scores.parquet"
    cache = dict(pd.read_parquet(path).itertuples(index=False)) if path.exists() else {}
    loaded = {}
    for name in ("posts", "news"):
        df = pd.read_parquet(PROCESSED / f"{name}.parquet")
        lang = df["lang"]
        # A language no engine was chosen for (a few Japanese posts) counts as neutral instead of being guessed at.
        engine = lang.map({**chosen, "other": "none"})
        if name == "news" and chosen.get("ko_news"):
            engine = engine.mask(lang == "ko", chosen["ko_news"])
        if len(df) and engine.isna().any():
            missing = sorted(lang[engine.isna()].unique())
            raise SystemExit(f"No sentiment engine chosen for: {', '.join(missing)}. Run `hsent evaluate`, then set sentiment_engine in config/universe.yaml.")
        keys = [_key(e, l, t) for e, l, t in zip(engine, lang, df["text"])]
        cache.update({k: 0.0 for k, e in zip(keys, engine) if e == "none"})
        for e in engine[engine != "none"].unique():
            todo = {k: (t, l) for k, t, l, e2 in zip(keys, df["text"], lang, engine) if e2 == e and k not in cache}
            if not todo:
                continue
            model = loaded.setdefault(e, None) or ENGINES[e]()
            loaded[e] = model
            p = model.probs([t for t, _ in todo.values()], [l for _, l in todo.values()])
            cache.update(zip(todo, (p[:, 2] - p[:, 0]).tolist()))
            print(f"  scored {len(todo)} {name} with {e}")
        df["score"], df["engine"] = [cache[k] for k in keys], engine
        df.to_parquet(PROCESSED / f"{name}_scored.parquet")
    CACHE.mkdir(parents=True, exist_ok=True)
    pd.DataFrame({"key": list(cache), "score": list(cache.values())}).to_parquet(path)
