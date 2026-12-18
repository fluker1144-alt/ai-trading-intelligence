# TIME MACHINE — AI Day Trader

An **analysis-only** NSE/BSE trading intelligence and learning platform: rule-based signals, order-block / Smart-Money-Concepts charting, a scanner, a historical replay "Time Machine", algorithmic backtesting, a profit calculator, alerts, a journal and a system-health dashboard.

- **No broker connection. No real orders. No real money.**
- **No fake data.** Prices come only from real providers (fetched by GitHub Actions) or from CSV files you import. If nothing is available the app says so.
- **No strategy can guarantee profit.** Signals are rule-based evidence scores, not predictions. This is educational software, not investment advice.

Live app (after enabling Pages, see below): `https://fluker1144-alt.github.io/time-machine-ai-day-trader/`

## First-time setup (2 minutes, once)

1. **Settings → Pages →** Source: *Deploy from a branch* → Branch: `main`, folder `/ (root)` → Save.
2. **Actions → “Update market data” → Run workflow.** This fetches the first real data and commits it to `data/`. After that it refreshes itself on a schedule.
3. Open the Pages URL. Until step 2 has succeeded the app shows “No market data yet” (it never invents prices). You can also import your own OHLCV CSV on **System Health**.

## Feature checklist

| Area | Status |
|---|---|
| AI signal engine: BUY/SELL, entry trigger, SL, T1–T3, ₹/% profit and risk, R:R, holding estimate, evidence score, technical + headline reasons | ✅ built, unit-tested |
| Order blocks, BOS, CHoCH, FVG, liquidity sweeps, S/R, premium/discount, volume, VWAP, structure/trend, entry/SL/TP markers; interactive canvas chart | ✅ built, unit-tested (no look-ahead) |
| Market scanner: bullish, bearish, breakouts, breakdowns, high-volume, momentum, reversals, intraday | ✅ built (criteria shown on screen) |
| Time Machine: causal bar-by-bar replay, practice trading with virtual money, predicted-vs-actual reveal | ✅ built |
| Algo: MA cross, RSI, MACD, VWAP, breakout, order block, liquidity sweep, multi-indicator, custom builder, backtests | ✅ built, unit-tested |
| Profit calculator with estimated Indian intraday charges + position sizing | ✅ built, unit-tested |
| Data: NSE/BSE tickers, indices, OHLCV, news, BSE announcements, freshness labels | ⚠️ implemented, **runs in GitHub Actions — verify after first run** |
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

- **Universe**: edit `universe.json` (Yahoo symbols; `.NS` = NSE, `.BO` = BSE). Next workflow run picks it up.
- **Schedule**: `.github/workflows/update-data.yml` (every 30 min during market hours Mon–Fri, plus after close).
- **Provider broke?** System Health shows which provider failed and the error; the app keeps the last good data (flagged stale) and stops generating signals from stale feed data. See `DATA_SOURCES.md` for alternatives.
- **Charges**: rates live in `js/costs.js` (`DEFAULT_COSTS`) — update when your broker/exchange schedule changes.
- **Signal rules/weights**: `js/signals.js` (`evaluate`). Any change should keep `npm test` green, especially the no-look-ahead tests.
- **Secrets**: none are needed or used. Never commit API keys; if you add a keyed provider, use GitHub Actions secrets and fetch server-side only.

## Known limitations

See `DATA_SOURCES.md`. In short: free unofficial data (≈15-min delayed, can break or rate-limit), no true real-time feed, approximate charges, heuristic SMC detection, no slippage/liquidity/lot-size modelling in backtests, alerts only while the page is open.
