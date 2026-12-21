# TIME MACHINE — AI Day Trader

An **analysis-only** NSE/BSE trading intelligence and learning platform: rule-based signals, order-block / Smart-Money-Concepts charting, a scanner, a historical replay "Time Machine", algorithmic backtesting, a profit calculator, alerts, a journal and a system-health dashboard.

- **No broker connection. No real orders. No real money.**
- **No fake data.** Prices come only from real providers (fetched by GitHub Actions) or from CSV files you import. If nothing is available the app says so.
- **No strategy can guarantee profit.** Signals are rule-based evidence scores, not predictions. This is educational software, not investment advice.

Live app (after enabling Pages, see below): `https://fluker1144-alt.github.io/ai-trading-intelligence/`

## First-time setup (once)

1. **Actions → “Update market data” → Run workflow** (mode `full`). It downloads the list of **every NSE EQ-series company (~2,000+)**, fetches their real daily candles, fetches 15-minute candles for the ~250 most liquid, pre-computes the scanner and signals, and publishes everything to a **`gh-pages`** branch. (It also starts by itself on every push to `main`.)
2. **Settings → Pages →** Source: *Deploy from a branch* → Branch: **`gh-pages`**, folder `/ (root)` → Save.
3. Open the Pages URL. Until step 1 has succeeded the app shows “No market data yet” — it never invents prices.

Data refreshes itself: a light run every 15 min during market hours (liquid stocks, indices, news) and a full run after close (all companies).

## Feature checklist

| Area | Status |
|---|---|
| AI signal engine: BUY/SELL, entry trigger, SL, T1–T3, ₹/% profit and risk, R:R, holding estimate, evidence score, technical + headline reasons | ✅ built, unit-tested |
| Order blocks, BOS, CHoCH, FVG, liquidity sweeps, S/R, premium/discount, volume, VWAP, structure/trend, entry/SL/TP markers; interactive canvas chart | ✅ built, unit-tested (no look-ahead) |
| Market scanner: bullish, bearish, breakouts, breakdowns, high-volume, momentum, reversals, intraday | ✅ built (criteria shown on screen) |
| Time Machine: causal bar-by-bar replay, practice trading with virtual money, predicted-vs-actual reveal | ✅ built |
| Algo: MA cross, RSI, MACD, VWAP, breakout, order block, liquidity sweep, multi-indicator, custom builder, backtests | ✅ built, unit-tested |
| Profit calculator with estimated Indian intraday charges + position sizing | ✅ built, unit-tested |
| Data: **all NSE EQ-series companies**, indices, daily OHLCV, 15-min OHLCV (liquid names), news, freshness labels | ✅ running in GitHub Actions (BSE announcements endpoint blocks GitHub — see DATA_SOURCES.md) |
| Auto-update: scheduled data refresh, signal revalidation, expiry, version-change banner | ✅ built (data refresh needs step 2) |
| Alerts: new signals, entry, SL, targets, breakouts, sweeps, important news; browser notification + sound | ✅ built (page must be open) |
| Journal (localStorage + CSV export), System Health, CSV import | ✅ built |
| Automated tests + CI | ✅ `npm test` (node:test), runs on every push and before every data refresh |

## Run locally

```bash
npm test                 # unit tests (Node ≥ 20, no dependencies)
node scripts/fetch_data.mjs   # fetch real data into data/ (needs internet)
python3 -m http.server 8080   # then open http://localhost:8080
```

## Maintenance

- **Universe**: downloaded automatically from NSE each run into `universe_all.json`. `universe.json` only holds indices and any extra symbols you want always included (Yahoo symbols; `.NS` = NSE, `.BO` = BSE).
- **Schedule**: `.github/workflows/update-data.yml` (every 15 min during market hours Mon–Fri, plus after close).
- **Provider broke?** System Health shows which provider failed and the error; the app keeps the last good data (flagged stale) and stops generating signals from stale feed data. See `DATA_SOURCES.md` for alternatives.
- **Charges**: rates live in `js/costs.js` (`DEFAULT_COSTS`) — update when your broker/exchange schedule changes.
- **Signal rules/weights**: `js/signals.js` (`evaluate`). Any change should keep `npm test` green, especially the no-look-ahead tests.
- **Secrets**: none are needed or used. Never commit API keys; if you add a keyed provider, use GitHub Actions secrets and fetch server-side only.

## Known limitations

See `DATA_SOURCES.md`. In short: free unofficial data (≈15-min delayed, can break or rate-limit), no true real-time feed, approximate charges, heuristic SMC detection, no slippage/liquidity/lot-size modelling in backtests, alerts only while the page is open.
