export interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export type SimulationMode = "local" | "external";

export interface Env {
  ASSETS: Fetcher;
  SIMULATION_MODE?: SimulationMode;
  GGARENA_API_BASE_URL?: string;
  GGARENA_GAME_ID?: string;
  GGARENA_API_KEY?: string;
  DEV_TARGET_USER_ID?: string;
}

type CallerAuth =
  | { type: "player_jwt"; token: string }
  | { type: "dev_fallback"; targetUserId: string };

const DEFAULT_SIMULATOR_WALLET_CENTS = 10_000; // $100.00

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function isLocalhost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1"
  );
}

function resolveCallerAuth(
  request: Request,
  env: Env,
  url: URL
): CallerAuth | null {
  const authHeader = request.headers.get("Authorization")?.trim() ?? "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return { type: "player_jwt", token };
    }
  }

  if (
    (isLocalhost(url.hostname) || url.protocol === "http:") &&
    env.DEV_TARGET_USER_ID?.trim()
  ) {
    return {
      type: "dev_fallback",
      targetUserId: env.DEV_TARGET_USER_ID.trim(),
    };
  }

  return null;
}

function getRequiredExternalConfig(env: Env):
  | { ok: true; baseUrl: string; gameId: string; apiKey: string }
  | { ok: false; error: string } {
  if (env.SIMULATION_MODE !== "external") {
    return { ok: false, error: "External mode is not enabled" };
  }
  const baseUrl = env.GGARENA_API_BASE_URL?.trim().replace(/\/+$/, "");
  const gameId = env.GGARENA_GAME_ID?.trim();
  const apiKey = env.GGARENA_API_KEY?.trim();

  if (!baseUrl || !gameId || !apiKey) {
    return {
      ok: false,
      error:
        "Missing required GG Arena configuration (GGARENA_API_BASE_URL, GGARENA_GAME_ID, or GGARENA_API_KEY)",
    };
  }

  return { ok: true, baseUrl, gameId, apiKey };
}

function appendQuery(
  path: string,
  params: Record<string, string | undefined>
): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      sp.set(k, v);
    }
  }
  const qs = sp.toString();
  if (!qs) return path;
  return path.includes("?") ? `${path}&${qs}` : `${path}?${qs}`;
}

interface GgFetchOptions {
  method?: "GET" | "POST";
  auth: CallerAuth | { type: "developer_api_key" };
  idempotencyKey?: string;
  body?: Record<string, unknown>;
}

async function ggFetch<T = Record<string, unknown>>(
  cfg: { baseUrl: string; gameId: string; apiKey: string },
  path: string,
  opts: GgFetchOptions
): Promise<{ ok: boolean; status: number; data: T }> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (opts.auth.type === "player_jwt") {
    headers["Authorization"] = `Bearer ${opts.auth.token}`;
  } else {
    headers["X-API-Key"] = cfg.apiKey;
  }

  if (opts.idempotencyKey) {
    headers["Idempotency-Key"] = opts.idempotencyKey;
  }

  let bodyStr: string | undefined;
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyStr = JSON.stringify(opts.body);
  }

  const targetUrl = `${cfg.baseUrl}/api/v1/game/${encodeURIComponent(cfg.gameId)}${path}`;

  let res = await fetch(targetUrl, { method, headers, body: bodyStr });
  let text = await res.text();

  if (res.status === 503 && text.includes("Your worker restarted mid-request")) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    res = await fetch(targetUrl, { method, headers, body: bodyStr });
    text = await res.text();
  }

  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  return { ok: res.ok, status: res.status, data: data as T };
}

function isSameUtcDay(isoString: unknown): boolean {
  if (typeof isoString !== "string") return true;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return true;
  const now = new Date();
  return (
    date.getUTCFullYear() === now.getUTCFullYear() &&
    date.getUTCMonth() === now.getUTCMonth() &&
    date.getUTCDate() === now.getUTCDate()
  );
}

