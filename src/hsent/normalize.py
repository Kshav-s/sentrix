"""Turn raw payloads into one post table, one news table and one coverage table.

The coverage table records which (source, ticker, time range) was really collected. It is what
lets later stages tell "nobody posted" (a true zero) apart from "we never looked" (missing).
"""
from __future__ import annotations

import html
import re
from functools import lru_cache
from urllib.parse import urlsplit

import pandas as pd

from .common import PROCESSED, config, hash_id, load_raw, tickers

KST = "Asia/Seoul"
PROMO_COPIES = 5            # the same text with a link, posted this often, is an advert
POST_COLS = ["post_id", "source", "exchange", "symbol", "match", "lang", "created_utc", "text", "likes", "dislikes",
             "reposts", "replies", "views", "author_hash", "author_followers", "holder_verified", "url", "collected_utc", "window"]
MARKET_WORDS = re.compile(r"股|升|跌|倉|仓|沽|牛熊|業績|业绩|財報|目標價|恒指|恆指|大市|揸|溝貨|蟹|入市|港元|stock|share|price|earnings", re.I)


def language(text: str, korean_board: bool = False) -> str:
    """Language tag. On a Korean board a few Korean letters settle it, even beside a pasted English article."""
    text = re.sub(r"https?://\S+", " ", text)          # a link is not English
    hangul = len(re.findall(r"[가-힣ㄱ-ㅎㅏ-ㅣ]", text))
    kana = len(re.findall(r"[\u3041-\u3096\u30a1-\u30fa]", text))      # letters only: ﾟーﾟ is a Korean emoticon
    if korean_board and hangul >= 4 and hangul >= kana:
        return "ko"
    if kana >= 2 and kana > hangul:
        return "other"                                # Japanese, not Chinese
    han = len(re.findall(r"[\u4e00-\u9fff]", text))
    latin = len(re.findall(r"[A-Za-z]", text))
    if hangul and hangul >= 0.2 * (hangul + han + latin):
        return "ko"
    if han >= 2 and han >= 0.1 * (han + latin):       # an English article may quote a Chinese name
        return "zh"
    return "en" if latin >= 3 else "other"


def clean(text) -> str:
    text = re.sub(r"<br\s*/?>", "\n", str(text or ""), flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text)).replace("\u200b", "")
    return re.sub(r"[ \t]+", " ", re.sub(r"\n{2,}", "\n", text)).strip()


@lru_cache
def _patterns():
    out = {}
    for t in tickers():
        parts = []
        for a in t["aliases"]:
            e = re.escape(a)
            if a.isdigit():
                e = rf"(?<![\d.,]){e}(?![\d,%]|\.\d)"   # 9988 but not 19988 or 9,988.5
            elif a.isascii():
                e = rf"(?<![A-Za-z0-9]){e}(?![A-Za-z0-9])"
            parts.append(e)
        out[t["symbol"]] = re.compile("|".join(parts), re.I)
    return out


def match_tickers(text: str, exchange: str) -> list[str]:
    pats = _patterns()
    return [t["symbol"] for t in tickers(exchange) if pats[t["symbol"]].search(text)]


def _lihkg_symbols(row: dict) -> list[str]:
    """Tickers a thread is about. 小米 is also a phone and a grain, so require market talk."""
    text = f"{row.get('title') or ''} {row.get('own_text') or row.get('content') or ''}"
    if "財經" in (row.get("category") or "") or MARKET_WORDS.search(text):
        return match_tickers(text, "HKEX")
    return []


def pick_lihkg_threads(threads: list[dict], per_ticker: int) -> list[str]:
    """Most-replied relevant threads per ticker; these are the ones worth paying to open."""
    picked: list[str] = []
    for t in tickers("HKEX"):
        rel = {r["thread_id"]: r for r in threads if t["symbol"] in _lihkg_symbols(r) and (r.get("reply_count") or 0) > 0}
        best = sorted(rel.values(), key=lambda r: -(r.get("reply_count") or 0))[:per_ticker]
        picked += [r["thread_id"] for r in best if r["thread_id"] not in picked]
    return picked


