# Game Developer Onboarding Guide (`ggarena.atavius.org`)

This guide walks you through integrating an externally hosted single-page application (SPA) game into **ggarena** (`https://ggarena.atavius.org`), using `https://allocatorsim.atavius.org` as a concrete example.

---

## Overview: How ggarena Hosts Your Game (Backend-First Architecture)

ggarena does **not** require your game's source code to live in the ggarena repository. We recommend a **Backend-First** architecture (as demonstrated in `ggarena-hello-world`, using a lightweight backend such as a Cloudflare Worker alongside your SPA):

1. You host your SPA + lightweight backend on your own domain (e.g. `https://allocatorsim.atavius.org`).
2. Players launch your game from `https://ggarena.atavius.org/play/<your-slug>`, which embeds your SPA in a sandboxed `<iframe>`.
3. ggarena mints a short-lived (2-hour), game-scoped **Player Session JWT** (containing `sub`, `username`, `gameId`, `aud`, `iat`, `exp`) and delivers it to your SPA via `window.postMessage` (primary) and URL hash fragment `#ggarena_token=...` (fallback)—never in query strings or cross-domain cookies.
4. Your SPA sends requests to **your own game backend** (e.g. `/api/...` on your Cloudflare Worker) along with the Player Session JWT:
   - **Player-scoped endpoints** (`/status`, `/wallets/me`, `/tags`, `/recipients`, `/transfers`, `/responses`, `/simulation/sessions/*`): Your backend forwards `Authorization: Bearer <jwt>` to ggarena so ggarena cryptographically verifies the player's JWT signature.
   - **Server-only endpoints** (`/wallets/mint`, `/wallets/grants`, `/sandbox/buckets`): Your backend verifies the player's identity via `GET /status` (with `Bearer <jwt>`) and calls ggarena using your secret `X-API-Key` header + `targetUserId`.

> **Security rule:** Never embed a **Developer API Key (`X-API-Key`)** in your frontend/SPA code, and never blindly trust an unverified `userId` sent from the browser when making `X-API-Key` calls. Keep `GGARENA_API_KEY` strictly in server-side secrets (e.g. `wrangler secret put GGARENA_API_KEY`).
>
> *(Note: Pure static SPAs without custom server logic can still call player-scoped endpoints directly from the browser using `Authorization: Bearer <jwt>`, but Backend-First is the recommended production architecture.)*

### Environments

| Environment | Platform URL | Notes |
| :--- | :--- | :--- |
| **Production** | `https://ggarena.atavius.org` | Live player site and production D1 database. |
| **Staging (`dev`)** | `https://dev.ggarena.atavius.org` | Isolated staging Worker and D1 database (`ggarena-atavius-org-db-dev`). Game registrations, `gameId`s, and API keys are separate from production. |
| **Local** | `http://localhost:8787` | Local Wrangler dev server (`npm run dev`). |

---

## Monetary Conventions (Integer USD Cents)

GG Arena follows the **Stripe integer-cents convention** everywhere across API requests, responses, config, and D1 SQLite storage. There is no backward compatibility for legacy bare `amount` or `balance` fields.

### Rules for Game Code & UI
1. **Store and transmit integer USD cents everywhere** (`50` = `$0.50`, `100` = `$1.00`, `500` = `$5.00`, `1000` = `$10.00`). Never use floating-point dollars in state, calculations, or API payloads.
2. **Append `Cents` to every monetary identifier** (`amountCents`, `walletBalanceCents`, `walletCapCents`, `baseRoundMintCents`, `maxCycleMintCents`, `dailyLivePoolLimitCents`, `dailySandboxPoolLimitCents`). Never use bare `amount` or `balance` for money.
3. **Format/parse USD (`$X.XX`) only at the UI edges:**
   - Display: `(cents / 100).toFixed(2)` (e.g. `$5.00`).
   - Input: `Math.round(Number(input) * 100)` when reading user-entered dollar amounts.
4. **No ad-hoc conversions in API client layers:** Pass integer `*Cents` straight through to GG Arena endpoints and read `*Cents` + `currency: "USD"` back.

