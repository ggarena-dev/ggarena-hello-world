const TOKEN_STORAGE_KEY = "ggarena-hello-token";

const IS_DEV_LOGGING =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.protocol === "http:");

let currentToken: string | null = null;
let currentUsername: string | null = null;
let currentUserInfo: Record<string, unknown> | null = null;
let initialized = false;

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "="
    );
    const json = atob(padded);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractUsernameFromToken(token: string): string | null {
  const payload = decodeJwtPayload(token);
  if (!payload) return null;
  for (const key of [
    "username",
    "preferred_username",
    "displayName",
    "display_name",
    "name",
    "nickname",
    "email",
  ] as const) {
    const val = payload[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

export function getGgArenaPlayerInfo(): {
  username: string | null;
  initUser: Record<string, unknown> | null;
  jwtPayload: Record<string, unknown> | null;
} {
  if (!initialized) {
    initGgArenaAuth();
  }
  const jwtPayload = currentToken ? decodeJwtPayload(currentToken) : null;
  return {
    username: getGgArenaUsername(),
    initUser: currentUserInfo,
    jwtPayload,
  };
}

function readTokenFromHash(): string | null {
  try {
    const hash = window.location.hash;
    if (!hash || !hash.includes("ggarena_token=")) return null;
    const params = new URLSearchParams(hash.replace(/^#/, ""));
    const token = params.get("ggarena_token")?.trim() || null;
    if (token) {
      params.delete("ggarena_token");
      const remaining = params.toString();
      const nextUrl =
        window.location.pathname +
        window.location.search +
        (remaining ? `#${remaining}` : "");
      window.history.replaceState(null, "", nextUrl);
    }
    return token;
  } catch {
    return null;
  }
}

function saveToken(token: string): void {
  currentToken = token;
  try {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors in restricted iframes
  }
}

function loadStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY)?.trim() || null;
  } catch {
    return null;
  }
}

export function initGgArenaAuth(): void {
  if (initialized) return;
  initialized = true;

  const hashToken = readTokenFromHash();
  if (hashToken) {
    saveToken(hashToken);
  } else {
    const stored = loadStoredToken();
    if (stored) {
      currentToken = stored;
    }
  }

  window.addEventListener("message", (event: MessageEvent) => {
    const data = event.data;
    if (
      data &&
      typeof data === "object" &&
      (data as { type?: unknown }).type === "GGARENA_INIT"
    ) {
      const token = (data as { token?: unknown }).token;
      if (typeof token === "string" && token.trim()) {
        saveToken(token.trim());
      }
      const userObj = (data as { user?: Record<string, unknown> }).user;
      if (userObj && typeof userObj === "object") {
        currentUserInfo = userObj;
      }
      const directName =
        (data as { username?: unknown }).username ??
        (data as { name?: unknown }).name ??
        userObj?.username ??
        userObj?.name ??
        userObj?.email;
      if (typeof directName === "string" && directName.trim()) {
        currentUsername = directName.trim();
      }
      if (IS_DEV_LOGGING) {
        console.log("[hello:auth] GGARENA_INIT player info", {
          username: currentUsername,
          initUser: currentUserInfo,
          jwtPayload: currentToken ? decodeJwtPayload(currentToken) : null,
        });
      }
    }
  });

  if (IS_DEV_LOGGING) {
    console.log("[hello:auth] Initialized player info", {
      username: getGgArenaUsername(),
      initUser: currentUserInfo,
      jwtPayload: currentToken ? decodeJwtPayload(currentToken) : null,
    });
  }
}

export function getGgArenaToken(): string | null {
  if (!initialized) {
    initGgArenaAuth();
  }
  return currentToken;
}

export function getGgArenaUsername(): string | null {
  if (!initialized) {
    initGgArenaAuth();
  }
  if (currentUsername) return currentUsername;
  if (currentToken) {
    return extractUsernameFromToken(currentToken);
  }
  return null;
}
