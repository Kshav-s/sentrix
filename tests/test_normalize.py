"""Raw payloads below copy each actor's documented field names. The contents are made up."""
import shutil

import pandas as pd
import pytest

from hsent import normalize as N
from hsent.common import RAW, hash_id, save_raw

U = lambda s: pd.Timestamp(s, tz="UTC")  # noqa: E731
START, END = "2026-12-06T00:00:00+00:00", "2026-12-16T00:00:00+00:00"


@pytest.fixture(autouse=True)
def clean():
    shutil.rmtree(RAW, ignore_errors=True)
    yield
    shutil.rmtree(RAW, ignore_errors=True)


def test_language():
    assert [N.language(x) for x in ("삼전 HBM 가즈아", "騰訊升到痹", "Tencent beats", "!!! 123")] == ["ko", "zh", "en", "other"]
    assert N.language("삼전 승 https://www.youtube.com/live/OnHb2BVF-uE?si=jXfjOqi5zg92MUJY") == "ko"
    assert N.language("1月には25万になりそうだ") == "other"
    assert N.language("Meituan accelerates offline expansion, according to four sources including 晚点新闻") == "en"
    assert N.language("HSBC:用家問題,唔賠") == "zh"


def test_korean_posts_are_not_mistaken_for_english_or_japanese():
    """Real mistakes found in the audit of 2026-12-16."""
    pasted = "내가 아침에 이거 보내줬자녀 " + "US lawmakers agree on bill to ban Chinese cars for at least 15 years. " * 8
    assert N.language(pasted) == "en" and N.language(pasted, korean_board=True) == "ko"
    assert N.language("종가 음전은 개뿔 ㅋㅋ 이미 음전하겠다야..( ﾟーﾟ)", korean_board=True) == "ko"
    assert N.language("Foreigners, stop selling!", korean_board=True) == "en"
    assert N.language("上がる理由 ただ どうせ上がる", korean_board=True) == "other"


def test_ticker_matching_avoids_lookalike_numbers():
    assert N.match_tickers("0700同9988點睇", "HKEX") == ["0700.HK", "9988.HK"]
    assert N.match_tickers("電話 19988, 成交 9988.5, 升 3690%", "HKEX") == []
    assert N.match_tickers("HSBCnet login", "HKEX") == []
    assert N.match_tickers("삼전이랑 하닉", "KRX") == ["005930.KS", "000660.KS"]


def test_news_without_a_time_is_held_until_the_day_ends():
    assert N.news_available_at("2026-12-15T00:00:00.000Z", "Asia/Seoul") == U("2026-12-15 15:00")
    assert N.news_available_at("2026-12-15T03:20:00.000Z", "Asia/Seoul") == U("2026-12-15 03:20")


def test_news_is_not_used_before_the_version_we_hold_existed():
    tz, seen = "Asia/Seoul", U("2026-12-16 12:00")
    at = lambda p, text="", url="": N.news_available_at(p, tz, text, url, seen)  # noqa: E731
    assert at("2026-12-09T08:37:38Z", "Input : 2026-12-09 17:37:38 Updated : 2026-12-10 09:39:07") == U("2026-12-10 00:39")
    assert at("2026-12-09T08:37:38Z", "2027.01.05 09:00 event") == U("2026-12-09 08:37:38")             # a date still to come is not an update
    assert at("2026-12-11T00:00:00Z", url="https://x.net/stories/2026-10-27-a") is None                  # October news dated December
    assert at("2026-12-11T00:00:00Z", url="https://x.net/2026/12/12/a") == U("2026-12-12 15:00")


def test_news_drops_excluded_sites_and_live_price_boxes():
    items = [dict(symbol="0700.HK", title=f"Tencent {k}", url=u, text="Tencent rises", publishedDate="2026-12-15T02:00:00Z")
             for k, u in enumerate(("https://www.etnet.com.hk/a", "http://secure.aastocks.com/b", "https://www.gmteight.com/flash/detail/1", "https://notetnet.com.hk/c"))]
    items.append(dict(symbol="035420.KS", title="네이버 워크숍", url="https://mt.co.kr/d", text="네이버(NAVER(147,700원 ▼8,200 -5.26%)) 의장",
                      publishedDate="2026-12-09T09:00:00Z"))
    save_raw("exa", "news", items, {"collected": END})
    news = N._news()
    assert set(news["url"]) == {"https://notetnet.com.hk/c", "https://mt.co.kr/d"}
    assert not news["text"].str.contains("147,700").any()


