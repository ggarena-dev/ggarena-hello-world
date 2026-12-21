interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  SIMULATION_MODE?: string;
  GGARENA_API_BASE_URL?: string;
  GGARENA_GAME_ID?: string;
  GGARENA_API_KEY?: string;
  DEV_TARGET_USER_ID?: string;
  LOG_LEVEL?: string;
}

type AuthMode = "Bearer JWT" | "X-API-Key";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function getBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("Authorization")?.trim() || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    return token || null;
  }
  return null;
}

function isLocalHost(request: Request): boolean {
  const hostname = new URL(request.url).hostname;
  return hostname === "localhost" || hostname === "127.0.0.1";
}

async function callUpstream(
  env: Env,
  options: {
    method: string;
    upstreamPath: string;
    authMode: AuthMode;
    bearerToken?: string | null;
    idempotencyKey?: string | null;
    body?: Record<string, unknown>;
    query?: Record<string, string | undefined>;
  }
): Promise<Response> {
  const baseUrl = (env.GGARENA_API_BASE_URL || "").replace(/\/+$/, "");
  const gameId = (env.GGARENA_GAME_ID || "").trim();

  if (!baseUrl || !gameId) {
    return jsonResponse(
      {
        ok: false,
        status: 500,
        upstream: {
          method: options.method,
          path: options.upstreamPath,
          authMode: options.authMode,
        },
        data: {
          error: "MISSING_CONFIG",
          message:
            "Set GGARENA_API_BASE_URL and GGARENA_GAME_ID in wrangler.toml or .dev.vars. Create a game in the GG Arena Developer Dashboard to obtain your game ID and API key.",
        },
      },
      500
    );
  }

  const fullPath = `/api/v1/game/${encodeURIComponent(gameId)}${options.upstreamPath}`;
  const url = new URL(`${baseUrl}${fullPath}`);
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== "") {
        url.searchParams.set(k, v);
      }
    }
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.authMode === "Bearer JWT") {
    if (!options.bearerToken) {
      return jsonResponse(
        {
          ok: false,
          status: 401,
          upstream: {
            method: options.method,
            path: fullPath,
            authMode: options.authMode,
          },
          data: {
            error: "MISSING_PLAYER_JWT",
            message:
              "No Player Session JWT found. Launch inside GG Arena (/play/<slug>) or set DEV_TARGET_USER_ID in .dev.vars for local testing.",
          },
        },
        401
      );
    }
    headers["Authorization"] = `Bearer ${options.bearerToken}`;
  } else {
    const apiKey = (env.GGARENA_API_KEY || "").trim();
    if (!apiKey) {
      return jsonResponse(
        {
          ok: false,
          status: 500,
          upstream: {
            method: options.method,
            path: fullPath,
            authMode: options.authMode,
          },
          data: {
            error: "MISSING_API_KEY",
            message:
              "Set GGARENA_API_KEY via .dev.vars (local) or `wrangler secret put GGARENA_API_KEY` (prod).",
          },
        },
        500
      );
    }
    headers["X-API-Key"] = apiKey;
  }

  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyStr = JSON.stringify(options.body);
  }

  const upstreamRes = await fetch(url.toString(), {
    method: options.method,
    headers,
    body: bodyStr,
  });

  const text = await upstreamRes.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }

  return jsonResponse(
    {
      ok: upstreamRes.ok,
      status: upstreamRes.status,
      upstream: {
        method: options.method,
        path: `${fullPath}${url.search}`,
        authMode: options.authMode,
      },
      data: parsed,
    },
    upstreamRes.status
  );
}

/**
 * Verifies the player's JWT by calling GET /status on GG Arena with Bearer <jwt>,
 * returning the verified userId. On localhost without a JWT, falls back to DEV_TARGET_USER_ID.
 */
