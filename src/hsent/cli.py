"""Command line: `python -m hsent <step>`."""
from __future__ import annotations

import argparse
import sys

from .common import ROOT, config


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="hsent", description="Sentiment price prediction for HKEX and KRX")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("prices", help="download hourly and daily prices (free)")
    sub.add_parser("trial", help="smallest possible paid run of every source, to see what works")
    f = sub.add_parser("fetch", help="collect posts and news (uses Apify and Exa credit)")
    f.add_argument("--sources", nargs="*", choices=["lihkg", "aastocks", "naver", "daum", "exa"])
    sub.add_parser("label-sample", help="write posts to label, one CSV per language")
    e = sub.add_parser("evaluate", help="score the sentiment engines on the labelled posts")
    e.add_argument("--engines", nargs="*")
    sub.add_parser("score", help="score posts and news with the chosen engines")
    t = sub.add_parser("train", help="walk-forward tests and live n+1 predictions")
    t.add_argument("--record", metavar="NAME", help="also freeze the results and their inputs in data/baselines/NAME")
    sub.add_parser("audit", help="check labels, look-ahead, test length and data sources")
    c = sub.add_parser("compare", help="compare the Korean engines and find the least certain posts; trains nothing")
    c.add_argument("--no-speed", action="store_true", help="skip the speed measurement")
    sub.add_parser("label-page", help="write the offline page for checking Korean posts")
    i = sub.add_parser("import-labels", help="read back the CSV saved by the labelling page")
    i.add_argument("file")
    ft = sub.add_parser("finetune", help="fine-tune a pre-trained Korean model on posts checked by a person")
    ft.add_argument("--base", default="kf-deberta", choices=["kf-deberta", "kr-finbert", "kcelectra"])
    ft.add_argument("--pilot", action="store_true", help="only compare starting models, on posts checked by a person; saves no model")
    sub.add_parser("verify", help="check earlier predictions against what really happened")
    sub.add_parser("report", help="write the standalone HTML report")
    sub.add_parser("dashboard", help="write the interactive offline dashboard")
    sub.add_parser("site", help="write the deployable multi-file website in reports/site/")
    srv = sub.add_parser("serve", help="build and serve the website locally")
    srv.add_argument("--port", type=int, default=8765)
    sub.add_parser("run", help="prices, normalize, score (if engines are chosen), train, report; no paid calls")
    a = ap.parse_args()

    from . import normalize
    if a.cmd in ("prices", "verify", "run"):
        from .ingest import prices
        print("Prices")
        prices.fetch()
    if a.cmd in ("trial", "fetch"):
        from .ingest import news, social
        listed = [s for x in config()["exchanges"].values() for s in x["sources"]]
        want = getattr(a, "sources", None) or [*listed, "exa"]
        boards = [s for s in want if s != "exa"]
        counts = social.collect(boards, trial=a.cmd == "trial") if boards else {}
        if "exa" in want:
            counts["exa"] = news.collect(trial=a.cmd == "trial")
        print("Collected:", counts)
    if a.cmd in ("fetch", "label-sample", "run"):
        normalize.run()
    if a.cmd == "label-sample":
        from .sentiment import evaluate
        evaluate.sample()
    if a.cmd == "evaluate":
        from .sentiment import evaluate
        print(evaluate.evaluate(a.engines).round(3).to_string(index=False))
    if a.cmd == "score" or a.cmd == "run" and any(config()["sentiment_engine"].values()):
        from .sentiment import score
        score.run()
    if a.cmd == "audit":
        from . import audit
        print(audit.run().to_string(index=False))
    if a.cmd == "compare":
        from .sentiment import compare
        r = compare.run(not a.no_speed)
        if "forum_engines" in r:
            print(r["forum_engines"][["split", "engine", "n", "human", "accuracy", "always_bearish", "macro_f1", "f1_lo", "f1_hi"]].round(3).to_string(index=False))
        if len(r["korean_posts"]):
            k = r["korean_posts"]
            print(f"{len(k):,} posts: the engine in use and the benchmark differ on {(k['nli'] != k['forum']).mean():.0%} and contradict each other on {k['opposite'].mean():.0%}")
    if a.cmd == "label-page":
        from .sentiment import forum
        print("Labelling page:", forum.build_page().relative_to(ROOT))
    if a.cmd == "import-labels":
        from .sentiment import forum
        r = forum.import_answers(a.file)
        print(f"Imported {r['imported']} answers; {r['checked']} posts are now checked. Agreement with the AI drafts: {r['agreement']:.0%} of {r['compared']}")
    if a.cmd == "finetune":
        from .sentiment import finetune
        if a.pilot:
            print(finetune.pilot().round(3).to_string(index=False))
        else:
            r = finetune.run(a.base)
            print(f"Macro F1 {r['new']['macro_f1']:.3f} against {r['old']['macro_f1']:.3f} for {r['replaces']}. "
                  + ("Clearly better: set the Korean engine to `finetuned` to use it." if r["better"] else "Not clearly better: keep the current engine."))
    if a.cmd in ("train", "run"):
        from . import predict
        s = predict.train()["scores"]
        cols = ["experiment", "horizon", "model", "segment", "exchange", "n", "skill", "accuracy", "verdict"]
        print(s.loc[s["n"] > 0, cols].round(4).to_string(index=False))
        if getattr(a, "record", None):
            print("Recorded in", predict.record(a.record).relative_to(ROOT))
    if a.cmd == "verify":
        from . import predict
        done = predict.verify()
        print(f"{len(done)} predictions checked")
        if len(done):
            print(done.groupby("horizon")[["err_pct", "no_change_err_pct", "in_range"]].mean().round(3).to_string())
    if a.cmd in ("report", "run", "verify"):
        from . import report
        print("Report:", report.build().relative_to(ROOT))
    if a.cmd in ("dashboard", "site", "serve", "run", "verify"):
        from . import dashboard
        shared = dashboard.collect()
        if a.cmd in ("dashboard", "run", "verify"):
            print("Dashboard:", dashboard.build(shared).relative_to(ROOT))
        if a.cmd in ("site", "serve", "run", "verify"):
            idx = dashboard.build_site(shared)
            print("Website:", idx.relative_to(ROOT))
        if a.cmd == "serve":
            import functools
            from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
            handler = functools.partial(SimpleHTTPRequestHandler, directory=str(idx.parent))
            server = ThreadingHTTPServer(("127.0.0.1", a.port), handler)
            print(f"Serving http://127.0.0.1:{a.port}/ (Ctrl+C to stop)")
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                server.server_close()
