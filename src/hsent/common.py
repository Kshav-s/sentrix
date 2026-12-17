"""Paths, configuration and small helpers shared by every stage."""
from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import yaml
from dotenv import load_dotenv

# Without this, transformers downloads add-on code from Hugging Face during training, and stops when the site limits requests.
os.environ.setdefault("USE_HUB_KERNELS", "NO")

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("HSENT_DATA") or ROOT / "data")     # the tests point this at a temporary folder
RAW, CACHE, PROCESSED, EVAL = (DATA / x for x in ("raw", "cache", "processed", "eval"))
REPORTS = DATA / "reports" if os.environ.get("HSENT_DATA") else ROOT / "reports"


@lru_cache
def config() -> dict:
    cfg = yaml.safe_load((ROOT / "config" / "universe.yaml").read_text(encoding="utf-8"))
    cfg["by_symbol"] = {t["symbol"]: t for t in cfg["tickers"]}
    return cfg


def tickers(exchange: str | None = None) -> list[dict]:
    return [t for t in config()["tickers"] if exchange in (None, t["exchange"])]


def require_key(name: str) -> str:
    load_dotenv(ROOT / ".env")
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"{name} is not set. Copy .env.example to .env and fill it in.")
    return value


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def save_raw(source: str, tag: str, items: list, meta: dict) -> Path:
    """Keep every paid response on disk so later stages never need to buy it again."""
    folder = RAW / source
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{utcnow():%Y%m%dT%H%M%SZ}_{tag}.json"
    path.write_text(json.dumps({"meta": meta, "items": items}, ensure_ascii=False), encoding="utf-8")
    return path


def load_raw(source: str, tag: str) -> list[dict]:
    """All saved payloads for a source, oldest first."""
    files = sorted((RAW / source).glob(f"*_{tag}.json"))
    return [json.loads(f.read_text(encoding="utf-8")) for f in files]


def hash_id(value) -> str | None:
    """One-way author id, so repeat authors can be counted without storing who they are."""
    if value in (None, ""):
        return None
    return hashlib.sha256(f"hsent:{value}".encode()).hexdigest()[:16]
