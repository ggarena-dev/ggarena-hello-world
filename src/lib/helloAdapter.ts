import { getGgArenaToken } from "./ggarenaAuth";

export type SimulationMode = "local" | "external";

export interface AppConfig {
  simulationMode: SimulationMode;
}

export interface RecipientResponseItem {
  id: string;
  recipientId?: string;
  amountCents?: number;
  useful?: number;
  message?: string;
  createdAt?: string;
}

export interface InitResult {
  simulationId: string | null;
  dailyGoalCents: number;
  spentCents: number;
  remainingCents: number;
  responses: RecipientResponseItem[];
}

export interface SendResult {
  recipientName: string;
  amountCents: number;
  remainingCents: number;
  responses: RecipientResponseItem[];
}

const DEFAULT_LOCAL_DAILY_GOAL_CENTS = 10_000; // $100.00
const SIM_ID_STORAGE_KEY = "ggarena-hello-sim-id";

const LOCAL_RECIPIENTS = [
  "Amina K.",
  "Daniel O.",
  "Grace M.",
  "Samuel T.",
  "Fatima B.",
  "Joseph N.",
];

const LOCAL_RESPONSE_MESSAGES = [
  "Thank you! This helped cover groceries today.",
  "Received — much appreciated!",
  "Grateful for the support!",
  "Got it! Putting this toward school supplies.",
];

interface LocalState {
  dailyGoalCents: number;
  spentCents: number;
  transfers: Array<{ id: string; recipientName: string; amountCents: number }>;
  responses: RecipientResponseItem[];
}

let localState: LocalState = {
  dailyGoalCents: DEFAULT_LOCAL_DAILY_GOAL_CENTS,
  spentCents: 0,
  transfers: [],
  responses: [],
};

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const token = getGgArenaToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchAppConfig(): Promise<AppConfig> {
  try {
    const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const data = (await res.json()) as Partial<AppConfig>;
      return {
        simulationMode: data.simulationMode === "external" ? "external" : "local",
      };
    }
  } catch {
    // Fallback to local mode when running pure Vite dev server without Worker
  }
  return { simulationMode: "local" };
}

export async function initGame(
  config: AppConfig,
  opts: { reset?: boolean } = {}
): Promise<InitResult> {
  if (config.simulationMode === "local") {
    if (opts.reset) {
      localState = {
        dailyGoalCents: DEFAULT_LOCAL_DAILY_GOAL_CENTS,
        spentCents: 0,
        transfers: [],
        responses: [],
      };
    }
    return {
      simulationId: null,
      dailyGoalCents: localState.dailyGoalCents,
      spentCents: localState.spentCents,
      remainingCents: Math.max(0, localState.dailyGoalCents - localState.spentCents),
      responses: [...localState.responses],
    };
  }

  let storedSimId: string | null = null;
  if (!opts.reset) {
    try {
      storedSimId = window.sessionStorage.getItem(SIM_ID_STORAGE_KEY);
    } catch {
      // Ignore storage errors in restricted iframes
    }
  }

  const res = await fetch("/api/hello/init", {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      simulationId: storedSimId,
      reset: opts.reset === true,
    }),
  });

  const data = (await res.json()) as Partial<InitResult> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Failed to initialize (${res.status})`);
  }

  if (data.simulationId) {
    try {
      window.sessionStorage.setItem(SIM_ID_STORAGE_KEY, data.simulationId);
    } catch {
      // Ignore storage errors
    }
  }

  return {
    simulationId: data.simulationId ?? null,
    dailyGoalCents: data.dailyGoalCents ?? 0,
    spentCents: data.spentCents ?? 0,
    remainingCents: data.remainingCents ?? 0,
    responses: Array.isArray(data.responses) ? data.responses : [],
  };
}

export function pickRandomSendAmountCents(
  dailyGoalCents: number,
  remainingCents: number
): number {
  if (remainingCents <= 0 || dailyGoalCents <= 0) return 0;
  const minPct = 0.05;
  const maxPct = 0.2;
  const pct = minPct + Math.random() * (maxPct - minPct);
  const rawCents = Math.max(1, Math.round(dailyGoalCents * pct));
  return Math.min(rawCents, remainingCents);
}

export async function sendRandomTransfer(
  config: AppConfig,
  simulationId: string | null,
  amountCents: number
): Promise<SendResult> {
  if (config.simulationMode === "local") {
    const recipientName =
      LOCAL_RECIPIENTS[Math.floor(Math.random() * LOCAL_RECIPIENTS.length)];
    const transferId = `local-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    // Simulate a response from a previous transfer ~60% of the time
    if (localState.transfers.length > 0 && Math.random() < 0.6) {
      const prev =
        localState.transfers[
          Math.floor(Math.random() * localState.transfers.length)
        ];
      const respId = `local-resp-${prev.id}`;
      if (!localState.responses.some((r) => r.id === respId)) {
        const message =
          LOCAL_RESPONSE_MESSAGES[
            Math.floor(Math.random() * LOCAL_RESPONSE_MESSAGES.length)
          ];
        localState.responses.push({
          id: respId,
          recipientId: prev.recipientName,
          amountCents: prev.amountCents,
          useful: 1,
          message,
          createdAt: new Date().toISOString(),
        });
      }
    }

    localState.transfers.push({ id: transferId, recipientName, amountCents });
    localState.spentCents = Math.min(
      localState.dailyGoalCents,
      localState.spentCents + amountCents
    );

    return {
      recipientName,
      amountCents,
      remainingCents: Math.max(0, localState.dailyGoalCents - localState.spentCents),
      responses: [...localState.responses],
    };
  }

  const res = await fetch("/api/hello/send", {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      simulationId,
      amountCents,
    }),
  });

  const data = (await res.json()) as {
    recipient?: { id?: string; name?: string };
    amountCents?: number;
    remainingCents?: number | null;
    responses?: RecipientResponseItem[];
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || `Transfer failed (${res.status})`);
  }

  return {
    recipientName: data.recipient?.name || data.recipient?.id || "Recipient",
    amountCents: data.amountCents ?? amountCents,
    remainingCents:
      typeof data.remainingCents === "number" ? data.remainingCents : 0,
    responses: Array.isArray(data.responses) ? data.responses : [],
  };
}