def _utc(value, tz=None):
    ts = pd.Timestamp(value)
    if ts.tzinfo is None:
        ts = ts.tz_localize(tz or "UTC")
    return ts.tz_convert("UTC")


def _from_korean_board(source: str):
    posts, cover = [], []
    symbol = {t["code"]: t["symbol"] for t in tickers("KRX")}
    for payload in load_raw(source, "posts"):
        start = _utc(payload["meta"]["window_start"])
        by_code: dict[str, list] = {}
        for page in payload["items"]:
            by_code.setdefault(page["code"], []).append(page)
        for code, pages in by_code.items():
            sym, stamps, fetched = symbol[code], [], [_utc(p["fetchedAt"]) for p in pages]
            for page in pages:
                for p in page["posts"]:
                    created = _utc(p.get("writtenAt") or p.get("createdAt"), KST)
                    stamps.append(created)
                    title, body = clean(p.get("title")), clean(p.get("text"))
                    posts.append(dict(
                        post_id=str(p["id"]), source=source, exchange="KRX", symbol=sym, match="board", created_utc=created,
                        text=title if body.startswith(title) and len(body) == len(title) else f"{title}\n{body}".strip(),
                        likes=p.get("likes"), dislikes=p.get("dislikes"), replies=p.get("comments"), views=p.get("views"),
                        author_hash=hash_id(p.get("author")), holder_verified=p.get("holder"),
                        url=f"https://m.stock.naver.com/domestic/stock/{code}/discussion/{p['id']}" if source == "naver"
                        else f"https://finance.daum.net/quotes/A{code}/talks/{p['id']}",
                        collected_utc=_utc(page["fetchedAt"])))
            done = any(p["reached"] for p in pages)
            if stamps:
                cover.append(dict(source=source, symbol=sym, start_utc=start if done else min(stamps),
                                  end_utc=min(fetched), complete=done))
    return posts, cover


def _from_lihkg():
    posts, cover, thread_syms = [], [], {}
    for payload in load_raw("lihkg", "threads"):
        meta, start = payload["meta"], _utc(payload["meta"]["window_start"])
        per_word: dict[str, list] = {}
        for r in payload["items"]:
            if not r.get("created_at"):
                continue
            created = _utc(r["created_at"])
            per_word.setdefault(r.get("source_query"), []).append(created)
            syms = _lihkg_symbols(r)
            thread_syms[r["thread_id"]] = syms
            text = "\n".join(x for x in (clean(r.get("title")), clean(r.get("own_text"))) if x)
            for s in syms:
                posts.append(dict(post_id=str(r["thread_id"]), source="lihkg", exchange="HKEX", symbol=s, match="alias",
                                  created_utc=created, text=text, likes=r.get("like_count"), dislikes=r.get("dislike_count"),
                                  replies=r.get("reply_count"), author_hash=hash_id(r.get("author")),
                                  url=r.get("thread_url"), collected_utc=_utc(r["scraped_at"])))
        for t in tickers("HKEX"):
            starts, full = [], True
            for w in t["search"]:
                hits = per_word.get(w, [])
                capped = len(hits) >= meta["cap_per_keyword"]
                full &= not capped
                starts.append(max(min(hits), start) if capped else start)
            cover.append(dict(source="lihkg", symbol=t["symbol"], start_utc=max(starts), end_utc=_utc(meta["started"]), complete=full))
    for payload in load_raw("lihkg", "replies"):
        for r in payload["items"]:
            # Floor 1 is the thread itself, which the search already gave us.
            if not r.get("reply_id") or r.get("floor") == 1 or not r.get("created_at"):
                continue
            text = clean(r.get("own_text"))
            for s in thread_syms.get(r["thread_id"], []) if text else []:
                posts.append(dict(post_id=str(r["reply_id"]), source="lihkg", exchange="HKEX", symbol=s, match="thread",
                                  created_utc=_utc(r["created_at"]), text=text, likes=r.get("like_count"),
                                  dislikes=r.get("dislike_count"), author_hash=hash_id(r.get("author")),
                                  url=f"https://lihkg.com/thread/{r['thread_id']}", collected_utc=_utc(r["scraped_at"])))
    return posts, cover


