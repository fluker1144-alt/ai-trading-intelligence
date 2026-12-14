# IGRIS — Public Demo

IGRIS is a public, broker-independent interface demo. **All displayed prices, stock symbols, market breadth, technical levels and movers are synthetic examples. They are not real NSE/BSE data.**

## Public demo
- BUY/SELL interface and conditional entry/stop/target display using simulated sample rows.
- Responsive dashboard and browser voice interface.
- General AI chat depends on an external free service and internet availability.
- No live market data, live NSE/BSE universe, company news, or real trading.
- No broker connection, order placement, or real-money automation.

## Data safety
The public build contains only `demo-market-data.json`, `demo-news.json`, and `demo-company-news.json`. It does not include TejHQ-derived market data, raw exchange snapshots, or private market artifacts. Do not add restricted provider data to this public deployment.

## Deploy
The GitHub Actions workflow builds a static Pages artifact on pushes to `main`. In repository Settings → Pages, set **Build and deployment → Source: GitHub Actions**. The first deployment will then publish the site at the GitHub Pages URL for this repository.

## Voice
Speech recognition requires a supported browser, microphone permission, and a foreground page. iOS does not guarantee background wake-word listening. Audio routing to Bluetooth speakers is controlled by the device.

## Risk
This is a UI demo, not an investment tool. Synthetic examples must never be used to make trading decisions.
