"""Minimal Apify client: start a run, wait, fetch results, never exceed the budget."""
from __future__ import annotations

import time

import requests

from ..common import config, require_key

API = "https://api.apify.com/v2"
DONE = {"SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"}


class Apify:
    def __init__(self):
        self.http = requests.Session()
        self.http.headers["Authorization"] = f"Bearer {require_key('APIFY_TOKEN')}"

    def _call(self, method: str, path: str, **kw):
        for attempt in range(4):
            r = self.http.request(method, f"{API}{path}", timeout=90, **kw)
            # Only GETs are retried: repeating a POST could start (and bill) a second run.
            if r.status_code < 500 and r.status_code != 429 or method != "GET":
                break
            time.sleep(2**attempt)
        if not r.ok:
            raise RuntimeError(f"Apify {method} {path} -> {r.status_code}: {r.text[:300]}")
        return r.json()

    def month_spend(self) -> float:
        return float(self._call("GET", "/users/me/limits")["data"]["current"]["monthlyUsageUsd"])

    def own(self, name: str) -> str:
        """Full name of an actor in this account."""
        return f"{self._call('GET', '/users/me')['data']['username']}/{name}"

    def run(self, actor: str, payload: dict, *, max_usd: float, memory: int = 1024, timeout: int = 900):
        """Run an actor and return (items, meta). `max_usd` caps pay-per-event actors."""
        cap = config()["budget"]["monthly_cap_usd"]
        before = self.month_spend()
        if before + max_usd > cap:
            raise SystemExit(f"Budget guard: ${before:.2f} used this month, {actor} may cost ${max_usd:.2f}, cap is ${cap:.2f}.")
        slug = actor.replace("/", "~")
        run = self._call("POST", f"/acts/{slug}/runs", json=payload,
                         params={"memory": memory, "timeout": timeout, "maxTotalChargeUsd": max_usd})["data"]
        while run["status"] not in DONE:
            run = self._call("GET", f"/actor-runs/{run['id']}", params={"waitForFinish": 30})["data"]
        items, offset = [], 0
        while True:
            page = self._call("GET", f"/datasets/{run['defaultDatasetId']}/items",
                              params={"format": "json", "offset": offset, "limit": 1000})
            items += page
            offset += len(page)
            if len(page) < 1000:
                break
        meta = {"actor": actor, "run_id": run["id"], "status": run["status"], "started": run["startedAt"],
                "finished": run.get("finishedAt"), "usage_usd": run.get("usageTotalUsd"),
                "charged_events": run.get("chargedEventCounts"), "input": {k: v for k, v in payload.items() if k != "pageFunction"}}
        print(f"  {actor}: {run['status']}, {len(items)} items, month spend was ${before:.2f}")
        if run["status"] != "SUCCEEDED":
            print(f"  WARNING: {actor} ended as {run['status']}; keeping the partial results.")
        return items, meta
