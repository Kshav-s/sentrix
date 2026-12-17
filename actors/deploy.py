"""Upload one of our actors to your Apify account (private, limited permissions) and build it.

Run from the project folder: python actors/deploy.py korean-boards
"""
import json
import sys
import time
from pathlib import Path

from hsent.ingest.apify import Apify

HERE = Path(__file__).parent / sys.argv[1]
FILES = [".actor/actor.json", ".actor/input_schema.json", "Dockerfile", "package.json",
         *sorted(f"src/{f.name}" for f in (HERE / "src").glob("*.js"))]
ABOUT = json.loads((HERE / ".actor/actor.json").read_text(encoding="utf-8"))

api = Apify()
name = ABOUT["name"]
version = {"versionNumber": "0.1", "sourceType": "SOURCE_FILES", "buildTag": "latest",
           "sourceFiles": [{"name": f, "format": "TEXT", "content": (HERE / f).read_text(encoding="utf-8")} for f in FILES]}
mine = {a["name"]: a["id"] for a in api._call("GET", "/acts", params={"my": 1, "limit": 1000})["data"]["items"]}
if name in mine:
    actor = mine[name]
    api._call("PUT", f"/acts/{actor}/versions/0.1", json=version)
else:
    actor = api._call("POST", "/acts", json={"name": name, "title": ABOUT["title"], "isPublic": False,
                                             "actorPermissionLevel": "LIMITED_PERMISSIONS", "versions": [version]})["data"]["id"]
info = api._call("GET", f"/acts/{actor}")["data"]
print(f"{info['username']}/{name}: public={info['isPublic']}, permissions={info.get('actorPermissionLevel')}")
build = api._call("POST", f"/acts/{actor}/builds", params={"version": "0.1"})["data"]
while build["status"] in ("READY", "RUNNING"):
    time.sleep(5)
    build = api._call("GET", f"/actor-builds/{build['id']}")["data"]
print("Build", build["status"], "cost $", build.get("usageTotalUsd"))
if build["status"] != "SUCCEEDED":
    print(api.http.get(f"https://api.apify.com/v2/logs/{build['id']}", timeout=60).text[-2500:])
