# Sentrix — Sentiment + Analysis Platform

**An AI-Powered Market Intelligence** · *Decode Sentiment, Understand Markets*

Sentrix combines HKEX & KRX stock market data, walk-forward AI price predictions, and social + news sentiment analysis across five Hong Kong and five South Korean equities. It collects 10 days of forum posts and financial news, scores sentiment with FinBERT and multilingual NLI, validates ridge regression forecasts out-of-sample, and builds both an offline dashboard and a deployable static website (`reports/site/`).

## Deploy the Sentrix Website (Vercel)

The built website lives in `reports/site/` (zero API keys, zero raw forum post texts) and includes a root [`vercel.json`](vercel.json) configured with `"outputDirectory": "reports/site"`.

1. Push this repository to GitHub.
2. In [Vercel](https://vercel.com/new), click **Add New → Project** and import your GitHub repository.
3. Keep the detected defaults (`vercel.json` automatically serves `reports/site/` with no build step required) and click **Deploy**.
4. Whenever you collect fresh data and rebuild (`python -m hsent run`), commit the updated `reports/site/data.json` and push—Vercel will automatically redeploy.

## Current status

| Part | State |
|---|---|
| Prices, support and resistance, price-only model, report, dashboard | Working on real data |
| Naver | Full 10-day collection done on 2026-12-16: about 58,500 posts, all five stocks complete |
| LIHKG | Full collection done on 2026-12-16. Very little stock talk: 34 usable posts, all from threads about HSBC |
| AAStocks reader votes | Read on 2026-12-16 and shown in the report. Not used in predictions. Further readings are locked until AAStocks gives written permission |
| Exa news | Full collection done on 2026-12-16: 500 articles, 347 kept after the data audit, $0.44 |
| ETNet | Not collected: its terms ban bots, caching and machine learning use without written consent |
| Daum | Proposed source. Not collected: Daum refuses automated requests (HTTP 403), and there is no authorised method yet |
| Sentiment engine | Chosen on 2026-12-16: FinBERT for Chinese and English, NLI for Korean. Confirmed for Korean on 2026-12-17 |
| Labels | 627 AI drafts. **None checked by a person yet**, so every engine score is provisional |

**Result so far:** over the last 12 months, the price-only model does not beat assuming the price stays the same, for either the next hour or the next close.

### Does sentiment help?

Current results, recorded in `data/baselines/2026-12-16_dated-news` with a copy of the inputs. "Miss" is the average error as a percentage of the price.

| Exchange | Predicting | Test predictions | No-change miss | Price-only miss | Price + sentiment miss | Result |
|---|---|---|---|---|---|---|
| HKEX (news only) | Next hour | 135, over 4 sessions | 0.495% | 0.504% | 0.504% | Sentiment did not help |
| KRX (posts and news) | Next hour | 100, over 3 sessions | 0.734% | 0.761% | 0.746% | Not shown to help: 1.9% smaller miss, range -0.4% to +5.1% |
| HKEX (news only) | Next close | 10, over 2 sessions | 1.63% | 1.73% | 1.98% | Not enough data to say |
| KRX (posts and news) | Next close | 10, over 2 sessions | 2.20% | 1.86% | 2.02% | Not enough data to say |

Read this as "no evidence that sentiment helps", not as "sentiment does not work". The direct links between each sentiment signal and the next hour are all close to zero, but seven or eight sessions can hide a weak link.

Four runs are kept in `data/baselines`, and none changes that conclusion:

| Folder | What it is |
|---|---|
| `2026-12-16_finbert-nli` | First baseline |
| `2026-12-16_audit-fixes` | After the first audit fixes |
| `2026-12-16_dated-news` | Current: also without GMT Eight, which puts today's date on old articles |
| `2026-12-16_forum-engine` | The candidate Korean engine, on the `audit-fixes` data |

To see what the hourly test can detect, signals of known strength were planted in the real rows, 40 times each:

| Planted link | Found by the Hong Kong model test | Found by the Korean model test |
|---|---|---|
| 0.1 | 15% | 3% |
| 0.3 | 83% | 28% |
| 0.5 | 100% | 53% |

The Korean model test is therefore weak: it trains on only four to six sessions. More days of posts are the fix.

To judge a new engine, run `python -m hsent train --record NAME` on the same posts and compare the two folders.

## Data audit

`docs/audit_2026-12-16.yaml` lists every finding on label quality, leakage, test length and data sources, with its fix or next step. The dashboard shows the same list. `python -m hsent audit` repeats the automatic checks.

## Improving the Korean engine

Decisions of 2026-12-17: NLI stays in use, XLM-R + BGE-M3 (`forum`) is the benchmark, and KF-DeBERTa is the starting model for any later fine-tuning.

1. **Compare the existing models.** `python -m hsent compare` runs them on the Naver posts already collected and trains nothing. All labels are AI drafts, so the scores show agreement with an AI, not proven accuracy.

   | Engine | Agreement on 299 test posts | Macro F1 | Posts a second |
   |---|---|---|---|
   | NLI (in use) | 45% | 0.44 | 186 |
   | XLM-R + BGE-M3 (benchmark) | 63% | 0.51 | 66 |
   | BGE-M3 alone | 63% | 0.52 | 74 |
   | XLM-R alone | 53% | 0.44 | 435 |
   | KR-FinBERT | 32% | 0.29 | 474 |
   | Word list | 36% | 0.32 | not measured |
   | Always "bearish" | 57% | | |

   The same command measures how unsure the models are about every post. NLI is least reliable when it answers "neutral": 31% of those answers agree with the labels. Treating the least certain 35% of posts as neutral did not change the price predictions.
2. **Check labels by hand.** There is no Korean reviewer at the moment, and step 1 does not need one. If one is found, send them `reports/label_korean_posts.html`. It works offline and saves a CSV. Read it back with `python -m hsent import-labels FILE`. The page contains forum posts, so do not publish it.
3. **Fine-tune KF-DeBERTa.** `python -m hsent finetune` refuses to run until a person has checked 500 training, 100 development and 200 test posts. Nothing is trained from scratch or on AI-drafted labels. One earlier trial did learn from 399 AI drafts to compare starting models (macro F1 0.57 for KF-DeBERTa, 0.51 for KcELECTRA, 0.48 for KR-FinBERT). It is not evidence of accuracy, and no model was kept. `finetune --pilot` now needs 300 checked posts too.

## Run it

Needs Python 3.11 or newer.

```bash
python -m venv .venv
.venv\Scripts\activate            # macOS or Linux: source .venv/bin/activate
pip install -r requirements.txt
pip install -e .
python -m hsent run               # free: prices, tests, predictions, report, dashboard
```

Open `reports/dashboard.html` (offline single-file dark dashboard; also exports `reports/dashboard_data.json`) or `reports/report.html` (one long page). Both work offline. For the deployable multi-file website (`reports/site/`), run `python -m hsent site`, or run `python -m hsent serve` to preview it locally at `http://127.0.0.1:8765/`. To embed custom company logos in both builds, drop `<symbol>.svg` or `<symbol>.png` files into `src/hsent/assets/logos/` (e.g. `0700.HK.svg`, `005930.KS.png`) and rebuild; stocks without a logo file show an initials badge.

To collect posts and news, copy `.env.example` to `.env`, add your Apify token and Exa key, then run these in order:

| Step | Command | Cost |
|---|---|---|
| 1. Try each source with a tiny request | `python -m hsent trial` | about $0.10 on Apify, plus Exa searches |
| 2. Collect the 10-day window | `python -m hsent fetch` | up to about $3.10 on Apify, plus Exa searches |
| 3. Write posts to label, one file per language | `python -m hsent label-sample` | free |
| 4. Compare the sentiment engines | `python -m hsent evaluate` | free |
| 5. Set `sentiment_engine` in `config/universe.yaml`, then rebuild | `python -m hsent run` | free |
| 6. After the next session, check the predictions | `python -m hsent verify` | free |

Steps 4 and 5 need `pip install -r requirements-local-models.txt` for every engine except `lexicon`.

Every paid response is saved in `data/raw`, so rebuilding never buys the same data twice. No run starts if it could take the month's Apify usage over `monthly_cap_usd` ($4.00).

## Sources & Apify Actors

No API keys are committed to this repository. Copy `.env.example` to `.env` and add your own `APIFY_TOKEN` and `EXA_API_KEY` to reproduce collection.

| Exchange | Source | Actor ID / Type | Source code |
|---|---|---|---|
| HKEX | LIHKG | `claude_code_reviewer/lihkg-scraper-en` (public Apify Store actor) | Third-party |
| HKEX | AAStocks reader votes | `<your-apify-username>/aastocks-reader-votes` (custom private actor) | [`actors/aastocks-votes/`](actors/aastocks-votes/) |
| KRX | Naver Finance boards | `<your-apify-username>/korean-stock-boards` (custom private actor) | [`actors/korean-boards/`](actors/korean-boards/) |
| KRX | Daum Finance boards | Locked until `daum_authorised_method` is filled in | [`actors/korean-boards/`](actors/korean-boards/) |
| Both | Financial news | Exa Search API (`EXA_API_KEY`) | [`src/hsent/ingest/news.py`](src/hsent/ingest/news.py) |
| Both | Hourly & daily prices | Yahoo Finance via `yfinance` (free) | [`src/hsent/ingest/prices.py`](src/hsent/ingest/prices.py) |

### Deploying the custom Apify actors to your own account

Both custom actors are deployed as **private, limited-permission** actors to your own Apify account using [`actors/deploy.py`](actors/deploy.py) (which reads `APIFY_TOKEN` from `.env`):

```bash
python actors/deploy.py korean-boards
python actors/deploy.py aastocks-votes
```

`src/hsent/ingest/social.py` automatically resolves `<your-apify-username>/korean-stock-boards` and `<your-apify-username>/aastocks-reader-votes` from your `APIFY_TOKEN`, so no actor username needs to be hardcoded.

**Naver and Daum:** both sites' `robots.txt` files tell general crawlers to stay out (`User-agent: *`, `Disallow: /`). The project owner allowed a small test on 2026-12-16. The actor uses no proxy, names itself as a script, pauses between requests and stops at the first refusal. `korean_boards_approved: false` in `config/universe.yaml` turns both off. Daum also needs an authorised method, noted under `daum_authorised_method`. Do not work around a site's access controls.

**AAStocks and ETNet:** neither has a public forum for individual stocks. AAStocks shows how many readers marked each news item bullish or bearish; its robots.txt allows general crawlers, but its disclaimer bans reproducing or commercially using its content without written consent, so the actor keeps only IDs, times and vote counts. ETNet offers columnists' commentary only.

Votes are totals at the moment they are read, so a history needs one reading a day (under $0.01 each); missed days cannot be recovered later. Readings are locked until AAStocks consents in writing:

1. Send the request drafted in `docs/aastocks_permission_request.md`.
2. When consent arrives, note it under `aastocks_written_permission` in `config/universe.yaml`.
3. Run `powershell -ExecutionPolicy Bypass -File scripts/install_daily_aastocks.ps1` once. It creates a daily Windows task at 18:30.

**Prices do not come from Apify**, although the brief's heading suggests it. Yahoo's data is free, which leaves the Apify credit for posts.

## How it works

1. **Align.** All times are stored in UTC. A prediction made when a bar closes uses only posts, news and prices public by then. A check stops the run if any input is newer than its prediction time.
2. **Keep gaps as gaps.** The pipeline records which hours each source really covered. "Nobody posted" counts as zero mentions; "we did not look" stays empty and is left out of the sentiment test. Posts older than the 10-day window are labelled historical.
3. **Predict.** Ridge regression on the next return, measured against recent volatility, with all ten stocks pooled.
4. **Test.** Walk-forward: each block is predicted by a model trained only on outcomes known before it began.
   - *Price only:* last 12 months, about two years of price history.
   - *Price only vs price + sentiment:* a separate test for each exchange, on identical rows, only where sentiment was collected. It needs at least 30 test rows at 8 or more different times. Otherwise the report says there is not enough data.
   - Posts and news are each used only if they exist for at least 80% of rows. Hong Kong therefore uses news alone.
   - *Link to the next move:* each sentiment signal is also compared directly with the next return, with no model involved.
5. **Suggest a position** only if the model clearly beat "no change" in testing and the predicted move is large enough. Sentiment is used for the shown predictions only if it also clearly beat price only.

## Choices to review

These defaults were chosen to keep the build moving:

- The report should run from a saved copy of the data as well as from fresh data.
- "Position" means a suggestion from the model, not shares you hold.
- The next-close prediction uses information up to today's close, not overnight posts.
- Likes, views and replies appear in the data but not in the models, because they are read at collection time and include later activity.
- Labelling rule: judge the text alone. Bullish or bearish means a clear lean about the share price; mixed, unclear or off-topic text is neutral, including "buy rating kept, target cut". Uncertain drafts have `unsure` set to `yes`; put your name in `checked_by` for each label you check.
- Sentiment labels may be drafted by AI, with a person checking a sample. The report shows how many were checked.

## Limits

- Ten days is about eight trading sessions. The next-close comparison will almost certainly be marked "not enough data".
- LIHKG is searched by company name in thread titles. Its finance board mostly discusses US stocks, and talk inside general threads is not collected.
- LIHKG threads are chosen for opening by reply count at collection time, so busy threads are over-represented.
- LIHKG and busy Naver boards can hit their caps. The report then shows "at least N".
- Forums rarely publish follower counts or reposts, so those fields stay empty.
- The Korean hourly feed stops at 15:00, so the 15:30 price comes from the official daily close.
- The third-party Apify actors can change or stop working without notice.

## Privacy

Author names are replaced by a one-way hash in the processed tables. Raw responses can contain names; `data/raw` is excluded from Git.

## Tests

```bash
python -m pytest
```

The tests use made-up data in a temporary folder and never touch `data/`. They cover time zones, lunch breaks and holidays, look-ahead, missing sentiment, the spending limit, and a full run through to the report. One test plants a real signal to confirm the model finds it, and another uses unrelated sentiment to confirm it gets no credit.