### API Endpoint `*Cents` Field Reference
| Endpoint | Request Fields | Response Monetary Fields (`currency: "USD"`) |
| :--- | :--- | :--- |
| `GET /status` | — | `dailyLivePoolLimitCents`, `dailySandboxPoolLimitCents`, `remainingDailyLivePoolCents` |
| `POST /transfer` | `amountCents` | `remainingDailyLivePoolCents`, `pointsAwarded.amountCents`, `diagnosticEcho.amountCents` |
| `GET /wallets/me` | — | `walletBalanceCents`, `walletCapCents`, `currentRoundMintCents`, ledger `amountDeltaCents`, `balanceAfterCents` |
| `POST /transfers` | `amountCents` (sandbox default step `50`, range `50`–`1000`) | `amountCents`, `walletBalanceCents` / `balanceAfterCents`, `remainingDailyLivePoolCents` / `remainingSandboxPoolCents` |
| `POST /wallets/mint` | `amountCents` | `requestedAmountCents`, `mintedAmountCents`, `walletCapCents`, `balanceAfterCents` |
| `POST /wallets/grants` | `amountCents` | `amountCents`, `amountDeltaCents`, `balanceAfterCents` |
| `GET /transfers`, `GET /responses`, `GET /recipients`, `GET /simulations/*` | — | `amountCents`, `cumulativeReceivedCents`, `xPrevCents`, `xNewCents`, `walletBalanceCents` |

---

## Step 1: Get a Developer Account & Register Your Game

1. Sign in to `https://ggarena.atavius.org` using Google, GitHub, or email/password.
2. Ask a ggarena **Admin** to:
   - Assign your account the `developer` role.
   - Register your game in the **Admin Dashboard → Game Registry** with:
     - **Name:** `Allocator Sim`
     - **Slug:** `allocator-sim` (your game will be playable at `https://ggarena.atavius.org/play/allocator-sim`)
     - **Artifact URL:** `https://allocatorsim.atavius.org/` (or `https://allocatorsim.atavius.org/index.html`)
     - **Owner Developer:** your account
3. Once registered:
   - Your game starts in **`draft`** status (visible and playable only by you and Admins).
   - The origin `https://allocatorsim.atavius.org` is automatically added to your game's CORS and `postMessage` allowlist.
   - Note your assigned **`gameId`** (e.g. `game_1a2b3c4d`) from your **Developer Dashboard**.

---

## Step 2: Configure Hosting Headers on `allocatorsim.atavius.org`

Because ggarena embeds your game inside an `<iframe>` on `https://ggarena.atavius.org`:

1. Serve `allocatorsim.atavius.org` over **HTTPS**.
2. Do **not** send `X-Frame-Options: DENY` or `X-Frame-Options: SAMEORIGIN`.
3. If you send a Content-Security-Policy header, allow ggarena (production, staging, and local dev as needed) as a frame ancestor:
   ```http
   Content-Security-Policy: frame-ancestors 'self' https://ggarena.atavius.org https://dev.ggarena.atavius.org http://localhost:8787 http://127.0.0.1:8787;
   ```
   (Remove `http://localhost:8787` and `http://127.0.0.1:8787` in production if you don't need local ggarena testing.)

---

## Step 3: Add the ggarena Client SDK to Your SPA

Copy either:
- `public/sdk/ggarena-client.js` (zero-dependency ES module for plain JS/HTML), or
- `public/sdk/ggarena-client.ts` (typed TypeScript source)

into your `allocatorsim.atavius.org` project.

> **Monetary Convention (Integer USD Cents):** All monetary fields in GG Arena API requests, responses, config, and D1 SQLite schema are **integer USD cents** (Stripe convention: `1000` = `$10.00`, `500` = `$5.00`, `50` = `$0.50`), with `currency: "USD"` included on monetary API responses. Admin & Developer Dashboard UI inputs/displays format and accept USD (`$X.XX`) and convert to/from integer cents at the edge.

### Initialize on Boot & Fetch Player Status

```js
import { ggarena } from './ggarena-client.js';

async function boot() {
  // 1. Acquire the short-lived Player Session JWT via postMessage or #ggarena_token
  await ggarena.init();

  // 2. Fetch the player's current mode, scores, and daily live pool status (in integer USD cents)
  const status = await ggarena.getStatus();

  console.log('Effective mode:', status.effectiveAccessMode); // 'simulation' | 'sandbox' | 'live'
  console.log('Currency:', status.currency); // 'USD'
  console.log('Daily live pool limit (cents):', status.dailyLivePoolLimitCents);
  console.log('Daily sandbox pool limit (cents):', status.dailySandboxPoolLimitCents);
  console.log('Remaining live pool (cents):', status.remainingDailyLivePoolCents); // number | 'unlimited'
  console.log('Scores:', status.scores); // { simulation, sandbox, live }

  // 3. Configure your game UI based on mode capabilities
  const canAdvanceManually = status.effectiveAccessMode === 'simulation';
  renderGame({ canAdvanceManually, status });
}

boot().catch((err) => {
  console.error('Failed to initialize ggarena session:', err);
});
```

### Submit a Transfer

```js
async function submitDonation(amountCents, roundNumber) {
  // Automatically attaches Authorization: Bearer <jwt> and a unique Idempotency-Key
  const result = await ggarena.transfer({
    amountCents, // positive integer USD cents (e.g. 500 = $5.00)
    action: 'allocate',
    meta: { round: roundNumber },
  });

  console.log('Currency:', result.currency); // 'USD'
  console.log('Remaining live pool (cents):', result.remainingDailyLivePoolCents);
  console.log('Points awarded:', result.pointsAwarded); // { mode, amountCents }
  console.log('Diagnostic echo:', result.diagnosticEcho); // { action, amountCents, meta }
}
```

---

## Step 4: Respect the Three Game Access Modes

Every `(player, game)` pair starts in `simulation` mode on first launch. Developers and Admins can promote or demote players at any time, and changes take effect immediately on the next API call (modes are never cached in the JWT).

| Mode | Manual Turn Advance | Daily Turn Cadence | Deducts Daily Live Pool | Points Bucket |
| :--- | :---: | :---: | :---: | :--- |
| **`simulation`** | Allowed | Disabled | No (`"unlimited"`) | `simulation` |
| **`sandbox`** | Disabled | Enforced | No (`"unlimited"`) | `sandbox` |
| **`live`** | Disabled | Enforced | Yes (resets `00:00 UTC`) | `live` |

> **Strict Mode Isolation & Pool Limits:** `live` and `sandbox` environments, pools, and data are completely separate—players are never silently downgraded from `live` to `sandbox`.
> - In **`live`** mode, transfers deduct from `game.dailyLivePoolLimitCents` (resets at `00:00 UTC`); exceeding it returns `429 DAILY_LIVE_POOL_EXHAUSTED`.
> - In **`sandbox`** mode, transfers deduct from `game.dailySandboxPoolLimitCents` (default `1000` = `$10.00`) in `sandbox_pool_usage` (resets whenever `npm run sandbox:advance` increments the round); exceeding it returns `429 SANDBOX_POOL_EXHAUSTED`.

### Pull / On-Demand Developer-Managed Minting (`sandbox` + `live`)

Games can either use `platform_default` minting (automatic `baseRoundMintCents` of `500` = `$5.00` in sandbox) or opt into `developer_managed` minting (configured per game in the Admin Dashboard, along with optional `maxCycleMintCents` and `walletCapCents` safety ceilings).

In `developer_managed` mode:
1. New player wallets start at `walletBalanceCents = 0` with `lastMintedCycle = null`, and `sandbox:advance` skips auto-minting.
2. When a player launches your game, your **game backend** reads the player's wallet state:
   ```http
   GET /api/v1/game/:gameId/wallets/me?targetUserId=<userId>
   X-API-Key: gga_live_...
   ```
   The response includes `currency: "USD"`, `currentCycle` (`round-<N>` in `sandbox`, `YYYY-MM-DD` UTC in `live`), `lastMintedCycle`, `walletBalanceCents`, `walletCapCents`, `currentRoundMintCents`, `cumulativeUtility`, and a flat `ledger` array with `amountDeltaCents` and `balanceAfterCents`.
3. If `lastMintedCycle !== currentCycle`, your game backend computes the mint amount (in integer USD cents) and calls the **Developer API Key-only** cycle-mint endpoint:
   ```http
   POST /api/v1/game/:gameId/wallets/mint
   X-API-Key: gga_live_...
   Idempotency-Key: mint-<userId>-<currentCycle>
   Content-Type: application/json

   {
     "targetUserId": "<userId>",
     "amountCents": 1000,
     "reason": "Daily cycle mint"
   }
   ```
   - Returns `currency: "USD"`, `requestedAmountCents`, `mintedAmountCents`, `walletCapCents`, and `balanceAfterCents`.
   - Enforces at most one mint per `(user, game, cycle)` (`409 ALREADY_MINTED_THIS_CYCLE` if already minted).
   - Enforces `maxCycleMintCents` (`422 MAX_CYCLE_MINT_EXCEEDED`) and `walletCapCents` (clamps balance to `walletCapCents`).
   - Returns `403 DEVELOPER_API_KEY_REQUIRED` if called with a player's browser `sessionToken`.

---

## Step 5: Test Locally and in `draft` Mode

### Local Testing (Without Embedding)
When running `allocatorsim` on `localhost`, you can pass a token manually to `ggarena.init(...)`:

```js
await ggarena.init({
  token: '<paste-player-jwt-for-local-dev>',
  gameId: 'game_1a2b3c4d',
  apiBaseUrl: 'http://localhost:8787/api/v1',
});
```

### Testing on the Staging (`dev`) Site (`https://dev.ggarena.atavius.org`)

Before promoting a game or API change to production, test end-to-end against the isolated staging environment:

1. Sign in to `https://dev.ggarena.atavius.org` and have an Admin register your game's staging/dev artifact URL (e.g. `https://dev.allocators.atavius.org/`).
2. Copy the staging **`gameId`** (and, if your game has a backend, generate a staging **`X-API-Key`**) from the staging Developer Dashboard—these are separate from production credentials.
3. Configure your game's dev environment to target `https://dev.ggarena.atavius.org` (e.g. `GGARENA_API_BASE_URL = "https://dev.ggarena.atavius.org"` in your game's `[env.dev.vars]` or `apiBaseUrl: 'https://dev.ggarena.atavius.org/api/v1'` in the Client SDK).
4. Ensure your game's hosting headers (`public/_headers` or equivalent) include `https://dev.ggarena.atavius.org` in `Content-Security-Policy: frame-ancestors` (Step 2), then deploy your dev build.
5. Launch from `https://dev.ggarena.atavius.org/play/<your-slug>` and verify in browser DevTools that auth, session, and API calls go to `dev.ggarena.atavius.org` with no CSP framing errors.

