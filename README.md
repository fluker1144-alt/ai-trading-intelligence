# IGRIS Trading Intelligence

Independent India-focused trading intelligence platform.

## Current status

- Responsive frontend dashboard committed in `index.html`.
- Automatic GitHub Pages deployment workflow added at `.github/workflows/deploy.yml`.
- Current dashboard is a frontend prototype with clearly marked unavailable live data.
- No broker credentials, live market feed, AI API, or order execution are configured.
- Real-money order execution is intentionally disabled.

## Deploy

1. Open **Settings → Pages** in this repository.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open **Actions** and check the **Deploy IGRIS to GitHub Pages** workflow.
4. When deployment succeeds, GitHub will show the site URL in the workflow deployment environment.

Future updates pushed to `main` will trigger deployment automatically.

## Safety and integrations

Never commit API keys, passwords, OTPs, access tokens, or broker secrets. Any future Groww or market-data integration must use an authorized provider and a secure server-side environment. Test with paper trading first. IGRIS does not guarantee returns and is not a substitute for independent risk assessment.
