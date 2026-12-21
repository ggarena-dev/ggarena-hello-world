import { getGgArenaToken } from "./ggarenaAuth";

export type AppMode = "local" | "external";

export interface RuntimeConfig {
  simulationMode: AppMode;
  gameId: string | null;
  apiBaseUrl: string | null;
  hasApiKey: boolean;
}

export interface ApiCallResult<T = unknown> {
  ok: boolean;
  status: number;
  upstream: {
    method: string;
    path: string;
    authMode: "Bearer JWT" | "X-API-Key" | "Local Mock";
  };
  requestBody?: Record<string, unknown>;
  idempotencyKey?: string;
  data: T;
  timestamp: string;
}

export async function fetchRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const data = (await res.json()) as Partial<RuntimeConfig>;
      return {
        simulationMode: data.simulationMode === "external" ? "external" : "local",
        gameId: data.gameId ?? null,
        apiBaseUrl: data.apiBaseUrl ?? null,
        hasApiKey: Boolean(data.hasApiKey),
      };
    }
  } catch {
    // Vite dev server without Wrangler — default to local mock mode
  }
  return {
    simulationMode: "local",
    gameId: null,
    apiBaseUrl: null,
    hasApiKey: false,
  };
}

// --- Stateful Local Mock Store (so `npm run dev` works out of the box) ---
const mockState = {
  mode: "simulation" as "simulation" | "sandbox" | "live",
  walletBalanceCents: 1000,
  walletCapCents: 2500,
  currentCycle: "round-1",
  lastMintedCycle: "round-1" as string | null,
  dailyLivePoolLimitCents: 5000,
  dailySandboxPoolLimitCents: 1000,
  simulationId: null as string | null,
  simulationRound: 0,
  simulationStatus: "NONE" as "NONE" | "ACTIVE" | "ENDED",
  idempotencyCache: new Map<string, unknown>(),
  tags: [
    { id: "tag_r1", name: "R01-NORTH", kind: "region" },
    { id: "tag_r2", name: "R02-SOUTH", kind: "region" },
    { id: "tag_c1", name: "FOOD", kind: "category" },
    { id: "tag_c2", name: "TOOLS", kind: "category" },
  ],
  recipients: [
    {
      id: "rec_101",
      name: "Recipient Alpha",
      regionTag: { id: "tag_r1", name: "R01-NORTH" },
      categoryTag: { id: "tag_c1", name: "FOOD" },
      cumulativeReceivedCents: 150,
    },
    {
      id: "rec_102",
      name: "Recipient Beta",
      regionTag: { id: "tag_r1", name: "R01-NORTH" },
      categoryTag: { id: "tag_c2", name: "TOOLS" },
      cumulativeReceivedCents: 300,
    },
    {
      id: "rec_103",
      name: "Recipient Gamma",
      regionTag: { id: "tag_r2", name: "R02-SOUTH" },
      categoryTag: { id: "tag_c1", name: "FOOD" },
      cumulativeReceivedCents: 0,
    },
  ],
  transfers: [] as Array<{
    id: string;
    recipientId: string;
    amountCents: number;
    currency: "USD";
    status: "PENDING" | "RESOLVED";
    createdAt: string;
  }>,
  responses: [] as Array<{
    id: string;
    transferId: string;
    recipientId: string;
    amountCents: number;
    useful: 0 | 1;
    deltaUtility: number;
    createdAt: string;
  }>,
  buckets: [
    {
      id: "bkt_n_food",
      regionTag: { id: "tag_r1", name: "R01-NORTH" },
      categoryTag: { id: "tag_c1", name: "FOOD" },
      k: 1.45,
      x0: 4.5,
      noiseSigma: 0.08,
      responseProb: 0.9,
      responseDecay: 0.05,
    },
    {
      id: "bkt_n_tools",
      regionTag: { id: "tag_r1", name: "R01-NORTH" },
      categoryTag: { id: "tag_c2", name: "TOOLS" },
      k: 0.95,
      x0: 7.25,
      noiseSigma: 0.16,
      responseProb: 0.78,
      responseDecay: 0.08,
    },
    {
      id: "bkt_s_food",
      regionTag: { id: "tag_r2", name: "R02-SOUTH" },
      categoryTag: { id: "tag_c1", name: "FOOD" },
      k: 1.8,
      x0: 3.1,
      noiseSigma: 0.05,
      responseProb: 0.94,
      responseDecay: 0.03,
    },
  ],
};

