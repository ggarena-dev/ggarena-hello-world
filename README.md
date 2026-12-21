# GG Arena Hello World (Starter Template)

A minimal starter template for building games on the **GG Arena** platform using **React + TypeScript + Tailwind CSS** and **Cloudflare Workers**.

Use this repo to verify your GG Arena integration end-to-end, then customize the UI and Worker routes to build your own game.

## What This Template Demonstrates
- **Player Auth:** Reads the player's JWT passed by the GG Arena iframe (`#ggarena_token=...` or `GGARENA_INIT` `postMessage`) and displays their username.
- **Daily Spend Progress:** Fetches the player's wallet balance and transfers to display a vertical progress bar toward their daily spend goal.
- **Transfers & Responses:** Clicking **"Send it!"** picks a random amount (5%–20% of the daily pool, clamped on the final click), sends a transfer to a random recipient, checks for new recipient responses, prepends updates to the activity log, and opens a celebration video modal.
- **Integer USD Cents Convention:** All GG Arena API requests/responses and internal state use integer USD cents (`amountCents`, `walletBalanceCents`, `balanceAfterCents`, etc., e.g. `10000` for `$100.00`), formatted to `$X.XX` only when rendering UI text.
- **Local vs. External Modes:** Develop UI changes offline in `local` mode, or connect to GG Arena in `external` mode through the Cloudflare Worker proxy (keeping your API key strictly server-side).

---

## Prerequisites
- [Node.js](https://nodejs.org/) 18+
- A [Cloudflare](https://dash.cloudflare.com/) account and the [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/) (`npx wrangler`)
- A registered game on **GG Arena** (for your `GGARENA_GAME_ID` and developer `GGARENA_API_KEY`)

---

## 1. Quick Start (Local UI Mode)

To run the app immediately in the browser with mocked recipients and a `$100` mock pool (no GG Arena credentials required):

```bash
npm install
npm run dev
```

Open the local Vite URL printed in your terminal (e.g., `http://localhost:5173`).

---

## 2. Connecting to GG Arena Locally (`external` mode)

When running in `external` mode, the frontend calls your Cloudflare Worker (`/api/hello/*`), which proxies requests to the GG Arena API using the player's JWT and your server-side `GGARENA_API_KEY`.

### Essential Environment Variables

| Variable | Where to Set | Required | Description |
| --- | --- | --- | --- |
| `SIMULATION_MODE` | `wrangler.toml` / `.dev.vars` | Yes | `"external"` to connect to GG Arena, or `"local"` for offline browser mocks. |
| `GGARENA_API_BASE_URL` | `wrangler.toml` / `.dev.vars` | Yes (`external`) | Base URL of the GG Arena platform (e.g., `https://ggarena.atavius.org` or `http://localhost:8787`). |
| `GGARENA_GAME_ID` | `wrangler.toml` / `.dev.vars` | Yes (`external`) | Your game's ID from the GG Arena developer dashboard. |
| `GGARENA_API_KEY` | `.dev.vars` (local) / `wrangler secret` (prod) | Yes (`external`) | Your GG Arena developer API key. **Never commit this to git.** |
| `DEV_TARGET_USER_ID` | `.dev.vars` (local only) | No | Optional localhost-only user ID fallback for testing outside the GG Arena iframe. |

*(Note: Whether a player runs in **simulator**, **sandbox**, or **live** mode is controlled by their user permissions in GG Arena—no separate mode variable is needed here.)*

### Run Locally with Wrangler

1. Copy the example env file and fill in your `GGARENA_GAME_ID` and `GGARENA_API_KEY`:
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. Build the frontend bundle:
   ```bash
   npm run build
   ```
3. Start the Cloudflare Worker locally (use a port like `8788` so it doesn't collide if GG Arena is running locally on `8787`):
   ```bash
   npx wrangler dev --port 8788
   ```
4. Point your GG Arena game's local iframe URL to `http://localhost:8788` (or open it directly if you configured `DEV_TARGET_USER_ID` in `.dev.vars`).

---

## 3. Deploying to Cloudflare Workers

1. **Configure `wrangler.toml`:**
   - Set `name` to your Worker name.
   - Set `GGARENA_GAME_ID` and `GGARENA_API_BASE_URL` under `[vars]`.
   - Update `[[routes]]` with your custom domain (or remove `[[routes]]` to deploy to your default `*.workers.dev` URL).
2. **Allow iframe embedding:**
   - Verify `public/_headers` includes your GG Arena host in `Content-Security-Policy: frame-ancestors ...`.
3. **Authenticate Wrangler (first time only):**
   ```bash
   npx wrangler login
   ```
4. **Set your GG Arena API key as a Cloudflare Worker secret:**
   ```bash
   npx wrangler secret put GGARENA_API_KEY
   ```
5. **Build and deploy:**
   ```bash
   npm run build
   npx wrangler deploy
   ```

---

## Project Structure (Where to Customize)

- `src/App.tsx` — Main game UI (player header, vertical progress bar, **"Send it!"** button, activity/response log).
- `src/components/VideoModal.tsx` — Popup modal shown when **"Send it!"** is clicked.
- `src/lib/helloAdapter.ts` — Switches between `local` mocks and `external` `/api/hello/*` calls.
- `src/lib/ggarenaAuth.ts` — Extracts and stores the GG Arena player JWT and username.
- `src/worker.ts` — Cloudflare Worker serving static assets and `/api/config`, `/api/hello/init`, and `/api/hello/send`.
- `wrangler.toml` — Cloudflare Workers configuration and non-secret runtime vars.
- `public/_headers` — Security headers, including `frame-ancestors` for the GG Arena iframe.
