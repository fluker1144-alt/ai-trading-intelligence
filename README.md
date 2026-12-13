# IGRIS — NSE + BSE Trade Intelligence

IGRIS is a broker-independent Indian-market research dashboard published with GitHub Pages. It is analysis-only: it does not connect to a broker, place real orders, or handle real-money trading.

## Current capabilities

- Builds market breadth from the latest paginated NSE and BSE daily snapshots. The full symbol table is fetched directly from the provider in the user's browser only when requested; raw snapshot rows are not included in the public Pages artifact.
- Shows last close, daily percentage change, volume, turnover, exchange and series for instruments present in the latest exchange bhavcopy snapshots.
- Calculates market breadth across the combined NSE+BSE daily snapshot.
- Runs a technical scan on the 5 highest-turnover NSE instruments and 5 highest-turnover BSE instruments in each build, subject to available historical OHLCV data. The public artifact contains derived indicators and levels only, not raw historical OHLCV bars.
- Calculates EMA 20/50, RSI 14, ATR 14, five- and twenty-session returns, relative volume, support/resistance, breakout triggers, stop levels and risk-based targets.
- Shows NIFTY 50 and BANK NIFTY trend context when the separate index data source is available.
- Displays India-market headlines from Google News RSS.
- Accepts typed questions and browser speech commands; it answers specific requests rather than automatically narrating the market.
- Uses browser speech synthesis with adjusted pitch/rate. The exact voice depends on the device and browser.

## Data coverage and limitations

- Exchange snapshots and raw historical OHLCV: TejHQ keyless API, based on NSE/BSE exchange bhavcopy data.
- The on-demand browser universe contains instruments present in the latest available exchange snapshots. Suspended, untraded, missing, or otherwise absent instruments may not appear in a given day's snapshot; this is not a promise that every security ever listed is currently tradable. The public Pages artifact does not mirror or store the raw snapshot dataset.
- The technical scanner analyzes a smaller liquid subset (up to 15 symbols per exchange per build) because the free API has request limits. It is not claiming to compute indicators for every listed security.
- NSE historical coverage is available from 2010; BSE historical coverage begins 2024-07-08 in the published TejHQ dataset.
- TejHQ documents keyless limits of 5 requests per 10 seconds and 500 calls per day per IP. The generator spaces requests to respect the rate limit and retries transient errors.
- Prices are end-of-day, not live tick-by-tick quotes. The app labels them as EOD snapshots. Do not treat a daily close as the current executable market price.
- Index context comes from Yahoo Finance chart data when available. Headlines come from Google News RSS.
- The scan uses deterministic technical rules. It is not a trained machine-learning model, does not calculate statistically calibrated win probabilities, and cannot guarantee returns.
- Technical triggers are conditional levels based on historical bars. Confirm current prices, corporate actions, liquidity, news and risk independently.

## Build, test and deploy

1. Repository Settings → Pages → Build and deployment → Source: GitHub Actions.
2. Pushes to main and manual workflow runs trigger the build.
3. Scheduled refreshes run on weekdays at 18:30 IST and 21:30 IST (GitHub Actions may start late).
4. The workflow validates JavaScript and Python syntax, runs offline unit tests, downloads NSE+BSE snapshots, builds the technical scan, validates both exchanges and the universe size, fetches headlines, then deploys to GitHub Pages.
5. Open Actions → Deploy IGRIS to GitHub Pages to inspect build and deployment steps.

Published app: https://fluker1144-alt.github.io/ai-trading-intelligence/

## Voice limitations

The browser must support SpeechRecognition and the user must grant microphone permission once. Listening is active only while the page is open and visible. Some iOS browser versions restrict continuous speech recognition. Speech output uses the device's available voices and is not an authentic Megatron voice clone.

## Not included

No broker credentials, broker connection, real-money order placement, paid AI subscription, or guaranteed-profit prediction. No cross-device synchronized account. The current version is a market research assistant, not an autonomous trading system.

## Risk notice

Market data can be delayed, incomplete or unavailable. Technical levels can fail, gaps and slippage can invalidate stops, and gross targets exclude brokerage, taxes and other costs. This is research support, not investment advice or a guarantee of performance.
