"""Fine-tune a pre-trained Korean model on forum posts that a person has labelled.

Never trains from scratch, and never learns from AI drafts: without enough checked labels it stops.
The starting model is KF-DeBERTa (owner's decision, 2026-12-17). The saved table behind that choice came from one
trial on AI drafts. It shows which model suits forum language, not how accurate a fine-tuned model would be, so
`--pilot` now needs checked labels too.
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from ..common import PROCESSED, ROOT
from . import forum
from .evaluate import LABELS

BASES = {"kf-deberta": "kakaobank/kf-deberta-base", "kr-finbert": "snunlp/KR-FinBert", "kcelectra": "beomi/KcELECTRA-base-v2022"}
MODELS = ROOT / "models"
MIN_CHECKED = {"train": 500, "dev": 100, "test": 200}
MIN_PILOT = 300


def _fit(base: str, train: tuple, val: tuple | None, epochs: int = 4, lr: float = 3e-5, batch: int = 16, seed: int = 0):
    """Standard fine-tuning: every layer, class-weighted loss. Keeps the epoch that does best on `val` if given."""
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_linear_schedule_with_warmup
    torch.manual_seed(seed)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    tok = AutoTokenizer.from_pretrained(base)
    model = AutoModelForSequenceClassification.from_pretrained(base, num_labels=3, id2label=dict(enumerate(LABELS)),
                                                              label2id={l: i for i, l in enumerate(LABELS)}).float().to(device)
    texts, y = train
    weight = torch.tensor(len(y) / (3 * np.maximum(np.bincount(y, minlength=3), 1)), dtype=torch.float32, device=device)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.01)
    steps = epochs * -(-len(y) // batch)
    sched, rng, best = get_linear_schedule_with_warmup(opt, steps // 10, steps), np.random.default_rng(seed), (-1.0, None)
    for _ in range(epochs):
        model.train()
        order = rng.permutation(len(y))
        for i in range(0, len(y), batch):
            b = order[i:i + batch]
            enc = tok([texts[j] for j in b], return_tensors="pt", truncation=True, max_length=192, padding=True).to(device)
            loss = torch.nn.functional.cross_entropy(model(**enc).logits, torch.tensor(y[b], device=device), weight=weight)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(), sched.step(), opt.zero_grad()
        if val:
            f1 = forum.score(val[1], predict(tok, model, val[0]))["macro_f1"]
            if f1 > best[0]:
                best = (f1, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()})
    if best[1]:
        model.load_state_dict(best[1])
    return tok, model


def predict(tok, model, texts: list[str]) -> np.ndarray:
    import torch
    model.eval()
    out = []
    for i in range(0, len(texts), 64):
        enc = tok(texts[i:i + 64], return_tensors="pt", truncation=True, max_length=192, padding=True).to(model.device)
        with torch.no_grad():
            out.append(model(**enc).logits.argmax(-1).cpu().numpy())
    return np.concatenate(out)


def pilot(bases: list[str] | None = None, folds: int = 5) -> pd.DataFrame:
    """Five-fold test on posts checked by a person, to compare starting models. Saves the scores, never a model."""
    d = forum.load()
    d = d[d["label"] != ""].reset_index(drop=True)
    if len(d) < MIN_PILOT:
        raise SystemExit(f"Only {len(d)} posts are checked by a person; comparing starting models needs {MIN_PILOT}. AI drafts are not used for training.")
    import torch
    y, texts = d["label"].map(LABELS.index).to_numpy(), d["text"].tolist()
    fold = np.random.default_rng(0).permutation(len(d)) % folds
    rows, preds = [], {}
    for name in bases or list(BASES):
        hat = np.zeros(len(d), dtype=int)
        for k in range(folds):
            tr, te = np.flatnonzero(fold != k), np.flatnonzero(fold == k)
            tok, model = _fit(BASES[name], ([texts[i] for i in tr], y[tr]), None)
            hat[te] = predict(tok, model, [texts[i] for i in te])
            del tok, model
            torch.cuda.empty_cache()
        preds[name] = hat
        rows.append(dict(base=name, **forum.score(y, hat)))
        print(f"  {name}: macro F1 {rows[-1]['macro_f1']:.3f}", flush=True)
    out = pd.DataFrame(rows)
    out.to_parquet(PROCESSED / "finetune_pilot.parquet")
    out.attrs["preds"] = preds
    return out


def run(name: str = "kf-deberta") -> dict:
    """The real thing: learn from checked train posts, pick the epoch on dev, judge once on test."""
    from ..common import config
    from .engines import ENGINES
    d = forum.load()
    have = d[d["label"] != ""].groupby("split").size()
    short = [f"{s} {have.get(s, 0)}/{n}" for s, n in MIN_CHECKED.items() if have.get(s, 0) < n]
    if short:
        raise SystemExit("Not enough posts checked by a person yet: " + ", ".join(short)
                         + ".\nOpen reports/label_korean_posts.html, then run `hsent import-labels FILE`.")
    d = d[d["label"] != ""].assign(y=lambda x: x["label"].map(LABELS.index))
    part = {s: (g["text"].tolist(), g["y"].to_numpy()) for s, g in d.groupby("split")}
    tok, model = _fit(BASES[name], part["train"], part["dev"])
    texts, y = part["test"]
    new, engine = predict(tok, model, texts), config()["sentiment_engine"]["ko"]
    old = ENGINES[engine]().probs(texts, ["ko"] * len(texts)).argmax(1)
    diff = forum.f1_difference(y, old, new)
    result = dict(base=BASES[name], replaces=engine, better=diff[1] > 0, f1_gain=diff, new=forum.score(y, new), old=forum.score(y, old))
    folder = MODELS / f"ko-forum-{name}"
    folder.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(folder)
    tok.save_pretrained(folder)
    (folder / "result.json").write_text(json.dumps(result, indent=1), encoding="utf-8")
    return result