def _votes() -> pd.DataFrame:
    """AAStocks reader votes: one row per reading, ticker and news item.

    Votes are running totals with no dates of their own, so they are only known from `collected_utc`.
    They are kept apart from posts: they are not mentions and must never be placed at the news time.
    """
    symbol, rows = {t["code"].zfill(5): t["symbol"] for t in tickers("HKEX")}, []
    for payload in load_raw("aastocks", "votes"):
        for page in payload["items"]:
            seen = _utc(page["fetchedAt"])
            for r in page["rows"]:
                published = _utc(pd.to_datetime(r["publishedHkt"], format="%Y%m%d%H%M"), "Asia/Hong_Kong")
                if published >= seen - pd.Timedelta(days=config()["window_days"]):
                    rows.append(dict(reading=payload["meta"]["run_id"], symbol=symbol[page["code"]], item_id=r["id"], published_utc=published,
                                     collected_utc=seen, recommend=r["recommend"], bullish=r["bullish"], bearish=r["bearish"]))
    df = pd.DataFrame(rows, columns=["reading", "symbol", "item_id", "published_utc", "collected_utc", "recommend", "bullish", "bearish"])
    df["shared"] = df.duplicated(["reading", "item_id"], keep=False)   # the same item listed for several tickers
    return df


PRINTED = re.compile(r"(20\d\d)[.\-/]\s?(\d\d)[.\-/]\s?(\d\d)\.?\s+(\d\d):(\d\d)")
PRICE_BOX = re.compile(r"\(?\s*[\d,]+원\s*[▲▼△▽][^)\n]{0,40}\)?")     # live quote a Korean site inserts when the page is read


def _url_date(url: str, near: pd.Timestamp) -> pd.Timestamp | None:
    """The date written in an article's address, if there is one."""
    found = []
    for m in re.finditer(r"(?=(20\d\d)[/-]?(\d\d)[/-]?(\d\d))", url):
        try:
            found.append(pd.Timestamp(f"{m[1]}-{m[2]}-{m[3]}"))
        except ValueError:
            continue
    day = pd.Timestamp(near.date())
    found = [d for d in found if abs((d - day).days) <= 400]
    return min(found, key=lambda d: abs((d - day).days)) if found else None


def news_available_at(published: str, tz: str, text: str = "", url: str = "", collected: pd.Timestamp | None = None) -> pd.Timestamp | None:
    """When this version of an article could first be read, or None if its date cannot be trusted.

    Date-only stamps count from the end of that day. We hold the article's newest text, so an "updated" time
    printed on the page counts too. An address dated days before `published` means old news with a new date.
    """
    ts = _utc(published)
    written = _url_date(url, ts)
    if written is not None and (pd.Timestamp(ts.date()) - written).days > 2:
        return None
    out = ts
    if ts == ts.normalize():
        day = max(pd.Timestamp(ts.date()), written) if written is not None else pd.Timestamp(ts.date())
        out = (day + pd.Timedelta(days=1)).tz_localize(tz).tz_convert("UTC")
    for m in PRINTED.finditer(text[:500]):
        try:
            seen = pd.Timestamp(f"{m[1]}-{m[2]}-{m[3]} {m[4]}:{m[5]}", tz=tz).tz_convert("UTC")
        except ValueError:
            continue
        if collected is None or seen <= collected:
            out = max(out, seen)
    return out