async function handleInit(
  request: Request,
  cfg: { baseUrl: string; gameId: string; apiKey: string },
  auth: CallerAuth
): Promise<Response> {
  let body: { simulationId?: unknown; reset?: unknown } = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text) as { simulationId?: unknown; reset?: unknown };
    }
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const targetUserId =
    auth.type === "dev_fallback" ? auth.targetUserId : undefined;
  let simulationId =
    typeof body.simulationId === "string" && body.simulationId.trim()
      ? body.simulationId.trim()
      : undefined;

  if (!simulationId || body.reset === true) {
    const idempotencyKey = crypto.randomUUID();
    const createBody: Record<string, unknown> = {
      tagGroups: [{ name: "GROUP", tags: ["ALL"] }],
      peoplePerBucket: 10,
      noiseSigma: 0.2,
      responseProb: 0.7,
      responseDecay: 0.9,
    };
    if (targetUserId) {
      createBody.targetUserId = targetUserId;
    }

    const sessionRes = await ggFetch<{
      simulationId: string;
      userId: string;
      walletBalanceCents?: number;
    }>(cfg, "/simulation/sessions", {
      method: "POST",
      auth,
      idempotencyKey,
      body: createBody,
    });

    if (!sessionRes.ok) {
      return jsonResponse(sessionRes.data, sessionRes.status);
    }

    simulationId = sessionRes.data.simulationId;

    // Fund starting wallet in simulator mode if empty
    if ((sessionRes.data.walletBalanceCents ?? 0) <= 0) {
      const grantRes = await ggFetch<{ balanceAfterCents: number }>(
        cfg,
        "/wallets/grants",
        {
          method: "POST",
          auth: { type: "developer_api_key" },
          idempotencyKey: `${idempotencyKey}-starting-wallet`,
          body: {
            targetUserId: sessionRes.data.userId,
            simulationId,
            amountCents: DEFAULT_SIMULATOR_WALLET_CENTS,
            reason: "starting_wallet",
          },
        }
      );

      if (!grantRes.ok) {
        return jsonResponse(grantRes.data, grantRes.status);
      }
    }
  }

  const simParam = simulationId;

  const [walletRes, transfersRes, responsesRes] = await Promise.all([
    ggFetch<{ walletBalanceCents?: number }>(
      cfg,
      appendQuery("/wallets/me", {
        simulationId: simParam,
        targetUserId,
        limit: "1",
      }),
      { method: "GET", auth }
    ),
    ggFetch<{ transfers?: Array<{ amountCents?: number; createdAt?: string }> }>(
      cfg,
      appendQuery("/transfers", {
        simulationId: simParam,
        targetUserId,
        limit: "100",
      }),
      { method: "GET", auth }
    ),
    ggFetch<{ responses?: unknown[] }>(
      cfg,
      appendQuery("/responses", {
        simulationId: simParam,
        targetUserId,
        limit: "100",
      }),
      { method: "GET", auth }
    ),
  ]);

  if (!walletRes.ok) return jsonResponse(walletRes.data, walletRes.status);
  if (!transfersRes.ok) return jsonResponse(transfersRes.data, transfersRes.status);
  if (!responsesRes.ok) return jsonResponse(responsesRes.data, responsesRes.status);

  const transfers = Array.isArray(transfersRes.data.transfers)
    ? transfersRes.data.transfers
    : [];
  const spentCents = transfers.reduce((sum, t) => {
    const include = Boolean(simParam) || isSameUtcDay(t.createdAt);
    const amtCents =
      typeof t.amountCents === "number" && Number.isFinite(t.amountCents)
        ? t.amountCents
        : 0;
    return include ? sum + amtCents : sum;
  }, 0);

  const remainingCents = Math.max(
    0,
    Math.round(walletRes.data.walletBalanceCents ?? 0)
  );
  const dailyGoalCents = spentCents + remainingCents;

  return jsonResponse({
    simulationId: simParam ?? null,
    dailyGoalCents,
    spentCents,
    remainingCents,
    responses: Array.isArray(responsesRes.data.responses)
      ? responsesRes.data.responses
      : [],
  });
}

