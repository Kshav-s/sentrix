"""Candidate sentiment engines. Each returns one row of (bearish, neutral, bullish) per text.

Adding an engine means adding a class with `name` and `probs(texts, langs)` and listing it in ENGINES.
"""
from __future__ import annotations

import re

import numpy as np

# Small, readable word lists. This is the floor any model has to beat, not a serious contender.
WORDS = {
    "zh": ("升 爆升 炒上 買入 加倉 撈底 好消息 利好 突破 新高 睇好 看好 揸 起飛 反彈 強勢 超預期 回購 上車 賺",
           "跌 插 暴跌 沽 減倉 斬倉 利淡 利空 破底 新低 睇淡 看淡 蟹貨 仆街 崩 插水 輸 走佬 盈警 弱勢 老千"),
    "ko": ("상승 급등 떡상 매수 호재 돌파 신고가 가즈아 반등 줍줍 저평가 흑자 수익 불기둥 간다 오른다 대박",
           "하락 급락 떡락 매도 악재 손절 신저가 폭락 물렸 고평가 적자 손실 파란불 망했 내린다 개잡주 설거지 탈출"),
    "en": ("surge rally gain gains beat beats upgrade bullish buy record growth jump rises soar strong outperform",
           "plunge fall falls drop miss misses downgrade bearish sell loss losses slump weak probe lawsuit cut decline"),
}


class Lexicon:
    name = "lexicon"

    def __init__(self):
        self.words = {k: tuple(v.split() for v in pair) for k, pair in WORDS.items()}

    def probs(self, texts, langs):
        out = []
        for text, lang in zip(texts, langs):
            up, down = self.words.get(lang, self.words["en"])
            if lang == "en":
                tokens = re.findall(r"[a-z]+", text.lower())
                u, d = sum(t in up for t in tokens), sum(t in down for t in tokens)
            else:
                u, d = sum(text.count(w) for w in up), sum(text.count(w) for w in down)
            total = u + d + 1
            out.append((d / total, 1 / total, u / total))
        return np.array(out, dtype=float).reshape(-1, 3)


class _HF:
    """Shared loading and batching for Hugging Face sequence classifiers."""

    def _load(self, model_id):
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer
        self.torch = torch
        device = "cuda" if torch.cuda.is_available() else "cpu"
        tok = AutoTokenizer.from_pretrained(model_id)
        model = AutoModelForSequenceClassification.from_pretrained(model_id).to(device).eval()
        return tok, model, device

    def _forward(self, loaded, batch_args, n, batch=64):
        tok, model, device = loaded
        out = []
        for i in range(0, n, batch):
            args = [a[i:i + batch] for a in batch_args]
            enc = tok(*args, return_tensors="pt", truncation=True, max_length=256, padding=True).to(device)
            with self.torch.no_grad():
                out.append(model(**enc).logits.float().softmax(-1).cpu().numpy())
        return np.concatenate(out)

    @staticmethod
    def _order(model):
        """Column order for (negative, neutral, positive), read from the model's own labels."""
        by = {v.lower(): int(k) for k, v in model.config.id2label.items()}
        return [by["negative"], by["neutral"], by["positive"]]


class XlmR(_HF):
    """One multilingual social-media model for every language."""
    name = "xlmr"
    model_id = "cardiffnlp/twitter-xlm-roberta-base-sentiment"

    def __init__(self):
        self.loaded = self._load(self.model_id)

    def probs(self, texts, langs):
        return self._forward(self.loaded, [list(texts)], len(texts))[:, self._order(self.loaded[1])]


