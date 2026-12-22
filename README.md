Developers: Read through our [GAME_DEVELOPERS.md](./GAME_DEVELOPERS.md) walkthrough here.

# GG Arena API Starter & Live Console (`ggarena-hello-world`)

A minimal, instructive **React + TypeScript + Tailwind CSS + Cloudflare Workers** starter template that demonstrates every developer-queryable endpoint on the **GG Arena** platform.

Rather than a finished game, this repo is an interactive **API Walkthrough + Live API Inspector** designed to help you understand GG Arena's **Backend-First** integration model in minutes—and then replace `src/App.tsx` with your own game.

> **Important: Create a Game on GG Arena First**
>
> You can explore the UI offline immediately using `local` mock mode (`npm run dev`). To connect to a real GG Arena environment (`dev.ggarena.atavius.org` or `ggarena.atavius.org`), you must **create/register a game in the GG Arena Developer Dashboard** to obtain your **`GGARENA_GAME_ID`** and **`GGARENA_API_KEY`**.

---

## Architecture: Backend-First (`src/worker.ts`)

GG Arena embeds your app in an `<iframe>` and delivers a short-lived **Player Session JWT** (`postMessage` / `#ggarena_token`). Your frontend sends requests to your own Cloudflare Worker (`/api/ggarena/*`):

1. **Player-Scoped Endpoints** (`GET /status`, `GET /wallets/me`, `GET /tags`, `GET /recipients`, `POST /transfers`, `GET /transfers`, `GET /responses`, `/simulation/sessions/*`):
   - `src/worker.ts` forwards `Authorization: Bearer <jwt>` to GG Arena so GG Arena cryptographically verifies the player's JWT signature.
2. **Advanced · Backend-Only Endpoints** (`POST /wallets/mint`, `POST /wallets/grants`, `GET /sandbox/buckets`):
   - `src/worker.ts` verifies the player's JWT via `GET /status` and calls GG Arena using your secret `X-API-Key` header (kept strictly server-side).

### Monetary Convention (Integer USD Cents)
All GG Arena API requests and responses use **integer USD cents** (`amountCents`, `walletBalanceCents`, `dailyLivePoolLimitCents`, etc., e.g. `500` = `$5.00`) with `currency: "USD"`, formatted to `$X.XX` only at the UI edge.

---

## 1. Quick Start (Local Mock Mode)

Run the app immediately in the browser with stateful offline mocks (no GG Arena credentials required):

```bash
npm install
npm run dev
```

Open the local Vite URL printed in your terminal (e.g. `http://localhost:5173`) and click through every endpoint in the Live API Inspector.

---

## 2. Connecting to GG Arena (`external` Mode)

1. **Register a game** in the GG Arena Developer Dashboard to get your `GGARENA_GAME_ID` and `GGARENA_API_KEY`.
2. Copy the example env file and fill in your credentials:
   ```bash
   cp .dev.vars.example .dev.vars
   ```
   Set `SIMULATION_MODE = "external"`, `GGARENA_API_BASE_URL` (e.g. `https://dev.ggarena.atavius.org` or `http://localhost:8787`), `GGARENA_GAME_ID`, and `GGARENA_API_KEY`.
3. Build and start the Cloudflare Worker locally:
   ```bash
   npm run build
   npx wrangler dev --port 8788
   ```
4. Launch your game from GG Arena (`/play/<your-slug>`) or set `DEV_TARGET_USER_ID` in `.dev.vars` for localhost testing outside the iframe.

---

## 3. Deploying to Cloudflare Workers

1. Configure `name`, `GGARENA_GAME_ID`, and `GGARENA_API_BASE_URL` in `wrangler.toml`.
2. Verify `public/_headers` includes your GG Arena host(s) in `Content-Security-Policy: frame-ancestors ...`.
3. Store your API key as a Cloudflare Worker secret (never commit it to git):
   ```bash
   npx wrangler secret put GGARENA_API_KEY
   ```
4. Build and deploy:
   ```bash
   npm run build
   npx wrangler deploy
   ```

---

## Project Structure

- `src/worker.ts` — Backend-First Cloudflare Worker proxying `/api/ggarena/*` (forwarding Player JWTs and keeping `X-API-Key` server-side).
- `src/lib/ggarenaAuth.ts` — Captures and decodes the GG Arena iframe Player Session JWT (`postMessage` / `#ggarena_token`).
- `src/lib/apiClient.ts` — Switches between `local` mocks and `external` `/api/ggarena/*` calls.
- `src/App.tsx` — Interactive 5-step API Walkthrough, Advanced `X-API-Key` section (including `/sandbox/buckets` mathematical model), and Live API Inspector. Replace this file when you're ready to build your own game.
- `public/_headers` — Security headers including `frame-ancestors` for GG Arena iframe embedding.