async function handleSend(
  request: Request,
  cfg: { baseUrl: string; gameId: string; apiKey: string },
  auth: CallerAuth
): Promise<Response> {
  let body: { simulationId?: unknown; amountCents?: unknown };
  try {
    body = (await request.json()) as {
      simulationId?: unknown;
      amountCents?: unknown;
    };
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const amountCents =
    typeof body.amountCents === "number" && Number.isFinite(body.amountCents)
      ? Math.round(body.amountCents)
      : 0;
  if (amountCents <= 0) {
    return jsonResponse({ error: "amountCents must be a positive integer" }, 400);
  }

  const targetUserId =
    auth.type === "dev_fallback" ? auth.targetUserId : undefined;
  const simParam =
    typeof body.simulationId === "string" && body.simulationId.trim()
      ? body.simulationId.trim()
      : undefined;

  // 1. Fetch recipients with no tag or tag-group constraints
  const recipientsRes = await ggFetch<{
    recipients?: Array<{ id: string; name?: string; displayName?: string }>;
  }>(
    cfg,
    appendQuery("/recipients", {
      simulationId: simParam,
      targetUserId,
      limit: "100",
    }),
    { method: "GET", auth }
  );

  if (!recipientsRes.ok) {
    return jsonResponse(recipientsRes.data, recipientsRes.status);
  }

  const recipients = Array.isArray(recipientsRes.data.recipients)
    ? recipientsRes.data.recipients
    : [];
  if (recipients.length === 0) {
    return jsonResponse({ error: "No recipients available" }, 404);
  }

  const recipient = recipients[Math.floor(Math.random() * recipients.length)];
  const idempotencyKey =
    request.headers.get("Idempotency-Key")?.trim() || crypto.randomUUID();

  // 2. Send transfer
  const transferPayload: Record<string, unknown> = {
    recipientId: recipient.id,
    amountCents,
  };
  if (simParam) transferPayload.simulationId = simParam;
  if (targetUserId) transferPayload.targetUserId = targetUserId;

  const transferRes = await ggFetch<Record<string, unknown>>(cfg, "/transfers", {
    method: "POST",
    auth,
    idempotencyKey,
    body: transferPayload,
  });

  if (!transferRes.ok) {
    return jsonResponse(transferRes.data, transferRes.status);
  }

  // 3. Auto-advance simulation session so responses can arrive
  if (simParam) {
    const advanceBody: Record<string, unknown> = {};
    if (targetUserId) advanceBody.targetUserId = targetUserId;

    await ggFetch(
      cfg,
      `/simulation/sessions/${encodeURIComponent(simParam)}/advance`,
      {
        method: "POST",
        auth,
        idempotencyKey: `${idempotencyKey}-advance`,
        body: advanceBody,
      }
    );
  }

  // 4. Fetch updated wallet balance and responses
  const [walletRes, responsesRes] = await Promise.all([
    ggFetch<{ walletBalanceCents?: number }>(
      cfg,
      appendQuery("/wallets/me", {
        simulationId: simParam,
        targetUserId,
        limit: "1",
      }),
      { method: "GET", auth }
    ),
    ggFetch<{ responses?: unknown[] }>(
      cfg,
      appendQuery("/responses", {
        simulationId: simParam,
        targetUserId,
        limit: "100",
      }),
      { method: "GET", auth }
    ),
  ]);

  return jsonResponse({
    recipient: {
      id: recipient.id,
      name: recipient.displayName ?? recipient.name ?? recipient.id,
    },
    amountCents,
    transfer: transferRes.data,
    remainingCents: walletRes.ok
      ? Math.max(0, Math.round(walletRes.data.walletBalanceCents ?? 0))
      : null,
    responses:
      responsesRes.ok && Array.isArray(responsesRes.data.responses)
        ? responsesRes.data.responses
        : [],
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/api/config" && request.method === "GET") {
      const simulationMode: SimulationMode =
        env.SIMULATION_MODE === "external" ? "external" : "local";
      return jsonResponse({ simulationMode });
    }

    if (pathname.startsWith("/api/hello/")) {
      const cfg = getRequiredExternalConfig(env);
      if (!cfg.ok) {
        return jsonResponse({ error: cfg.error }, 400);
      }

      const auth = resolveCallerAuth(request, env, url);
      if (!auth) {
        return jsonResponse(
          { error: "Missing GG Arena player session token", code: "UNAUTHORIZED" },
          401
        );
      }

      if (pathname === "/api/hello/init" && request.method === "POST") {
        return handleInit(request, cfg, auth);
      }

      if (pathname === "/api/hello/send" && request.method === "POST") {
        return handleSend(request, cfg, auth);
      }

      return jsonResponse({ error: "Not found" }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