class FinBert(_HF):
    """A separate finance model per language. All three were trained on news-style text, not forum slang."""
    name = "finbert"
    ids = {"zh": "yiyanghkust/finbert-tone-chinese", "ko": "snunlp/KR-FinBert-SC", "en": "ProsusAI/finbert"}

    def __init__(self):
        self.models = {}

    def probs(self, texts, langs):
        out = np.tile([0.0, 1.0, 0.0], (len(texts), 1))
        for lang, model_id in self.ids.items():
            idx = [i for i, l in enumerate(langs) if l == lang or (lang == "en" and l not in self.ids)]
            if not idx:
                continue
            if lang not in self.models:
                self.models[lang] = self._load(model_id)
            loaded = self.models[lang]
            out[idx] = self._forward(loaded, [[texts[i] for i in idx]], len(idx))[:, self._order(loaded[1])]
        return out


class Nli(_HF):
    """Asks an entailment model directly whether the author expects the price to rise or fall."""
    name = "nli"
    model_id = "MoritzLaurer/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7"
    hypotheses = ("The author expects the stock price to fall.", "The author expects the stock price to rise.")

    def __init__(self):
        self.loaded = self._load(self.model_id)

    def probs(self, texts, langs):
        col = {v.lower(): int(k) for k, v in self.loaded[1].config.id2label.items()}["entailment"]
        down, up = (self._forward(self.loaded, [list(texts), [h] * len(texts)], len(texts))[:, col] for h in self.hypotheses)
        neutral = np.clip(1 - np.maximum(down, up), 0.05, None)
        p = np.column_stack([down, neutral, up])
        return p / p.sum(1, keepdims=True)


class Bge(_HF):
    """A newer multilingual model asked three questions in Korean. For forum posts."""
    name = "bge"
    model_id = "MoritzLaurer/bge-m3-zeroshot-v2.0"
    hypotheses = ("주가에 대해 부정적이다.", "주가와 관련이 없다.", "주가에 대해 긍정적이다.")

    def __init__(self):
        self.loaded = self._load(self.model_id)
        if self.loaded[2] == "cuda":
            self.loaded[1].half()

    def probs(self, texts, langs):
        col = {v.lower(): int(k) for k, v in self.loaded[1].config.id2label.items()}["entailment"]
        p = np.column_stack([self._forward(self.loaded, [list(texts), [h] * len(texts)], len(texts), batch=32)[:, col] for h in self.hypotheses])
        p = np.clip(p, 1e-9, None)
        return p / p.sum(1, keepdims=True)


class Forum:
    """For Korean forum posts: the average of XLM-R and BGE-M3. The benchmark; NLI stays in use.

    Chosen on 100 development posts out of 14 candidates, then checked once on 299 test posts (2026-12-16).
    Not for news, where XLM-R is weak.
    """
    name = "forum"

    def __init__(self):
        self.parts = XlmR(), Bge()

    def probs(self, texts, langs):
        return by_length(lambda t, l: sum(m.probs(t, l) for m in self.parts) / 2, texts, langs)


def by_length(probs, texts, langs):
    """Run similar lengths together, which needs far less padding, and return the rows in their original order."""
    order = np.argsort([len(t) for t in texts], kind="stable")
    p = probs([texts[i] for i in order], [langs[i] for i in order])
    out = np.empty_like(p)
    out[order] = p
    return out


class FineTuned(_HF):
    """The newest model made by `hsent finetune`. Korean only."""
    name = "finetuned"

    def __init__(self):
        from ..common import ROOT
        made = sorted((ROOT / "models").glob("ko-forum-*/result.json"), key=lambda p: p.stat().st_mtime)
        if not made:
            raise SystemExit("No fine-tuned model yet. Run `python -m hsent finetune` first.")
        self.loaded = self._load(str(made[-1].parent))

    def probs(self, texts, langs):
        by = {v: int(k) for k, v in self.loaded[1].config.id2label.items()}
        return self._forward(self.loaded, [list(texts)], len(texts))[:, [by["bearish"], by["neutral"], by["bullish"]]]


ENGINES = {c.name: c for c in (Lexicon, XlmR, FinBert, Nli, Bge, Forum, FineTuned)}
GENERAL = ("lexicon", "xlmr", "finbert", "nli")      # the ones that handle every language and kind of text
