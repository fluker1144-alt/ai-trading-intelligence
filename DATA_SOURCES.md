# Data sources, dependencies and limitations

Everything is fetched **server-side by GitHub Actions** (`scripts/fetch_data.mjs`), analysed there with the same engine the browser uses, and published as static JSON to the `gh-pages` branch (one overwritten commit per run, so repo history never grows). The browser never calls third-party APIs, so there are no CORS problems and no keys to expose.

| Data | Provider | Endpoint | Cadence | Label in app | Risk |
|---|---|---|---|---|---|
| Company list (every NSE EQ-series company) | NSE equity list CSV | `nsearchives.nseindia.com/content/equities/EQUITY_L.csv` | each run (cached in `universe_all.json` if download fails) | n/a | NSE may block cloud IPs — the cached list is then used. |
| Daily OHLCV (1y), indices | Yahoo Finance (unofficial chart API) | `query1.finance.yahoo.com/v8/finance/chart/<SYMBOL>` | every 15 min in market hours + after close | **END-OF-DAY** | Unofficial; can change, block or rate-limit without notice. |
| 15-min OHLCV (1 month, top ~250 by traded value) | same | same, `interval=15m` | same | **DELAYED (~15 min, unofficial)** | same; typically ≈15 min delayed for Indian exchanges |
| Company / market headlines | Google News RSS | `news.google.com/rss/search?q=…` | same | headline + source + age | Publishers own the content; links only. May rate-limit. |
| Corporate announcements | BSE India public API | `api.bseindia.com/BseIndiaAPI/api/AnnSubCategoryGetData/w` | same | announcements list | May block automated clients — failure is shown in System Health. |
| Your own data | CSV import in the browser | — | on demand | **IMPORTED FILE** | You are responsible for its accuracy. |

Nothing is ever labelled LIVE. Data older than the thresholds in `js/lifecycle.js` (`freshness`) is labelled **STALE**, and stale feed data produces no new signals and expires open ones.

## What happens when a provider fails
1. The script retries (3×), then records the error and the last-success timestamp in `data/manifest.json`.
2. The previous good file for that symbol is kept and flagged `stale`.
3. The app shows the failure in **System Health** and in the top bar. No values are substituted or invented.

## Alternatives if Yahoo stops working
- Swap the fetch functions in `scripts/fetch_data.mjs` for another free source (e.g. Stooq for end-of-day, Alpha Vantage / Twelve Data free tiers with a key stored as a **GitHub Actions secret** — never in the repo).
- NSE's own website APIs are not used: they actively block automated and cloud traffic and their terms restrict redistribution.
- Or drop CSV exports from your broker/NSE into **System Health → Import**.

## Free-tier limits
GitHub Actions and Pages are free for public repositories within published usage limits; scheduled workflows may be delayed or auto-disabled after 60 days without repository activity (the data commits count as activity). Nothing here promises unlimited data or permanent availability of any third-party service.

## Method notes and limitations
- **Evidence score** = weighted share of rules agreeing with the direction (trend, structure, MACD, RSI, VWAP, volume, order block + premium/discount, sweep, FVG). It is **not** a probability of profit.
- **No look-ahead**: swing points are only usable `n` bars after they form; every SMC event carries the bar index at which it became knowable; tests assert identical output when future bars are removed.
- **SMC detection** (order blocks, BOS/CHoCH, FVG, sweeps) is a simplified rule set; real discretionary analysis differs and these can produce false signals.
- **Backtests**: next-bar-open fills, stop assumed first on ambiguous bars, one position at a time, estimated charges included, **no slippage, liquidity, margin, lot sizes or taxes**. Aggregate "whole universe" results are independent per-symbol runs summed together.
- **Charges** are approximate public intraday-equity rates, editable in `js/costs.js`.
- **News sentiment** is a keyword count; it is context only and never changes a signal's score.
- **Alerts** are computed in the open browser tab; nothing runs in the background and there is no push service.
- Scheduled data is only as fresh as the last successful workflow run (≈30 min at best).

## Scale design (all NSE companies)
- The Action pre-computes the scanner table (`data/scan.json`) and open signals (`data/signals.json`) for every company, so the browser downloads two small summary files plus **only the price histories you open** (`data/d/<SYMBOL>.json`, `data/i/<SYMBOL>.json`).
- 15-minute data exists only for the ~250 most liquid companies; others have daily bars only (intraday scanner / 15-min signals / VWAP do not cover them).
- Only the NSE **EQ** series is included. Trade-to-trade (BE), SME and illiquid series are not. BSE-only companies are not included; add `.BO` symbols to `universe.json` if wanted.
- Suspended or delisted names (last bar older than 4 days) are listed as such and excluded from rankings and signals.
- Whole-universe backtests are not run in the browser: Backtesting covers a single symbol or the 25/50/100 most liquid names.
