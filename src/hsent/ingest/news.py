"""Recent news per ticker from Exa."""
from __future__ import annotations

from datetime import timedelta

import requests

from ..common import config, require_key, save_raw, tickers, utcnow

LOCAL_SUFFIX = {"HKEX": "股價 港股", "KRX": "주가"}


def collect(trial: bool = False) -> int:
    http = requests.Session()
    http.headers["x-api-key"] = require_key("EXA_API_KEY")
    end, start = utcnow(), utcnow() - timedelta(days=config()["window_days"])
    n = 3 if trial else config()["budget"]["news_results_per_query"]
    items, cost = [], 0.0
    for t in [tickers("HKEX")[0], tickers("KRX")[0]] if trial else tickers():
        # The date filter enforces the fixed window; the objective tells Exa what the results are for.
        goal = (f"Score news sentiment for {t['name']} ({t['code']}, {t['exchange']}) shares. Rank dated news reports about the "
                "company's business, results or share price first. Exclude quote pages, company profiles and undated pages.")
        for q in (f"{t['name']} stock news", f"{t['local']} {LOCAL_SUFFIX[t['exchange']]}"):
            r = http.post("https://api.exa.ai/search", timeout=60, json={
                "query": q, "type": "auto", "objective": goal, "numResults": n,
                "startPublishedDate": f"{start:%Y-%m-%dT%H:%M:%S.000Z}", "endPublishedDate": f"{end:%Y-%m-%dT%H:%M:%S.000Z}",
                "contents": {"highlights": True}})
            if not r.ok:
                print(f"  {t['symbol']} '{q}': Exa returned {r.status_code}: {r.text[:200]}")
                continue
            body = r.json()
            cost += (body.get("costDollars") or {}).get("total", 0)
            items += [{**x, "symbol": t["symbol"], "query": q} for x in body.get("results", [])]
    save_raw("exa", "trial" if trial else "news", items,
             {"window_start": start.isoformat(), "collected": end.isoformat(), "cost_usd": cost})
    print(f"[exa] {len(items)} articles, ${cost:.3f}")
    return len(items)
