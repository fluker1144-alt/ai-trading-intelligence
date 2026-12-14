# IGRIS — Personal + Public Stock Intelligence

IGRIS is a broker-independent research application with two isolated data modes:
- **Personal mode:** uses a private server-side Indian API key and a separate personal access token. The provider key is never sent to the browser.
- **Public mode:** remains disabled until the market-data provider confirms that public display is permitted and a dedicated public key is configured.

## Current capabilities in the implementation
- Live provider trending snapshot, top movers and provider news endpoints.
- Historical-price breakout scan for the provider's returned mover list (up to 10 historical requests per market refresh by default).
- BUY and SELL breakout candidates only; no mixed direction is displayed.
- Animated top ticker for NIFTY 50, Bank NIFTY and provider top gainers. Index values show unavailable rather than fabricated numbers when the index feed is missing.
- Signal cards include estimated demand and supply zones derived from recent daily closes, plus breakout structure and a cautious OHLC-based liquidity-sweep watch. These are not confirmed institutional order blocks or order flow.
- Animated directional BUY/SELL cards; no invented win probabilities.
- Entry trigger, stop, and two risk-based targets are derived from historical closing prices when the history series is sufficient.
- Company-specific news lookup.
- Existing IGRIS voice assistant and responsive dashboard.
- No broker connection, no order placement and no real-money automation.

## Important coverage limits
The Indian API Free tier is a capped plan. The implementation currently scans the provider's trending lists, not every NSE and BSE listing. A full-universe scan needs a provider plan with enough symbol coverage, batch requests and historical-data credits. No plan is purchased or activated by this repository.
Provider prices can be delayed, incomplete or stale. The technical engine is a transparent rule-based 20-session closing-price breakout with 50/200-session moving-average and RSI filters. Estimated demand/supply bands are calculated from recent closing-price ranges. A possible sweep marker is only a price-action heuristic from provider OHLC fields; it does not reveal institutional liquidity or actual order flow. It is not a trained machine-learning model, a calibrated probability, or a profit guarantee.

## Deployment architecture
- GitHub Pages serves the static dashboard.
- Cloudflare Worker in `backend/worker.js` proxies provider requests and keeps provider keys server-side.
- `api-config.js` must contain the deployed Worker URL:
  ```js
  window.IGRIS_API_BASE = "https://igris-market-api.YOUR-SUBDOMAIN.workers.dev";
  ```
- The optional GitHub Actions workflow `.github/workflows/deploy-market-api.yml` deploys the Worker when the following GitHub repository Actions secrets exist:
  - `CLOUDFLARE_API_TOKEN`
  - `CLOUDFLARE_ACCOUNT_ID`
  - `INDIANAPI_PERSONAL_KEY` (personal use)
  - `IGRIS_PERSONAL_ACCESS_TOKEN` (a separate random token used to protect personal mode)
- After the Worker deploys, add the exact deployed `https://igris-market-api.<your-subdomain>.workers.dev` URL as the repository Actions variable `IGRIS_API_BASE` (Settings → Secrets and variables → Actions → Variables). The Pages build injects this URL into `api-config.js` automatically.
  - `INDIANAPI_PUBLIC_KEY` (only after written public-display permission is confirmed)

After the Worker is deployed, copy its `workers.dev` URL into `api-config.js` and push the change. The personal provider key and personal access token are secrets; never put either into `api-config.js`, HTML, or chat messages.

## Public-data permission gate
The Worker sets `PUBLIC_DISPLAY_APPROVED = "false"` by default. Keep this false until Indian API confirms in writing that the selected plan and underlying market-data rights permit displaying its NSE/BSE market prices and derived signals to all visitors of a public website. The provider's free-use terms allow website integration, but its terms also place responsibility for third-party APIs on the user; this is not treated as proof of exchange redistribution rights. Once confirmed, set the Worker variable to true and add the separate public API key.

## Setup
1. Create a Cloudflare account and a scoped Workers deployment API token.
2. Add the secrets listed above in GitHub repository Settings → Secrets and variables → Actions.
3. Run **Deploy IGRIS market API** from Actions (or push a backend change).
4. Copy the Worker URL into `api-config.js` and push.
5. Select **PERSONAL MODE** in IGRIS. The app will ask for the separate personal access token. Public mode will remain gated until provider permission is confirmed.

## Voice
Speech recognition requires a supported browser, microphone permission and a foreground page. iOS does not guarantee background wake-word listening. Bluetooth audio routing is controlled by iOS.

## Risk
IGRIS is research software, not financial advice. Technical signals can fail. Verify prices and news with primary sources before making any decision.


## Expanded market snapshot coverage
The market API now merges the provider's top gainers, top losers, NSE most-active and BSE most-active endpoints into a de-duplicated searchable snapshot. This expands the displayed coverage beyond the trending lists alone. It is **not** a complete exchange security master, and technical history scanning remains limited to the configured candidate cap. A true full-universe daily scan needs an exchange-approved complete security master plus sufficient historical-data credits and execution capacity.

## Automatic updates and safe evolution
The dashboard refreshes its provider snapshot while open. Provider cache entries expire after five minutes. Code changes are validated and deployed through GitHub Actions. IGRIS does not rewrite or deploy its own source code without review; uncontrolled self-modification would risk corrupting the app or its data. Free provider credits, GitHub Actions quotas, hosting terms and exchange permissions can change, so lifetime availability cannot be guaranteed.