function handleLocalMock(
  method: string,
  subPath: string,
  body?: Record<string, unknown>,
  idempotencyKey?: string
): ApiCallResult {
  const now = new Date().toISOString();
  const gameId = "game_local_demo";
  const path = `/api/v1/game/${gameId}${subPath}`;
  const wrap = (status: number, data: unknown): ApiCallResult => ({
    ok: status >= 200 && status < 300,
    status,
    upstream: { method, path, authMode: "Local Mock" },
    requestBody: body,
    idempotencyKey,
    data,
    timestamp: now,
  });

  if (method === "GET" && subPath === "/status") {
    return wrap(200, {
      userId: "user_local_dev",
      gameId,
      effectiveAccessMode: mockState.mode,
      currency: "USD",
      dailyLivePoolLimitCents: mockState.dailyLivePoolLimitCents,
      dailySandboxPoolLimitCents: mockState.dailySandboxPoolLimitCents,
      remainingDailyLivePoolCents: "unlimited",
      scores: { simulation: mockState.responses.length * 10, sandbox: 0, live: 0 },
    });
  }

  if (method === "GET" && subPath === "/wallets/me") {
    return wrap(200, {
      currency: "USD",
      currentCycle: mockState.currentCycle,
      lastMintedCycle: mockState.lastMintedCycle,
      walletBalanceCents: mockState.walletBalanceCents,
      walletCapCents: mockState.walletCapCents,
      currentRoundMintCents: 500,
      cumulativeUtility: Number(
        mockState.responses.reduce((s, r) => s + r.deltaUtility, 0).toFixed(4)
      ),
      ledger: mockState.transfers.slice(0, 5).map((t) => ({
        transferId: t.id,
        amountDeltaCents: -t.amountCents,
        balanceAfterCents: mockState.walletBalanceCents,
      })),
    });
  }

  if (method === "GET" && subPath === "/tags") {
    return wrap(200, { data: mockState.tags });
  }

  if (method === "GET" && subPath === "/recipients") {
    return wrap(200, { data: mockState.recipients });
  }

  if (method === "GET" && subPath === "/transfers") {
    return wrap(200, { currency: "USD", data: mockState.transfers });
  }

  if (method === "GET" && subPath === "/responses") {
    return wrap(200, { currency: "USD", data: mockState.responses });
  }

  if (method === "POST" && subPath === "/transfers") {
    if (idempotencyKey && mockState.idempotencyCache.has(idempotencyKey)) {
      return wrap(200, {
        ...(mockState.idempotencyCache.get(idempotencyKey) as Record<string, unknown>),
        idempotentReplay: true,
      });
    }
    const amountCents = Number(body?.amountCents ?? 0);
    const recipientId = String(body?.recipientId ?? "");
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      return wrap(400, {
        error: "INVALID_AMOUNT",
        message: "amountCents must be a positive integer in USD cents.",
      });
    }
    if (amountCents > mockState.walletBalanceCents) {
      return wrap(400, {
        error: "INSUFFICIENT_BALANCE",
        message: `Wallet balance (${mockState.walletBalanceCents}¢) is less than ${amountCents}¢.`,
      });
    }
    const rec = mockState.recipients.find((r) => r.id === recipientId);
    if (!rec) {
      return wrap(404, { error: "RECIPIENT_NOT_FOUND", message: `Unknown recipientId: ${recipientId}` });
    }
    mockState.walletBalanceCents -= amountCents;
    rec.cumulativeReceivedCents += amountCents;
    const transfer = {
      id: `tx_${Math.random().toString(36).slice(2, 8)}`,
      recipientId: rec.id,
      amountCents,
      currency: "USD" as const,
      status: "PENDING" as const,
      createdAt: now,
    };
    mockState.transfers.unshift(transfer);
    const result = {
      transfer,
      currency: "USD",
      walletBalanceCents: mockState.walletBalanceCents,
    };
    if (idempotencyKey) {
      mockState.idempotencyCache.set(idempotencyKey, result);
    }
    return wrap(201, result);
  }

  if (method === "POST" && subPath === "/simulation/sessions") {
    mockState.simulationId = `sim_${Math.random().toString(36).slice(2, 8)}`;
    mockState.simulationRound = 1;
    mockState.simulationStatus = "ACTIVE";
    return wrap(201, {
      simulationId: mockState.simulationId,
      status: mockState.simulationStatus,
      currentRound: mockState.simulationRound,
      walletBalanceCents: mockState.walletBalanceCents,
      currency: "USD",
    });
  }

  if (method === "GET" && subPath.startsWith("/simulation/sessions/")) {
    return wrap(200, {
      simulationId: mockState.simulationId ?? subPath.split("/").pop(),
      status: mockState.simulationStatus,
      currentRound: mockState.simulationRound,
      walletBalanceCents: mockState.walletBalanceCents,
      currency: "USD",
    });
  }

  if (method === "POST" && subPath.endsWith("/advance")) {
    mockState.simulationRound += 1;
    mockState.currentCycle = `round-${mockState.simulationRound}`;
    let resolved = 0;
    for (const tx of mockState.transfers) {
      if (tx.status === "PENDING") {
        tx.status = "RESOLVED";
        resolved += 1;
        mockState.responses.unshift({
          id: `resp_${Math.random().toString(36).slice(2, 8)}`,
          transferId: tx.id,
          recipientId: tx.recipientId,
          amountCents: tx.amountCents,
          useful: 1,
          deltaUtility: Number((0.08 + Math.random() * 0.14).toFixed(4)),
          createdAt: now,
        });
      }
    }
    return wrap(200, {
      simulationId: mockState.simulationId,
      currentRound: mockState.simulationRound,
      resolvedTransfers: resolved,
      walletBalanceCents: mockState.walletBalanceCents,
      currency: "USD",
    });
  }

  if (method === "POST" && subPath.endsWith("/end")) {
    mockState.simulationStatus = "ENDED";
    return wrap(200, {
      simulationId: mockState.simulationId,
      status: "ENDED",
      finalRound: mockState.simulationRound,
    });
  }

  if (method === "POST" && subPath === "/wallets/mint") {
    const requestedAmountCents = Number(body?.amountCents ?? 0);
    const nextBalance = Math.min(
      mockState.walletCapCents,
      mockState.walletBalanceCents + requestedAmountCents
    );
    const mintedAmountCents = Math.max(0, nextBalance - mockState.walletBalanceCents);
    mockState.walletBalanceCents = nextBalance;
    mockState.lastMintedCycle = mockState.currentCycle;
    return wrap(200, {
      currency: "USD",
      requestedAmountCents,
      mintedAmountCents,
      walletCapCents: mockState.walletCapCents,
      balanceAfterCents: mockState.walletBalanceCents,
    });
  }

  if (method === "POST" && subPath === "/wallets/grants") {
    const amountCents = Number(body?.amountCents ?? 0);
    mockState.walletBalanceCents += amountCents;
    return wrap(200, {
      currency: "USD",
      amountCents,
      amountDeltaCents: amountCents,
      balanceAfterCents: mockState.walletBalanceCents,
      reason: body?.reason ?? "Developer grant",
    });
  }

  if (method === "GET" && subPath === "/sandbox/buckets") {
    return wrap(200, {
      sandboxId: "local_mock",
      sandboxLabel: "default",
      data: mockState.buckets,
    });
  }

  return wrap(404, { error: "NOT_FOUND", message: `No mock handler for ${method} ${subPath}` });
}

export async function callGgArenaApi<T = unknown>(
  mode: AppMode,
  options: {
    method: "GET" | "POST";
    subPath: string;
    body?: Record<string, unknown>;
    idempotencyKey?: string;
  }
): Promise<ApiCallResult<T>> {
  if (mode === "local") {
    return handleLocalMock(
      options.method,
      options.subPath,
      options.body,
      options.idempotencyKey
    ) as ApiCallResult<T>;
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  const token = getGgArenaToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`/api/ggarena${options.subPath}`, {
    method: options.method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await res.json()) as {
    ok?: boolean;
    status?: number;
    upstream?: {
      method: string;
      path: string;
      authMode: "Bearer JWT" | "X-API-Key";
    };
    data?: T;
  };

  return {
    ok: payload.ok ?? res.ok,
    status: payload.status ?? res.status,
    upstream: payload.upstream ?? {
      method: options.method,
      path: options.subPath,
      authMode: token ? "Bearer JWT" : "X-API-Key",
    },
    requestBody: options.body,
    idempotencyKey: options.idempotencyKey,
    data: (payload.data ?? payload) as T,
    timestamp: new Date().toISOString(),
  };
}