async function resolveVerifiedTargetUserId(
  request: Request,
  env: Env
): Promise<{ userId: string | null; errorResponse?: Response }> {
  const bearerToken = getBearerToken(request);
  if (bearerToken) {
    const baseUrl = (env.GGARENA_API_BASE_URL || "").replace(/\/+$/, "");
    const gameId = (env.GGARENA_GAME_ID || "").trim();
    if (!baseUrl || !gameId) {
      return { userId: null };
    }
    const res = await fetch(
      `${baseUrl}/api/v1/game/${encodeURIComponent(gameId)}/status`,
      {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${bearerToken}`,
        },
      }
    );
    if (!res.ok) {
      const text = await res.text();
      return {
        userId: null,
        errorResponse: jsonResponse(
          {
            ok: false,
            status: res.status,
            upstream: {
              method: "GET",
              path: `/api/v1/game/${gameId}/status`,
              authMode: "Bearer JWT",
            },
            data: { error: "JWT_VERIFICATION_FAILED", detail: text },
          },
          res.status
        ),
      };
    }
    const payload = (await res.json()) as { userId?: string };
    return { userId: payload.userId || null };
  }

  if (isLocalHost(request) && env.DEV_TARGET_USER_ID?.trim()) {
    return { userId: env.DEV_TARGET_USER_ID.trim() };
  }

  return { userId: null };
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = (await request.json()) as Record<string, unknown>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      const mode = (env.SIMULATION_MODE || "local").toLowerCase();

      if (path === "/api/config" && request.method === "GET") {
        return jsonResponse({
          simulationMode: mode === "external" ? "external" : "local",
          gameId: env.GGARENA_GAME_ID || null,
          apiBaseUrl: env.GGARENA_API_BASE_URL || null,
          hasApiKey: Boolean(env.GGARENA_API_KEY?.trim()),
        });
      }

      if (path.startsWith("/api/ggarena/")) {
        const subPath = path.slice("/api/ggarena".length);
        const bearerToken = getBearerToken(request);
        const devUserId = isLocalHost(request)
          ? env.DEV_TARGET_USER_ID?.trim() || null
          : null;
        const idempotencyKey =
          request.headers.get("Idempotency-Key")?.trim() || null;

        // Server-Only (X-API-Key) endpoints
        if (subPath === "/sandbox/buckets" && request.method === "GET") {
          return callUpstream(env, {
            method: "GET",
            upstreamPath: "/sandbox/buckets",
            authMode: "X-API-Key",
          });
        }

        if (
          (subPath === "/wallets/mint" || subPath === "/wallets/grants") &&
          request.method === "POST"
        ) {
          const { userId, errorResponse } = await resolveVerifiedTargetUserId(
            request,
            env
          );
          if (errorResponse) return errorResponse;
          const body = await readJsonBody(request);
          if (userId && !body.targetUserId) {
            body.targetUserId = userId;
          }
          return callUpstream(env, {
            method: "POST",
            upstreamPath: subPath,
            authMode: "X-API-Key",
            idempotencyKey: idempotencyKey || crypto.randomUUID(),
            body,
          });
        }

        // Player-scoped endpoints: forward Bearer JWT (or fallback to X-API-Key + DEV_TARGET_USER_ID on localhost)
        const useJwt = Boolean(bearerToken);
        const authMode: AuthMode = useJwt ? "Bearer JWT" : "X-API-Key";
        const query: Record<string, string | undefined> = {};
        url.searchParams.forEach((v, k) => {
          query[k] = v;
        });
        if (!useJwt && devUserId && request.method === "GET") {
          query.targetUserId = devUserId;
        }

        let body: Record<string, unknown> | undefined;
        if (request.method === "POST") {
          body = await readJsonBody(request);
          if (!useJwt && devUserId && !body.targetUserId) {
            body.targetUserId = devUserId;
          }
        }

        // Allowlist of player-scoped developer-queryable endpoints
        const allowedGet =
          subPath === "/status" ||
          subPath === "/wallets/me" ||
          subPath === "/tags" ||
          subPath === "/recipients" ||
          subPath === "/transfers" ||
          subPath === "/responses" ||
          /^\/simulation\/sessions\/[^/]+$/.test(subPath);

        const allowedPost =
          subPath === "/transfers" ||
          subPath === "/simulation/sessions" ||
          /^\/simulation\/sessions\/[^/]+\/(advance|end)$/.test(subPath);

        if (
          (request.method === "GET" && allowedGet) ||
          (request.method === "POST" && allowedPost)
        ) {
          return callUpstream(env, {
            method: request.method,
            upstreamPath: subPath,
            authMode,
            bearerToken,
            idempotencyKey:
              request.method === "POST"
                ? idempotencyKey || crypto.randomUUID()
                : null,
            query,
            body,
          });
        }

        return jsonResponse(
          { error: "NOT_FOUND", message: `Unknown API route: ${subPath}` },
          404
        );
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error("[worker] Unhandled error:", err);
      return jsonResponse(
        {
          ok: false,
          status: 500,
          data: {
            error: "INTERNAL_ERROR",
            message: err instanceof Error ? err.message : String(err),
          },
        },
        500
      );
    }
  },
};