def naver(posts, reached=True):
    return [dict(code="005930", reached=reached, fetchedAt=END, posts=[
        dict(id=i, writtenAt=t, title=x, text="", likes=1, dislikes=0, views=9, holder=True, author="someone") for i, t, x in posts])]


def test_korean_times_become_utc_and_names_are_not_stored():
    save_raw("naver", "posts", naver([("1", "2026-12-15T09:30:00", "삼전 상승")]), {"window_start": START})
    posts, _, cov = N.run()
    p = posts.iloc[0]
    assert p["created_utc"] == U("2026-12-15 00:30") and p["lang"] == "ko" and p["symbol"] == "005930.KS"
    assert p["author_hash"] == hash_id("someone") and "someone" not in posts.to_csv()
    assert pd.isna(p["reposts"]) and pd.isna(p["author_followers"])     # never invented
    assert cov.iloc[0]["complete"] and cov.iloc[0]["start_utc"] == U("2026-12-06")


def test_capped_source_only_claims_the_period_it_reached():
    save_raw("naver", "posts", naver([("2", "2026-12-15T09:00:00", "a상승"), ("1", "2026-12-14T09:00:00", "b하락")], reached=False),
             {"window_start": START})
    cov = N.run()[2].iloc[0]
    assert not cov["complete"] and cov["start_utc"] == U("2026-12-14 00:00")


def test_repeated_spam_counts_once():
    save_raw("naver", "posts", naver([("1", "2026-12-15T09:00:00", "광고"), ("2", "2026-12-15T09:05:00", "광고")]), {"window_start": START})
    assert len(N.run()[0]) == 1


def test_adverts_and_wordless_posts_are_dropped():
    page = naver([(str(i), f"2026-12-15T09:0{i}:00", "산타 이벤트 1만원 받아요 https://link.example/" + str(i)) for i in range(6)]
                 + [("8", "2026-12-15T10:00:00", "......"), ("9", "2026-12-15T10:01:00", "삼전 상승")])
    for i, p in enumerate(page[0]["posts"]):
        p["author"] = f"a{i}"
    save_raw("naver", "posts", page, {"window_start": START})
    assert N.run()[0]["post_id"].tolist() == ["9"]


def test_lihkg_replies_inherit_the_thread_ticker_and_phone_talk_is_dropped():
    def thread(i, title, cat="財經台"):
        return dict(thread_id=i, title=title, own_text="", category=cat, reply_count=5, created_at="2026-12-14T02:00:00Z",
                    source_query="小米", scraped_at=END, author="x", thread_url="u")
    threads = [thread("1", "小米業績點睇"), thread("2", "小米手機好唔好用", "手機台")]
    meta = {"window_start": START, "started": END, "cap_per_keyword": 40}
    save_raw("lihkg", "threads", threads, meta)
    save_raw("lihkg", "replies", [
        dict(reply_id="r1", thread_id="1", floor=2, own_text="會升", created_at="2026-12-14T03:00:00Z", scraped_at=END, author="y"),
        dict(reply_id="r2", thread_id="2", floor=2, own_text="電池差", created_at="2026-12-14T03:00:00Z", scraped_at=END, author="z")], meta)
    posts = N.run()[0]
    assert set(posts["post_id"]) == {"1", "r1"} and set(posts["symbol"]) == {"1810.HK"}
    assert N.pick_lihkg_threads(threads, 5) == ["1"]


def test_older_posts_are_marked_historical():
    save_raw("naver", "posts", naver([("1", "2026-12-15T09:00:00", "새글"), ("2", "2026-11-20T09:00:00", "옛글")]), {"window_start": START})
    assert N.run()[0].set_index("post_id")["window"].to_dict() == {"1": "latest", "2": "historical"}


def test_reader_votes_are_dated_when_read_and_never_become_posts():
    row = dict(publishedHkt="202612151000", feed="AAFN", recommend=1, bullish=3, bearish=1)
    save_raw("aastocks", "votes", [dict(code=c, fetchedAt=END, rows=[dict(id="NOW.1", **row)]) for c in ("00700", "09988")], dict(run_id="a"))
    posts, _, cover = N.run()
    votes = N._votes()
    assert posts.empty and cover.empty
    assert set(votes["symbol"]) == {"0700.HK", "9988.HK"} and votes["shared"].all()
    assert (votes["collected_utc"] == U(END)).all() and (votes["published_utc"] == U("2026-12-15 02:00")).all()
