"""Made-up posts go through every stage, inside the temporary data folder set by conftest."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from conftest import NOW

from hsent import dashboard, normalize, predict, report
from hsent.common import PROCESSED, RAW, REPORTS, ROOT, config, save_raw, tickers
from hsent.sentiment import score


@pytest.fixture
def lexicon():
    old = config()["sentiment_engine"]
    config()["sentiment_engine"] = {"zh": "lexicon", "ko": "lexicon", "en": "lexicon"}
    yield
    config()["sentiment_engine"] = old


def test_full_run(market, lexicon, monkeypatch):
    shutil.rmtree(RAW, ignore_errors=True)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    market[0].to_parquet(PROCESSED / "bars.parquet")
    market[1].to_parquet(PROCESSED / "daily.parquet")
    rng, start = np.random.default_rng(0), NOW - pd.Timedelta(days=10)
    pages = [dict(code=t["code"], reached=True, fetchedAt=NOW.isoformat(), posts=[
        dict(id=f"{t['code']}{k}", writtenAt=(start + k * pd.Timedelta(hours=1)).tz_convert("Asia/Seoul").strftime("%Y-%m-%dT%H:%M:%S"),
             title=f"{rng.choice(['상승 매수', '하락 손절'])} {k}", text="</script><b>x</b>", author=str(k)) for k in range(240)]) for t in tickers("KRX")]
    save_raw("naver", "posts", pages, {"window_start": start.isoformat()})
    save_raw("exa", "news", [dict(symbol="005930.KS", title="Samsung Electronics shares surge", url="u", text="", publishedDate="2026-12-15T00:00:00.000Z")],
             {"collected": NOW.isoformat()})
    normalize.run()
    score.run()
    monkeypatch.setattr(predict, "utcnow", lambda: NOW.to_pydatetime())
    out = predict.train()
    assert out["status"]["hour"]["KRX"]["enough"] and not out["status"]["day"]["KRX"]["enough"]
    assert not out["status"]["hour"]["HKEX"]["enough"]
    folder = predict.record("first")
    assert (folder / "scores.csv").exists() and (folder / "posts_scored.parquet").exists()
    with pytest.raises(SystemExit, match="never overwritten"):
        predict.record("first")
    assert (out["live"]["low"] < out["live"]["predicted"]).all() and (out["live"]["predicted"] < out["live"]["high"]).all()

    html = report.build().read_text(encoding="utf-8")
    body = re.sub(r"<script>.*?</script>", "", html, flags=re.S)
    for t in tickers():
        assert t["name"] in body
    assert "240" in body and "Not collected" in body            # Korea has posts, Hong Kong does not
    assert not re.search(r"<(script|link|img)[^>]+(src|href)=", body)  # nothing loaded from elsewhere

    html = dashboard.build().read_text(encoding="utf-8")
    dash_body = re.sub(r"<script>.*?</script>", "", html, flags=re.S)
    assert "상승 매수" not in html                                  # post texts are never republished
    assert not re.search(r"<(script|link|img)[^>]+(src|href)=", dash_body)
    assert not re.search(r"""url\((?!["']?data:)""", dash_body, flags=re.I)
    data = json.loads(html.split("<script>const D=")[1].split(";</script>")[0])
    assert len(data["assets"]) == 10 and sum(r[3] for r in data["mood"] if r[0] == "posts") > 1000
    assert data["news"][0]["at"].startswith("2026-12-15") and not data["news"][0]["timed"]   # shown on its own day, held back by the model
    assert "NaN" not in html.split("<script>const D=")[1].split(";</script>")[0]
    assert "open" in data["prices"][tickers()[0]["symbol"]]
    assert isinstance(data.get("logos"), dict)
    data_json = REPORTS / "dashboard_data.json"
    assert data_json.exists() and len(json.loads(data_json.read_text(encoding="utf-8"))["assets"]) == 10

    site_index = dashboard.build_site()
    site_dir = site_index.parent
    assert site_index.exists() and (site_dir / "data.json").exists()
    assert (site_dir / "assets" / "theme.css").exists() and (site_dir / "assets" / "app.js").exists() and (site_dir / "assets" / "plotly.min.js").exists()
    assert "상승 매수" not in (site_dir / "data.json").read_text(encoding="utf-8")
    assert len(json.loads((site_dir / "data.json").read_text(encoding="utf-8"))["assets"]) == 10

    # The log keeps the first forecast per target and fills in the result once it is known.
    predict.train()
    log = pd.read_csv(predict.LOG)
    assert len(log) == 20 and log["actual"].isna().all()
    first = out["live"].iloc[0]
    bars = market[0]
    extra = bars[bars["symbol"] == first["symbol"]].tail(1).assign(close_utc=first["target_utc"], close=123.0)
    pd.concat([bars, extra]).to_parquet(PROCESSED / "bars.parquet")
    done = predict.verify()
    assert len(done) == 1 and done["actual"].iloc[0] == 123.0


def test_scoring_stops_until_an_engine_is_chosen(monkeypatch):
    monkeypatch.setitem(config(), "sentiment_engine", {"zh": None, "ko": None, "en": None})
    pd.DataFrame(dict(text=["x"], lang=["ko"])).to_parquet(PROCESSED / "posts.parquet")
    with pytest.raises(SystemExit, match="No sentiment engine chosen"):
        score.run()


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
@pytest.mark.parametrize("source", ["naver", "daum"])
def test_board_actor_stops_at_the_window_edge_and_at_a_refusal(source):
    """Run the actor's own code in Node against made-up pages."""
    key, sep = ("writtenAt", "T") if source == "naver" else ("createdAt", " ")
    posts = [{"id": i, key: f"2026-12-{d}{sep}09:00:00", "title": "t", "writer": None} for i, d in ((2, "15"), (1, "10"))]
    body = {"isSuccess": True, "result": {"posts": posts, "lastOffset": "-1"}} if source == "naver" else {"data": {"posts": posts}}
    run = """
    import { collect } from 'MODULE';
    const out = [];
    for (const [cutoffLocal, answer] of CASES) {
        const items = []; const urls = [];
        await collect({ source: 'SOURCE', codes: ['005930', '000660'], cutoffLocal, maxPagesPerCode: 3, delayMs: 0 },
            async (x) => items.push(x), { log() {}, fetchJson: async (u) => { urls.push(u); return answer; } });
        out.push([items.length, new Set(urls).size, items[items.length - 1]['#error'] || false]);
    }
    console.log(JSON.stringify(out));"""
    ok, refused = {"ok": True, "body": body}, {"ok": False, "status": 403, "text": "no"}
    cases = [[f"2026-12-12{sep}00:00:00", ok], [f"2026-12-01{sep}00:00:00", ok], [f"2026-12-01{sep}00:00:00", refused]]
    run = run.replace("MODULE", (ROOT / "actors/korean-boards/src/boards.js").as_uri()).replace("SOURCE", source).replace("CASES", json.dumps(cases))
    path = Path(PROCESSED).parent / f"{source}.mjs"
    path.write_text(run, encoding="utf-8")
    out = subprocess.run(["node", str(path)], capture_output=True, text=True, check=True).stdout
    # Reaches the window: one page each. Never reaches it: the page limit. Refused: nothing more is asked.
    # Naver's made-up pages share one offset, so its three pages are two distinct addresses.
    assert json.loads(out) == [[2, 2, False], [6, 4 if source == "naver" else 6, False], [1, 1, True]]


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_aastocks_vote_reader():
    box = "<div class='{}'><div class='text'>x</div><div class='value'>{}</div></div>"
    row = '<div class="div_VoteTotal" data-nid="NOW.1" data-nt="202612161825" data-ns="AAFN">' + "".join(
        box.format(c, n) for c, n in (("divRecommend", 1), ("divBullish", 14), ("divBearish last", "")))
    run = f"import {{ parseVotes }} from '{(ROOT / 'actors/aastocks-votes/src/votes.js').as_uri()}'; console.log(JSON.stringify(parseVotes({json.dumps(row)})));"
    path = Path(PROCESSED).parent / "votes.mjs"
    path.write_text(run, encoding="utf-8")
    out = json.loads(subprocess.run(["node", str(path)], capture_output=True, text=True, check=True).stdout)
    assert out == [dict(id="NOW.1", publishedHkt="202612161825", feed="AAFN", recommend=1, bullish=14, bearish=0)]


def test_sources_stay_off_without_approval(monkeypatch, capsys):
    from hsent.ingest import social
    monkeypatch.setitem(config(), "korean_boards_approved", False)
    monkeypatch.setitem(config(), "aastocks_written_permission", None)
    monkeypatch.setattr(social, "Apify", lambda: type("A", (), {"month_spend": lambda s: 0.0})())
    assert social.collect(["naver", "daum", "aastocks"]) == {}
    assert capsys.readouterr().out.count("skipped") == 3
    # Approval for the Korean boards does not cover Daum, which also needs an authorised method.
    monkeypatch.setitem(config(), "korean_boards_approved", True)
    monkeypatch.setitem(config(), "daum_authorised_method", None)
    assert social.collect(["daum"]) == {}


def test_budget_guard_blocks_before_starting(monkeypatch):
    from hsent.ingest import apify
    monkeypatch.setattr(apify, "require_key", lambda n: "x")
    client = apify.Apify()
    monkeypatch.setattr(client, "month_spend", lambda: 3.9)
    monkeypatch.setattr(client, "_call", lambda *a, **k: pytest.fail("a run was started"))
    with pytest.raises(SystemExit, match="Budget guard"):
        client.run("some/actor", {}, max_usd=0.5)
