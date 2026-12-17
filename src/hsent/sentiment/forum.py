"""Korean forum labels: the page a person checks them on, reading the answers back, and measuring engines on them.

`data/eval/forum_ko.csv` holds three sets of Naver posts that share no authors:
  dev    used to choose between engines
  test   used once, to confirm the choice
  train  used only for fine-tuning
`draft` is an AI's suggestion. `label` is a person's answer, and the only thing fine-tuning may learn from.
"""
from __future__ import annotations

import json
from pathlib import Path

import jinja2
import numpy as np
import pandas as pd
from sklearn.metrics import f1_score

from ..common import EVAL, REPORTS, tickers
from .evaluate import LABELS

FILE = EVAL / "forum_ko.csv"
ORDER = {"test": 0, "dev": 1, "train": 2}     # the checker's time goes to the test set first


def load() -> pd.DataFrame:
    return pd.read_csv(FILE, encoding="utf-8-sig", dtype=str, keep_default_na=False)


def build_page() -> Path:
    """One offline page. The AI's draft is never shown, so it cannot sway the checker."""
    d = load()
    names = {t["symbol"]: f"{t['name']} ({t['local']})" for t in tickers("KRX")}
    d = d.sort_values("split", key=lambda s: s.map(ORDER), kind="stable")
    rows = [dict(id=r.id, split=r.split, stock=names[r.symbol], text=r.text, url=r.url, label=r.label) for r in d.itertuples()]
    env = jinja2.Environment(loader=jinja2.FileSystemLoader(Path(__file__).parent), autoescape=True)
    html = env.get_template("label_page.html.j2").render(data=json.dumps(rows, ensure_ascii=False).replace("</", "<\\/"))
    REPORTS.mkdir(exist_ok=True)
    path = REPORTS / "label_korean_posts.html"
    path.write_text(html, encoding="utf-8")
    return path


def import_answers(path: str) -> dict:
    """Merge the CSV saved by the labelling page. Unknown ids, unknown labels and unnamed checkers are refused."""
    new, d = pd.read_csv(path, encoding="utf-8-sig", dtype=str, keep_default_na=False), load().set_index("id")
    missing = {"id", "label", "checked_by"} - set(new.columns)
    if missing:
        raise SystemExit(f"{path} has no column: {', '.join(sorted(missing))}")
    bad = new[~new["label"].isin(LABELS) | ~new["id"].isin(d.index) | (new["checked_by"].str.strip() == "") | new["id"].duplicated()]
    if len(bad):
        raise SystemExit(f"{len(bad)} rows have an unknown id or label, a repeated id, or no checker name. Nothing was imported. First: {bad.iloc[0].to_dict()}")
    d.loc[new["id"], ["label", "checked_by"]] = new[["label", "checked_by"]].to_numpy()
    d.reset_index()[load().columns].to_csv(FILE, index=False, encoding="utf-8-sig")
    both = d[(d["label"] != "") & (d["draft"] != "")]
    return dict(imported=len(new), checked=int((d["label"] != "").sum()), compared=len(both),
                agreement=float((both["label"] == both["draft"]).mean()) if len(both) else float("nan"))


def truth(d: pd.DataFrame) -> pd.Series:
    """A person's label where there is one, otherwise the draft."""
    return d["label"].where(d["label"] != "", d["draft"])


def score(y: np.ndarray, hat: np.ndarray, seed: int = 0) -> dict:
    f1 = lambda i: f1_score(y[i], hat[i], average="macro", labels=[0, 1, 2], zero_division=0)  # noqa: E731
    rng, every = np.random.default_rng(seed), np.arange(len(y))
    boot = [f1(rng.integers(0, len(y), len(y))) for _ in range(1000)]
    return dict(n=len(y), accuracy=float((y == hat).mean()), always_bearish=float((y == 0).mean()), macro_f1=float(f1(every)),
                f1_lo=float(np.quantile(boot, .025)), f1_hi=float(np.quantile(boot, .975)),
                **{f"recall_{l}": float((hat[y == k] == k).mean()) for k, l in enumerate(LABELS)})


def f1_difference(y: np.ndarray, a: np.ndarray, b: np.ndarray, seed: int = 0) -> tuple[float, float, float]:
    """Macro F1 of b minus a on the same posts, with a 95% range."""
    f1 = lambda h, i: f1_score(y[i], h[i], average="macro", labels=[0, 1, 2], zero_division=0)  # noqa: E731
    rng, every = np.random.default_rng(seed), np.arange(len(y))
    boot = [f1(b, i) - f1(a, i) for i in (rng.integers(0, len(y), len(y)) for _ in range(1000))]
    return float(f1(b, every) - f1(a, every)), float(np.quantile(boot, .025)), float(np.quantile(boot, .975))