def _news() -> pd.DataFrame:
    rows, dropped = [], {"no date": 0, "old news with a new date": 0, "site not allowed": 0, "site with false dates": 0}
    skip = {s: why for why, key in (("site not allowed", "news_excluded_sites"), ("site with false dates", "news_undated_sites")) for s in config()[key]}
    for payload in load_raw("exa", "news"):
        for r in payload["items"]:
            t = config()["by_symbol"][r["symbol"]]
            title, body = clean(r.get("title")), PRICE_BOX.sub(" ", clean(r.get("text") or "\n".join(r.get("highlights") or [])))
            if not r.get("publishedDate"):
                dropped["no date"] += 1
                continue
            host = (urlsplit(r["url"]).hostname or "").lower()
            why = next((w for s, w in skip.items() if host == s or host.endswith("." + s)), None)
            if why:
                dropped[why] += 1
                continue
            if r["symbol"] not in match_tickers(f"{title} {body}", t["exchange"]):
                continue
            collected = _utc(payload["meta"]["collected"])
            available = news_available_at(r["publishedDate"], config()["exchanges"][t["exchange"]]["tz"], body, r["url"], collected)
            if available is None:
                dropped["old news with a new date"] += 1
                continue
            rows.append(dict(symbol=r["symbol"], exchange=t["exchange"], title=title, text=f"{title}\n{body}"[:900],
                             lang=language(f"{title} {body}"), url=r["url"], published=r["publishedDate"],
                             available_utc=available, collected_utc=collected))
    print("  news: dropped " + ", ".join(f"{n} ({why})" for why, n in dropped.items()))
    cols = ["symbol", "exchange", "title", "text", "lang", "url", "published", "available_utc", "collected_utc"]
    df = pd.DataFrame(rows, columns=cols)
    return df.drop_duplicates(["symbol", "url"]).drop_duplicates(["symbol", "title"]).reset_index(drop=True)


def run() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    posts, cover = [], []
    for part in (_from_korean_board("naver"), _from_korean_board("daum"), _from_lihkg()):
        posts += part[0]
        cover += part[1]
    df = pd.DataFrame(posts, columns=POST_COLS)
    cov = pd.DataFrame(cover, columns=["source", "symbol", "start_utc", "end_utc", "complete"])
    if len(df):
        df["lang"] = [language(t, e == "KRX") for t, e in zip(df["text"], df["exchange"])]
        before = len(df)
        # The latest scrape of a post wins; the same author repeating the same text counts once.
        df = df.sort_values("collected_utc").drop_duplicates(["source", "post_id", "symbol"], keep="last")
        df = df.sort_values("created_utc")
        df = df[~df.duplicated(["symbol", "source", "author_hash", "text"])]
        words = df["text"].str.replace(r"https?://\S+|[\W\d_]+", "", regex=True)
        linked = df["text"].str.contains("http")
        advert = linked & (words != "") & (words.groupby(words).transform("size") >= PROMO_COPIES)
        noise = words == ""
        print(f"  posts: dropped {int(noise.sum())} without any words and {int(advert.sum())} copies of adverts")
        df = df[~noise & ~advert]
        newest = df.groupby("source")["collected_utc"].transform("max")
        recent = df["created_utc"] >= newest - pd.Timedelta(days=config()["window_days"])
        df["window"] = recent.map({True: "latest", False: "historical"})
        print(f"  posts: {before} raw -> {len(df)} after removing duplicates and empty posts")
    news = _news()
    PROCESSED.mkdir(parents=True, exist_ok=True)
    df = df.reset_index(drop=True)
    for c in ("likes", "dislikes", "reposts", "replies", "views", "author_followers"):
        df[c] = pd.to_numeric(df[c], errors="coerce").astype("float64")
    df["holder_verified"] = df["holder_verified"].astype("boolean")
    df.to_parquet(PROCESSED / "posts.parquet")
    cov.to_parquet(PROCESSED / "coverage.parquet")
    news.to_parquet(PROCESSED / "news.parquet")
    _votes().to_parquet(PROCESSED / "votes.parquet")
    return df, news, cov
