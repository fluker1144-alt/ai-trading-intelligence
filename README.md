# IGRIS — NSE Market Intelligence

A broker-independent Indian-market research terminal published with GitHub Pages.

## What it currently does

- Scans a curated universe of 30 liquid NSE shares using daily OHLCV history.
- Calculates EMA 20/50, RSI 14, ATR 14, five- and twenty-session returns, relative volume and a transparent trend score.
- Produces conditional bullish and bearish breakout levels, stop-losses and two risk-based targets.
- Estimates market breadth from the scanned shares and displays NIFTY 50 / BANK NIFTY trend context when the index data source is available.
- Displays India-market headlines from Google News RSS.
- Refreshes the snapshot on weekday schedules (08:15 IST and 18:30 IST) and on repository pushes / manual workflow runs.

## Data and methodology

- Equity history: TejHQ public keyless NSE end-of-day OHLCV endpoint.
- Index context: Yahoo Finance chart endpoint, when available.
- Headlines: Google News RSS.
- The signal engine is deterministic technical analysis. It is **not** a trained machine-learning model, does not estimate statistically calibrated win probabilities, and does not provide live tick-by-tick prices.
- Entry values are conditional triggers calculated from the last completed session. Check the current market price and latest corporate announcements before considering any setup.
- "Setup strength" is a technical rule score, not probability of profit.

## Deploy and operate

1. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Open **Actions → Deploy IGRIS to GitHub Pages** to inspect a run.
3. Use **Run workflow** for a manual refresh.
4. GitHub Pages URL: https://fluker1144-alt.github.io/ai-trading-intelligence/

The workflow creates `market-data.json` and `daily-news.json` at build time and publishes them with the frontend. Scheduled workflows may be delayed by GitHub Actions, and external data providers can change availability or terms.

## Not included

No Groww or other broker connection, no account credentials, no order placement, no paper trading, and no paid API or AI subscription.

## Risk notice

Market data can be delayed, incomplete or unavailable. Technical levels can fail, gap risk and slippage can invalidate stops, and gross target calculations do not include fees or taxes. This is research support, not investment advice or a guarantee of performance. Verify information independently before making financial decisions.
