# IGRIS — NSE Market Intelligence

A broker-independent, analysis-only Indian-market research assistant published with GitHub Pages. It never places orders or handles real-money trading.

## What it currently does

- Scans a curated universe of up to 30 liquid NSE shares using daily OHLCV history. It does not yet cover every NSE listing and does not currently scan BSE shares.
- Calculates EMA 20/50, RSI 14, ATR 14, five- and twenty-session returns, relative volume and a transparent trend score.
- Produces conditional bullish and bearish breakout levels, stop-losses and two risk-based targets.
- Estimates market breadth from the scanned shares and displays NIFTY 50 / BANK NIFTY trend context when the index data source is available.
- Displays India-market headlines from Google News RSS.
- Accepts direct typed questions and spoken commands; it answers the request rather than automatically speaking a market summary.
- Provides browser-based speech output and a manually started wake-word listener where the browser supports speech recognition.
- Refreshes the snapshot on weekday schedules (08:15 IST and 18:30 IST) and on repository pushes / manual workflow runs.

## Data and methodology

- Equity history: TejHQ public keyless NSE end-of-day OHLCV endpoint.
- Index context: Yahoo Finance chart endpoint, when available.
- Headlines: Google News RSS.
- The signal engine is deterministic technical analysis. It is not a trained AI prediction model and does not promise high returns. It is **not** a trained machine-learning model, does not estimate statistically calibrated win probabilities, and does not provide live tick-by-tick prices.
- Entry values are conditional triggers calculated from the last completed session. Check the current market price and latest corporate announcements before considering any setup.
- "Setup strength" is a technical rule score, not probability of profit.

## Deploy and operate

1. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Open **Actions → Deploy IGRIS to GitHub Pages** to inspect a run.
3. Use **Run workflow** for a manual refresh.
4. GitHub Pages URL: https://fluker1144-alt.github.io/ai-trading-intelligence/

The workflow creates `market-data.json` and `daily-news.json` at build time and publishes them with the frontend. Scheduled workflows may be delayed by GitHub Actions, and external data providers can change availability or terms.

## Not included

No broker connection, no account credentials, no order placement, no real-money trading, no paper trading, and no paid AI subscription. IGRIS is an analysis assistant only.

## Risk notice

Market data can be delayed, incomplete or unavailable. Technical levels can fail, gap risk and slippage can invalidate stops, and gross target calculations do not include fees or taxes. This is research support, not investment advice or a guarantee of performance. Verify information independently before making financial decisions.


## Voice limitations

Voice recognition and speech output depend on the browser and device. The page must remain open, microphone permission must be granted, and iOS browsers may restrict continuous background wake-word listening. The voice is browser text-to-speech with adjusted pitch/rate; it is not an authentic Megatron voice.
