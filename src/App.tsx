import { useEffect, useRef, useState } from "react";
import { VideoModal } from "./components/VideoModal";
import {
  getGgArenaUsername,
  initGgArenaAuth,
} from "./lib/ggarenaAuth";
import {
  fetchAppConfig,
  initGame,
  pickRandomSendAmountCents,
  sendRandomTransfer,
  type AppConfig,
  type RecipientResponseItem,
} from "./lib/helloAdapter";

interface LogEntry {
  id: string;
  kind: "transfer" | "response";
  text: string;
  timestamp: string;
}

function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatResponseText(resp: RecipientResponseItem): string {
  const who = resp.recipientId || "A recipient";
  if (resp.message) {
    return `${who} replied: "${resp.message}"`;
  }
  const amtPart =
    typeof resp.amountCents === "number"
      ? ` (${formatUsd(resp.amountCents)})`
      : "";
  const usefulPart =
    resp.useful === 1
      ? " — marked useful!"
      : resp.useful === 0
      ? " — marked not useful."
      : " — responded!";
  return `${who}${amtPart}${usefulPart}`;
}

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [simulationId, setSimulationId] = useState<string | null>(null);
  const [dailyGoalCents, setDailyGoalCents] = useState(0);
  const [spentCents, setSpentCents] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const seenResponseIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    initGgArenaAuth();
    setUsername(getGgArenaUsername());

    // Re-check username if GGARENA_INIT postMessage arrives shortly after mount
    const onMessage = () => {
      const nextName = getGgArenaUsername();
      if (nextName) setUsername(nextName);
    };
    window.addEventListener("message", onMessage);

    let cancelled = false;
    (async () => {
      try {
        const cfg = await fetchAppConfig();
        if (cancelled) return;
        setConfig(cfg);

        const init = await initGame(cfg);
        if (cancelled) return;

        setSimulationId(init.simulationId);
        setDailyGoalCents(init.dailyGoalCents);
        setSpentCents(init.spentCents);
        seenResponseIdsRef.current = new Set(init.responses.map((r) => r.id));
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      window.removeEventListener("message", onMessage);
    };
  }, []);

  const remainingCents = Math.max(0, dailyGoalCents - spentCents);
  const isComplete = !loading && dailyGoalCents > 0 && remainingCents === 0;
  const progressPercent =
    dailyGoalCents > 0
      ? Math.min(100, (spentCents / dailyGoalCents) * 100)
      : 0;

  const canReset =
    config?.simulationMode === "local" || Boolean(simulationId);

  async function handleSend() {
    if (!config || sending || isComplete || remainingCents <= 0) return;

    setSending(true);
    setError(null);
    setShowModal(true);

    try {
      const amountCents = pickRandomSendAmountCents(
        dailyGoalCents,
        remainingCents
      );
      const result = await sendRandomTransfer(
        config,
        simulationId,
        amountCents
      );

      const nextSpent = Math.min(
        dailyGoalCents,
        dailyGoalCents - result.remainingCents
      );
      setSpentCents(nextSpent);

      const now = new Date().toLocaleTimeString();
      const newEntries: LogEntry[] = [];

      // Check for new recipient responses and prepend them as notifications
      for (const resp of result.responses) {
        if (!seenResponseIdsRef.current.has(resp.id)) {
          seenResponseIdsRef.current.add(resp.id);
          newEntries.push({
            id: `resp-${resp.id}`,
            kind: "response",
            text: formatResponseText(resp),
            timestamp: now,
          });
        }
      }

      // Also prepend the outgoing transfer confirmation
      newEntries.push({
        id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "transfer",
        text: `Sent ${formatUsd(result.amountCents)} to ${result.recipientName}`,
        timestamp: now,
      });

      setLogs((prev) => [...newEntries, ...prev]);
    } catch (err) {
      setShowModal(false);
      setError(err instanceof Error ? err.message : "Failed to send transfer");
    } finally {
      setSending(false);
    }
  }

  async function handleReset() {
    if (!config || !canReset) return;
    setLoading(true);
    setError(null);
    try {
      const init = await initGame(config, { reset: true });
      setSimulationId(init.simulationId);
      setDailyGoalCents(init.dailyGoalCents);
      setSpentCents(init.spentCents);
      seenResponseIdsRef.current = new Set(init.responses.map((r) => r.id));
      setLogs([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset");
    } finally {
      setLoading(false);
    }
  }

  const modeLabel = config ? config.simulationMode : "loading...";

  return (
    <main className="min-h-screen flex flex-col items-center justify-start pt-10 pb-12 px-4">
      {/* Player & Mode Header */}
      <div className="mb-8 text-center">
        <p className="text-lg font-semibold text-gray-800">
          {username ? `Welcome, ${username}` : "GG Arena Hello World"}
        </p>
        <p className="text-xs text-gray-500 mt-1">Mode: {modeLabel}</p>
      </div>

      {/* Main Progress + Send It Section (modeled on app_8n32op) */}
      <div className="flex flex-col items-center gap-10">
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-end justify-center w-12 h-64 bg-gray-200 rounded-full relative overflow-hidden border-2 border-gray-300">
            <div
              className="w-full bg-blue-500 transition-all duration-300 rounded-full"
              style={{ height: `${progressPercent}%` }}
            />
          </div>
          <div className="text-center">
            <p className="text-2xl font-bold text-gray-800">
              {formatUsd(spentCents)}
            </p>
            <p className="text-sm text-gray-600">
              of {formatUsd(dailyGoalCents)} goal
            </p>
          </div>
        </div>

        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={handleSend}
            disabled={loading || sending || isComplete || dailyGoalCents <= 0}
            className="px-6 py-3 bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:bg-gray-400 disabled:cursor-not-allowed font-semibold transition-colors"
          >
            {sending
              ? "Sending..."
              : isComplete
              ? "Daily Goal Reached!"
              : "Send it!"}
          </button>

          {isComplete && canReset && (
            <button
              type="button"
              onClick={handleReset}
              className="text-sm text-blue-700 hover:underline"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-6 max-w-md w-full rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Activity & Response Log */}
      <section className="mt-10 max-w-md w-full">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
          Activity &amp; Responses
        </h2>
        <div className="rounded-lg border border-gray-200 bg-gray-50 divide-y divide-gray-200 max-h-64 overflow-y-auto">
          {logs.length === 0 ? (
            <p className="p-4 text-sm text-gray-400 text-center">
              Click &ldquo;Send it!&rdquo; to send a transfer and check for responses.
            </p>
          ) : (
            logs.map((entry) => (
              <div
                key={entry.id}
                className={
                  entry.kind === "response"
                    ? "p-3 bg-amber-50 border-l-4 border-amber-400 text-sm text-amber-950"
                    : "p-3 text-sm text-gray-700"
                }
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {entry.kind === "response" ? "🔔 " : ""}
                    {entry.text}
                  </span>
                  <span className="text-xs text-gray-400 shrink-0">
                    {entry.timestamp}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <VideoModal isOpen={showModal} onClose={() => setShowModal(false)} />
    </main>
  );
}