### Testing Inside ggarena (`draft` Mode)
1. Deploy your SPA to `https://allocatorsim.atavius.org`.
2. Open `https://ggarena.atavius.org/play/allocator-sim` while signed in as your developer account.
3. Verify:
   - The iframe loads cleanly with no `X-Frame-Options` or CSP errors.
   - `ggarena.init()` resolves and `GET /api/v1/game/:gameId/status` returns `200 OK`.
   - `ggarena.transfer(...)` returns `200 OK` and updates your scores in the **Developer Dashboard**.
4. In your **Developer Dashboard**, test promoting your own account from `simulation` → `sandbox` → `live`, then click **Refresh / Re-sync Session** on `/play/allocator-sim` (or simply call `ggarena.getStatus()` again) to confirm the mode updates immediately.
5. Use the **View as: `user`** dropdown in the top nav bar to preview the player gallery experience without losing your developer permissions.

---

## Step 6: Optional Server-to-Server API Keys

If `allocatorsim.atavius.org` also has a backend server that needs to call ggarena on behalf of players:

1. In your **Developer Dashboard**, click **Generate / Rotate API Key** for your game and copy the key (shown once).
2. Store it securely in your server's environment variables—never in client-side code.
3. Send it via `X-API-Key: <your-key>` and include `targetUserId`:
   - `GET /api/v1/game/:gameId/status?targetUserId=<userId>`
   - `POST /api/v1/game/:gameId/transfer` with `{ "amountCents": 1000, "action": "allocate", "targetUserId": "<userId>" }` (`1000` = `$10.00`) and an `Idempotency-Key` header.

---

## Step 7: Publish Your Game

When your testing is complete:

1. Ask a ggarena **Admin** to:
   - Set your game's **Daily Live Pool Limit** (entered as USD `$X.XX` in the Admin Dashboard, stored as integer `dailyLivePoolLimitCents`).
   - Transition your game's lifecycle status from `draft` → **`published`**.
2. Your game will immediately appear in the public **Game Gallery** for all authenticated ggarena users.

---

## Troubleshooting

| Symptom | Likely Cause & Fix |
| :--- | :--- |
| Blank iframe / refused to connect | `allocatorsim.atavius.org` is sending `X-Frame-Options: DENY/SAMEORIGIN` or a restrictive CSP `frame-ancestors`. Update headers per Step 2. |
| `403 CORS_ORIGIN_DENIED` | The request `Origin` does not match the registered `artifactUrl` origin. Ask an Admin to verify your registered URL. |
| `401 UNAUTHORIZED` | JWT expired (2h TTL) or used against a different `gameId`. Click **Refresh / Re-sync Session** in the `/play/:slug` bar to mint a fresh JWT. |
| `403 GAME_SUSPENDED` / `GAME_ARCHIVED` | Your game is currently `suspended` or `archived` and cannot accept play/transfer requests. Check status in the Developer Dashboard. |
| `400 INVALID_AMOUNT` | `amountCents` must be a positive integer in USD cents within configured bounds. |
| `400 MISSING_IDEMPOTENCY_KEY` | Every `POST /transfer` requires an `Idempotency-Key` header (handled automatically by `ggarena.transfer()`). |


