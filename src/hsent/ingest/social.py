"""Collect posts from the social sources through Apify. Output is raw JSON on disk."""
from __future__ import annotations

from datetime import timedelta
from zoneinfo import ZoneInfo

from ..common import config, save_raw, tickers, utcnow
from .apify import Apify

BOARDS = "korean-stock-boards"      # our own actor, in actors/korean-boards
VOTES = "aastocks-reader-votes"     # our own actor, in actors/aastocks-votes
LIHKG = "claude_code_reviewer/lihkg-scraper-en"


def _window_start():
    return utcnow() - timedelta(days=config()["window_days"])


def _korean_board(api: Apify, source: str, trial: bool):
    """Our own actor reads the JSON both boards serve, newest first, back to the window start."""
    sep = "T" if source == "naver" else " "
    cutoff = _window_start().astimezone(ZoneInfo("Asia/Seoul")).strftime(f"%Y-%m-%d{sep}%H:%M:%S")
    payload = {"source": source, "codes": [t["code"] for t in tickers("KRX")], "cutoffLocal": cutoff,
               "maxPagesPerCode": 1 if trial else config()["budget"]["korean_pages_per_ticker"],
               "pageSize": 20 if trial else 100}
    items, meta = api.run(api.own(BOARDS), payload, max_usd=0.05 if trial else 0.60, memory=256, timeout=300 if trial else 7200)
    refused = [i for i in items if i.get("#error")]
    for r in refused:
        print(f"  REFUSED by {source} at {r['code']}: HTTP {r['status']} {r['message'][:120]!r}. Collection stopped.")
    return [i for i in items if not i.get("#error")], {**meta, "window_start": _window_start().isoformat(), "refused": refused}


def _lihkg(api: Apify, trial: bool):
    b = config()["budget"]
    words = [w for t in tickers("HKEX") for w in t["search"]]
    words = words[:1] if trial else words
    cap = 5 if trial else b["lihkg_search_per_keyword"]
    threads, meta = api.run(LIHKG, {"mode": "search", "keywords": words, "order": "desc_create_time",
                                    "dateFrom": f"{config()['window_days']}d", "maxItems": cap},
                            max_usd=0.02 if trial else round(0.01 + 0.002 * cap * len(words), 2))
    meta = {**meta, "cap_per_keyword": cap, "window_start": _window_start().isoformat()}
    if not trial:
        save_raw("lihkg", "threads", threads, meta)  # paid for already: keep it even if the next run fails
    from ..normalize import pick_lihkg_threads
    ids = pick_lihkg_threads(threads, 1 if trial else b["lihkg_max_threads"])
    if not ids:
        return threads, [], meta, None
    n = 3 if trial else b["lihkg_max_replies"]
    replies, rmeta = api.run(LIHKG, {"mode": "thread", "threadIds": ids, "maxItems": len(ids), "maxReplies": n},
                             max_usd=0.03 if trial else 1.50)
    return threads, replies, meta, {**rmeta, "cap_replies": n}


def _aastocks(api: Apify):
    """Vote totals as they stand now. The site shows no vote history, so each run is one reading."""
    items, meta = api.run(api.own(VOTES), {"codes": [t["code"].zfill(5) for t in tickers("HKEX")]}, max_usd=0.05, memory=256, timeout=300)
    refused = [i for i in items if i.get("#error")]
    for r in refused:
        print(f"  STOPPED by aastocks at {r['code']}: HTTP {r['status']} {r['message'][:120]!r}")
    return [i for i in items if not i.get("#error")], {**meta, "refused": refused}


def collect(sources: list[str], trial: bool = False) -> dict[str, int]:
    """Run each source on its own: one failing source must not lose the others."""
    api, out, tag = Apify(), {}, "trial" if trial else "posts"
    for s in sources:
        print(f"[{s}]")
        if s in ("naver", "daum") and not config()["korean_boards_approved"]:
            print("  skipped: korean_boards_approved is false in config/universe.yaml")
            continue
        if s == "daum" and not config()["daum_authorised_method"]:
            print("  skipped: no authorised method for Daum is recorded in config/universe.yaml")
            continue
        if s == "aastocks" and not config()["aastocks_written_permission"]:
            print("  skipped: no written permission from AAStocks is recorded in config/universe.yaml")
            continue
        try:
            if s in ("naver", "daum"):
                items, meta = _korean_board(api, s, trial)
                save_raw(s, tag, items, meta)
                out[s] = sum(len(i["posts"]) for i in items)
            elif s == "lihkg":
                threads, replies, meta, rmeta = _lihkg(api, trial)
                if trial:
                    save_raw(s, "trial", threads + replies, meta)
                elif rmeta:
                    save_raw(s, "replies", replies, rmeta)
                out[s] = len(threads) + len(replies)
            elif s == "aastocks":
                items, meta = _aastocks(api)
                save_raw(s, "trial" if trial else "votes", items, meta)
                out[s] = sum(len(i["rows"]) for i in items)
        except RuntimeError as e:
            print(f"  FAILED: {e}")
            out[s] = 0
    print(f"Apify spend this month: ${api.month_spend():.2f}")
    return out
