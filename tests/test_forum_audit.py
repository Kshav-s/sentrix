"""Labelling, fine-tuning gates and the audit, on made-up data."""
import json
import shutil
import subprocess

import numpy as np
import pandas as pd
import pytest
from conftest import NOW

from hsent import audit, predict
from hsent.common import EVAL, REPORTS
from hsent.sentiment import finetune, forum


@pytest.fixture
def sheet():
    EVAL.mkdir(parents=True, exist_ok=True)
    rows = [dict(id=f"x{i}", symbol="005930.KS", text=f"글 </script> {i}", url="https://m.stock.naver.com/x", author_hash=f"a{i}", split=s,
                 draft=dr, unsure="", label="", checked_by="") for i, (s, dr) in enumerate((("train", ""), ("dev", "bearish"), ("test", "bullish")))]
    pd.DataFrame(rows).to_csv(forum.FILE, index=False, encoding="utf-8-sig")
    yield
    forum.FILE.unlink()


def answers(tmp_path, rows):
    path = tmp_path / "a.csv"
    pd.DataFrame(rows, columns=["id", "label", "checked_by"]).to_csv(path, index=False)
    return str(path)


def test_answers_are_merged_and_compared_with_the_drafts(sheet, tmp_path):
    r = forum.import_answers(answers(tmp_path, [("x1", "bearish", "Kim"), ("x2", "neutral", "Kim")]))
    assert (r["checked"], r["compared"], r["agreement"]) == (2, 2, 0.5)
    d = forum.load().set_index("id")
    assert d.loc["x2", ["draft", "label", "checked_by"]].tolist() == ["bullish", "neutral", "Kim"]
    assert forum.truth(forum.load()).tolist() == ["", "bearish", "neutral"]


@pytest.mark.parametrize("row", [("x1", "bad", "Kim"), ("zz", "neutral", "Kim"), ("x1", "neutral", " ")])
def test_bad_answers_change_nothing(sheet, tmp_path, row):
    before = forum.FILE.read_bytes()
    with pytest.raises(SystemExit, match="Nothing was imported"):
        forum.import_answers(answers(tmp_path, [("x2", "neutral", "Kim"), row]))
    assert forum.FILE.read_bytes() == before


def test_fine_tuning_refuses_unchecked_labels(sheet):
    with pytest.raises(SystemExit, match="Not enough posts checked by a person"):
        finetune.run()
    with pytest.raises(SystemExit, match="AI drafts are not used for training"):
        finetune.pilot()


def test_comparison_needs_no_person_and_flags_contradictions(sheet, monkeypatch):
    from hsent.common import PROCESSED
    from hsent.sentiment import compare

    class Fake:
        def __init__(self, up):
            self.up = up

        def probs(self, texts, langs):
            calls.append(len(texts))
            return np.array([[.1, .1, .8] if self.up or "same" in t else [.8, .1, .1] for t in texts])

    calls = []
    monkeypatch.setattr(compare, "ENGINES", {n: (lambda up=(n == "nli"): Fake(up)) for n in compare.MODELS})
    PROCESSED.mkdir(parents=True, exist_ok=True)
    pd.DataFrame([dict(post_id=str(i), symbol="005930.KS", created_utc=NOW, url="u", text=t, source="naver", lang="ko", window="latest")
                  for i, t in enumerate(("same view", "another, longer post"))]).to_parquet(PROCESSED / "posts.parquet")
    out = compare.run(measure_speed=False)
    posts = out["korean_posts"]
    assert posts["opposite"].tolist() == [False, True] and posts["uncertainty"].is_monotonic_increasing
    assert posts.loc[1, ["nli", "forum"]].tolist() == ["bullish", "bearish"]
    e = out["forum_engines"].set_index(["split", "engine"])
    assert e.at[("test", "nli"), "accuracy"] == 1 and (e["human"] == 0).all()
    before = len(calls)
    compare.every_post()
    assert len(calls) == before                                        # saved answers are reused


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_labelling_page_is_valid_and_hides_the_draft(sheet, tmp_path):
    html = forum.build_page().read_text(encoding="utf-8")
    assert "draft" not in html.lower() and html.count("</script>") == 1
    script = tmp_path / "page.js"
    script.write_text(html.split("<script>")[1].split("</script>")[0], encoding="utf-8")
    subprocess.run(["node", "--check", str(script)], check=True)
    data = json.loads(html.split("const D=")[1].split(",KEY=")[0])
    assert [r["split"] for r in data] == ["test", "dev", "train"]       # the test set is checked first


def test_replay_notices_a_feature_that_sees_the_future(market, monkeypatch):
    from hsent import features as F
    start = NOW - pd.Timedelta(days=4)
    posts = pd.DataFrame([dict(symbol="005930.KS", source="naver", created_utc=start + pd.Timedelta(hours=k), score=(k % 7) / 7) for k in range(96)])
    news = pd.DataFrame({"symbol": pd.Series(dtype=str), "available_utc": pd.Series(dtype="datetime64[ns, UTC]"), "score": pd.Series(dtype=float)})
    cover = pd.DataFrame([dict(symbol="005930.KS", source="naver", start_utc=start, end_utc=NOW, complete=True)])
    t = dict(bars=market[0], daily=market[1], posts=posts, news=news, coverage=cover)
    seen, changed = audit.replay(t, "hour", every=4)
    assert seen > 0 and changed == 0
    real = F.add_sentiment
    monkeypatch.setattr(F, "add_sentiment", lambda rows, p, *a: real(rows, p, *a).assign(sent_24h=lambda d: d["sent_24h"] + p["score"].sum()))
    assert audit.replay(t, "hour", every=4)[1] > 0


def test_falls_scored_bullish_are_counted():
    news = pd.DataFrame([("zh", "阿里巴巴盘中下跌3%", .9), ("zh", "小米上調目標價", .9), ("en", "Samsung falls 2%", -.9),
                         ("en", "Kospi falls as Hyundai jumps", .9), ("ko", "네이버 급락", .05)], columns=["lang", "title", "score"])
    assert audit.falls_scored_bullish(news) == {"zh": (1, 1), "ko": (0, 1), "en": (0, 1)}


def test_reports_folder_is_temporary():
    assert "hsent-test-" in str(REPORTS) and "hsent-test-" in str(predict.LOG)