## Advanced: Sandbox Bucket Parameters & Mathematical Model (Developer Backend Only)

> **Advanced Feature:** Most games do not need to read hidden bucket parameters. This endpoint is strictly for **Developer Backends (`X-API-Key`)** building custom difficulty curves, level progression, or oracle/benchmark scoring on top of the shared sandbox.

The shared sandbox uses a single `'default'` dataset (4 regions × 4 tags × 5 recipients = 16 buckets / 80 recipients), where each bucket has its own sampled `(k, x0, noiseSigma, responseProb, responseDecay)`.

Developer backends (authenticated with `X-API-Key`) can fetch these bucket-level parameters in **Sandbox** or **Simulation** mode:

```http
GET /api/v1/game/:gameId/sandbox/buckets
GET /api/v1/game/:gameId/simulation/sessions/:simulationId/buckets
X-API-Key: <developer_api_key>
```

> **Per-Bucket Simulation Overrides:** When creating a simulation session via `POST /api/v1/game/:gameId/simulation/sessions`, you may also pass an optional `bucketOverrides` array (`[{ tagNames: ["R01-NORTH", "FOOD"], noiseSigma, responseProb, responseDecay }]`) to assign custom friction tiers per bucket.

**Response (`200 OK`):**
```json
{
  "sandboxId": "7fd",
  "sandboxLabel": "default",
  "data": [
    {
      "id": "7fd_a1b2c3",
      "regionTag": { "id": "7fd_111111", "name": "R01-NORTH" },
      "categoryTag": { "id": "7fd_222222", "name": "FOOD" },
      "k": 1.42,
      "x0": 4.85,
      "noiseSigma": 0.08,
      "responseProb": 0.91,
      "responseDecay": 0.04
    }
  ]
}
```

### Underlying Mathematical Model

When a transfer of `amountCents` moves a recipient's cumulative funding from $x_{\text{prev}}$ to $x_{\text{new}}$ (measured in USD dollars, $x = \text{cents} / 100$):

1. **Logistic Utility Curve:**
   $$U(x) = \frac{L}{1 + e^{-k(x - x_0)}} \quad (\text{default } L = 1)$$
   - **`x0`** *(USD)*: Inflection point where marginal utility is steepest ($U(x_0) = L/2$). Funding below `x0` is under-funded; funding well past `x0` has diminishing returns.
   - **`k`**: Steepness / slope around `x0`. Higher `k` creates a sharper threshold between under-funded and saturated.
2. **Log-Odds Observation Noise:**
   - **`noiseSigma`**: Standard deviation of zero-mean Gaussian noise $\varepsilon \sim \mathcal{N}(0, \sigma^2)$ applied in log-odds space to $p = U(x_{\text{new}})$:
     $$p_{\text{noisy}} = \frac{p \cdot e^{\varepsilon}}{p \cdot e^{\varepsilon} + (1 - p)}$$
   - The binary `useful` outcome (`1` or `0`) is sampled with probability $p_{\text{noisy}}$. When `useful === 1`, `deltaUtility = max(0, U(x_new) - U(x_prev))`.
3. **Response Probability & Decay:**
   - **`responseProb`**: Base probability that a pending transfer resolves with a recipient response on a given cycle.
   - **`responseDecay`**: Multiplicative decay applied to `currentResponseProb` each silent cycle:
     $$p_{\text{next}} = p_{\text{curr}} \cdot (1 - \text{responseDecay})$$

### How Developers Leverage These Parameters
- **Curriculum / Level Progression:** Unlock buckets with lower `noiseSigma` and higher `responseProb` in early rounds, and introduce noisier or slower-responding buckets later.
- **Oracle / Efficiency Scoring:** Compute the theoretical maximum marginal utility $\Delta U$ across active buckets to grade a player's allocation strategy without exposing the raw parameters to the client.

- Returns `403 DEVELOPER_API_KEY_REQUIRED` if called with a player session JWT (`Authorization: Bearer <jwt>`).
- Does not require `?targetUserId=`.
- Passing an unknown `?sandboxLabel=` returns `400 INVALID_SANDBOX_LABEL`.
