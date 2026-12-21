import React, { useEffect, useState } from "react";
import {
  ApiCallResult,
  AppMode,
  RuntimeConfig,
  callGgArenaApi,
  fetchRuntimeConfig,
} from "./lib/apiClient";
import { getGgArenaPlayerInfo, initGgArenaAuth } from "./lib/ggarenaAuth";

function formatCents(cents: unknown): string {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return "—";
  return `$${(cents / 100).toFixed(2)}`;
}

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface RecipientItem {
  id: string;
  name?: string;
  regionTag?: { id: string; name: string };
  categoryTag?: { id: string; name: string };
  cumulativeReceivedCents?: number;
}

interface BucketItem {
  id: string;
  regionTag?: { id: string; name: string };
  categoryTag?: { id: string; name: string };
  k: number;
  x0: number;
  noiseSigma: number;
  responseProb: number;
  responseDecay: number;
}

export default function App() {
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [mode, setMode] = useState<AppMode>("local");
  const [playerInfo, setPlayerInfo] = useState(() => getGgArenaPlayerInfo());

  // Core API state
  const [statusData, setStatusData] = useState<Record<string, unknown> | null>(null);
  const [walletData, setWalletData] = useState<Record<string, unknown> | null>(null);
  const [tags, setTags] = useState<Array<{ id: string; name: string; kind?: string }>>([]);
  const [recipients, setRecipients] = useState<RecipientItem[]>([]);
  const [transfers, setTransfers] = useState<Array<Record<string, unknown>>>([]);
  const [responses, setResponses] = useState<Array<Record<string, unknown>>>([]);

  // Transfer form
  const [selectedRecipientId, setSelectedRecipientId] = useState("");
  const [amountCentsInput, setAmountCentsInput] = useState("100");
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeKey("tx"));
  const [transferStatus, setTransferStatus] = useState<string | null>(null);

  // Simulation state
  const [simulationId, setSimulationId] = useState<string>("");
  const [simState, setSimState] = useState<Record<string, unknown> | null>(null);

  // Advanced (X-API-Key) state
  const [mintAmountCents, setMintAmountCents] = useState("500");
  const [grantAmountCents, setGrantAmountCents] = useState("250");
  const [grantReason, setGrantReason] = useState("Developer bonus grant");
  const [buckets, setBuckets] = useState<BucketItem[]>([]);
  const [advancedStatus, setAdvancedStatus] = useState<string | null>(null);

  // Live API Inspector log
  const [logs, setLogs] = useState<ApiCallResult[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    initGgArenaAuth();
    setPlayerInfo(getGgArenaPlayerInfo());
    fetchRuntimeConfig().then((cfg) => {
      setConfig(cfg);
      setMode(cfg.simulationMode);
    });
  }, []);

  async function runApi<T = unknown>(
    key: string,
    options: {
      method: "GET" | "POST";
      subPath: string;
      body?: Record<string, unknown>;
      idempotencyKey?: string;
    }
  ): Promise<ApiCallResult<T>> {
    setBusyKey(key);
    try {
      const res = await callGgArenaApi<T>(mode, options);
      setLogs((prev) => [res, ...prev].slice(0, 30));
      return res;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLoadStatusAndWallet() {
    const statusRes = await runApi<Record<string, unknown>>("status", {
      method: "GET",
      subPath: "/status",
    });
    if (statusRes.ok && statusRes.data) setStatusData(statusRes.data);

    const walletRes = await runApi<Record<string, unknown>>("wallet", {
      method: "GET",
      subPath: "/wallets/me",
    });
    if (walletRes.ok && walletRes.data) setWalletData(walletRes.data);
  }

  async function handleLoadTagsAndRecipients() {
    const tagsRes = await runApi<{ data?: Array<{ id: string; name: string; kind?: string }> }>(
      "tags",
      { method: "GET", subPath: "/tags" }
    );
    if (tagsRes.ok && Array.isArray(tagsRes.data?.data)) {
      setTags(tagsRes.data.data);
    }

    const recRes = await runApi<{ data?: RecipientItem[] }>("recipients", {
      method: "GET",
      subPath: "/recipients",
    });
    if (recRes.ok && Array.isArray(recRes.data?.data)) {
      setRecipients(recRes.data.data);
      if (!selectedRecipientId && recRes.data.data.length > 0) {
        setSelectedRecipientId(recRes.data.data[0].id);
      }
    }
  }

  async function handleSendTransfer(e: React.FormEvent) {
    e.preventDefault();
    setTransferStatus(null);
    const amountCents = Number(amountCentsInput);
    const res = await runApi<Record<string, unknown>>("transfer", {
      method: "POST",
      subPath: "/transfers",
      idempotencyKey,
      body: {
        recipientId: selectedRecipientId.trim(),
        amountCents,
      },
    });
    if (res.ok) {
      setTransferStatus(
        `Transfer succeeded (HTTP ${res.status}). Keep the same Idempotency-Key and click again to test idempotent replay, or click "New Key" for a fresh transfer.`
      );
      const walletRes = await runApi<Record<string, unknown>>("wallet", {
        method: "GET",
        subPath: "/wallets/me",
      });
      if (walletRes.ok && walletRes.data) setWalletData(walletRes.data);
    } else {
      setTransferStatus(`Transfer failed (HTTP ${res.status}). Check the API Inspector for details.`);
    }
  }

  async function handleLoadTransfersAndResponses() {
    const txRes = await runApi<{ data?: Array<Record<string, unknown>> }>("transfers", {
      method: "GET",
      subPath: "/transfers",
    });
    if (txRes.ok && Array.isArray(txRes.data?.data)) {
      setTransfers(txRes.data.data);
    }

    const respRes = await runApi<{ data?: Array<Record<string, unknown>> }>("responses", {
      method: "GET",
      subPath: "/responses",
    });
    if (respRes.ok && Array.isArray(respRes.data?.data)) {
      setResponses(respRes.data.data);
    }
  }

  async function handleStartSim() {
    const res = await runApi<Record<string, unknown>>("sim-start", {
      method: "POST",
      subPath: "/simulation/sessions",
      idempotencyKey: makeKey("sim-start"),
      body: {},
    });
    if (res.ok && res.data) {
      setSimState(res.data);
      const id = String(res.data.simulationId || res.data.id || "");
      if (id) setSimulationId(id);
    }
  }

  async function handleGetSim() {
    if (!simulationId) return;
    const res = await runApi<Record<string, unknown>>("sim-get", {
      method: "GET",
      subPath: `/simulation/sessions/${encodeURIComponent(simulationId)}`,
    });
    if (res.ok && res.data) setSimState(res.data);
  }

  async function handleAdvanceSim() {
    if (!simulationId) return;
    const res = await runApi<Record<string, unknown>>("sim-advance", {
      method: "POST",
      subPath: `/simulation/sessions/${encodeURIComponent(simulationId)}/advance`,
      idempotencyKey: makeKey("sim-adv"),
      body: {},
    });
    if (res.ok && res.data) setSimState(res.data);
  }

  async function handleEndSim() {
    if (!simulationId) return;
    const res = await runApi<Record<string, unknown>>("sim-end", {
      method: "POST",
      subPath: `/simulation/sessions/${encodeURIComponent(simulationId)}/end`,
      idempotencyKey: makeKey("sim-end"),
      body: {},
    });
    if (res.ok && res.data) setSimState(res.data);
  }

  async function handleMint() {
    setAdvancedStatus(null);
    const res = await runApi<Record<string, unknown>>("mint", {
      method: "POST",
      subPath: "/wallets/mint",
      idempotencyKey: makeKey("mint"),
      body: {
        amountCents: Number(mintAmountCents),
        reason: "API Starter cycle mint",
      },
    });
    setAdvancedStatus(
      res.ok
        ? `Mint succeeded (HTTP ${res.status}).`
        : `Mint returned HTTP ${res.status} (note: requires developer_managed minting mode on the game).`
    );
  }

  async function handleGrant() {
    setAdvancedStatus(null);
    const res = await runApi<Record<string, unknown>>("grant", {
      method: "POST",
      subPath: "/wallets/grants",
      idempotencyKey: makeKey("grant"),
      body: {
        amountCents: Number(grantAmountCents),
        reason: grantReason.trim() || "Developer grant",
      },
    });
    setAdvancedStatus(
      res.ok ? `Grant succeeded (HTTP ${res.status}).` : `Grant returned HTTP ${res.status}.`
    );
  }

  async function handleLoadBuckets() {
    setAdvancedStatus(null);
    const res = await runApi<{ data?: BucketItem[] }>("buckets", {
      method: "GET",
      subPath: "/sandbox/buckets",
    });
    if (res.ok && Array.isArray(res.data?.data)) {
      setBuckets(res.data.data);
      setAdvancedStatus(`Loaded ${res.data.data.length} sandbox buckets via X-API-Key.`);
    } else {
      setAdvancedStatus(`Bucket fetch returned HTTP ${res.status}.`);
    }
  }

  const effectiveMode =
    typeof statusData?.effectiveAccessMode === "string"
      ? statusData.effectiveAccessMode
      : "unknown";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Header */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-white">
                GG Arena API Starter &amp; Live Console
              </h1>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  mode === "external"
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                    : "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                }`}
              >
                {mode === "external" ? "Connected to GG Arena" : "Simulation Mode (Offline)"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              An interactive starter app showing how your game backend (<code className="text-slate-300">src/worker.ts</code>) talks to the GG Arena API while keeping your <code className="text-slate-300">X-API-Key</code> secret on the server.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-slate-800 px-2.5 py-1 text-slate-300">
              Player: <strong className="text-white">{playerInfo.username || "anonymous"}</strong>
            </span>
            <span className="rounded bg-slate-800 px-2.5 py-1 text-slate-300">
              Access Mode: <strong className="text-sky-300">{effectiveMode}</strong>
            </span>
            {config?.gameId && (
              <span className="rounded bg-slate-800 px-2.5 py-1 font-mono text-slate-300">
                {config.gameId}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* What is GG Arena? Plain-Language Intro */}
        <section className="mb-6 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="text-base font-semibold text-white">What is GG Arena?</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
            <strong>GG Arena</strong> is a platform that lets developers create games using an API to{" "}
            <strong>simulate and send real cash transfers to anonymous recipients</strong>. Recipients are
            organized into groups (<strong>buckets</strong>) defined by <strong>tags</strong> (such as region
            and category). When a recipient responds to a transfer, the API returns a{" "}
            <code className="rounded bg-slate-800 px-1 py-0.5 text-xs text-emerald-300">useful</code>{" "}
            boolean and a <strong>score value</strong> (
            <code className="rounded bg-slate-800 px-1 py-0.5 text-xs text-emerald-300">deltaUtility</code>
            ) based on how useful that incremental amount was.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-xs font-semibold text-sky-300">1. Simulation Mode</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Fast local or in-browser testing where you advance rounds manually to see how recipients respond.
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-xs font-semibold text-amber-300">2. Sandbox Mode</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Players receive a daily sandbox pool of cash, and rounds are advanced approximately daily by the system. Note: some sandbox transfers may transfer real cash for testing.
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-xs font-semibold text-emerald-300">3. Live Mode</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Production mode where your game runs with a daily live pool of real cash sent to real recipients.
              </p>
            </div>
          </div>
        </section>

        {/* Two-Pane Layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Pane: Guided API Walkthrough */}
          <div className="space-y-6 lg:col-span-7">
            {/* Step 1: Status & Wallet */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    1. Session Status &amp; Wallet
                  </h2>
                  <p className="text-xs text-slate-400">
                    <code>GET /status</code> &amp; <code>GET /wallets/me</code> · All monetary values are integer USD cents (<code>*Cents</code>).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLoadStatusAndWallet}
                  disabled={busyKey !== null}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  Fetch Status &amp; Wallet
                </button>
              </div>

              {(statusData || walletData) && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">Access Mode</div>
                    <div className="mt-0.5 text-sm font-semibold text-sky-300">
                      {String(statusData?.effectiveAccessMode ?? "—")}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">Wallet Balance</div>
                    <div className="mt-0.5 text-sm font-semibold text-emerald-300">
                      {formatCents(walletData?.walletBalanceCents)}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {String(walletData?.walletBalanceCents ?? "—")} cents
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">Current Cycle</div>
                    <div className="mt-0.5 font-mono text-xs text-slate-200">
                      {String(walletData?.currentCycle ?? "—")}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 p-3">
                    <div className="text-[11px] text-slate-400">Daily Live Pool</div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-200">
                      {formatCents(statusData?.dailyLivePoolLimitCents)}
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Step 2: Tags & Recipients */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    2. Tags &amp; Recipients
                  </h2>
                  <p className="text-xs text-slate-400">
                    <code>GET /tags</code> &amp; <code>GET /recipients</code> · Click a recipient to target them in Step 3.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLoadTagsAndRecipients}
                  disabled={busyKey !== null}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  Load Tags &amp; Recipients
                </button>
              </div>

              {tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {tags.map((t) => (
                    <span
                      key={t.id}
                      className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                    >
                      {t.name}
                    </span>
                  ))}
                </div>
              )}

              {recipients.length > 0 && (
                <div className="mt-3 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/60">
                  {recipients.map((r) => {
                    const selected = r.id === selectedRecipientId;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRecipientId(r.id)}
                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition ${
                          selected
                            ? "bg-sky-950/60 text-sky-200"
                            : "text-slate-300 hover:bg-slate-900"
                        }`}
                      >
                        <div>
                          <span className="font-mono font-medium">{r.id}</span>
                          {r.name && <span className="ml-2 text-slate-400">{r.name}</span>}
                          {r.regionTag?.name && r.categoryTag?.name && (
                            <span className="ml-2 text-[11px] text-slate-500">
                              {r.regionTag.name} · {r.categoryTag.name}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          Received: {formatCents(r.cumulativeReceivedCents)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Step 3: Send Transfer */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-semibold text-white">
                3. Send a Transfer
              </h2>
              <p className="text-xs text-slate-400">
                <code>POST /transfers</code> · Sends cash (in integer USD cents) to a recipient. Each request includes a unique <code>Idempotency-Key</code> so accidental retries never send the same transfer twice.
              </p>

              <form onSubmit={handleSendTransfer} className="mt-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs">
                    <span className="text-slate-400">Recipient ID</span>
                    <input
                      type="text"
                      value={selectedRecipientId}
                      onChange={(e) => setSelectedRecipientId(e.target.value)}
                      placeholder="e.g. rec_101"
                      required
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-sky-500 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-400">
                      Amount (integer USD cents) · Preview:{" "}
                      <strong className="text-emerald-300">
                        {formatCents(Number(amountCentsInput))}
                      </strong>
                    </span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={amountCentsInput}
                      onChange={(e) => setAmountCentsInput(e.target.value)}
                      required
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-sky-500 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex-1 text-xs">
                    <span className="text-slate-400">Idempotency-Key Header</span>
                    <input
                      type="text"
                      value={idempotencyKey}
                      onChange={(e) => setIdempotencyKey(e.target.value)}
                      required
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setIdempotencyKey(makeKey("tx"))}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                  >
                    New Key
                  </button>
                  <button
                    type="submit"
                    disabled={busyKey !== null}
                    className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    Send Transfer
                  </button>
                </div>

                {transferStatus && (
                  <p className="rounded-lg bg-slate-950/80 px-3 py-2 text-xs text-slate-300">
                    {transferStatus}
                  </p>
                )}
              </form>
            </section>

            {/* Step 4: Transfers & Responses */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    4. Transfer History &amp; Recipient Responses
                  </h2>
                  <p className="text-xs text-slate-400">
                    <code>GET /transfers</code> &amp; <code>GET /responses</code> · Each response includes a <code>useful</code> boolean and a score (<code>deltaUtility</code>) showing how useful that incremental amount was.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLoadTransfersAndResponses}
                  disabled={busyKey !== null}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  Refresh History
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-slate-950/70 p-3">
                  <div className="text-slate-400">Transfers Loaded</div>
                  <div className="mt-0.5 text-lg font-semibold text-white">{transfers.length}</div>
                </div>
                <div className="rounded-lg bg-slate-950/70 p-3">
                  <div className="text-slate-400">Responses Loaded</div>
                  <div className="mt-0.5 text-lg font-semibold text-emerald-300">
                    {responses.length}
                  </div>
                </div>
              </div>

              {responses.length > 0 && (
                <div className="mt-3 divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/60 text-xs">
                  {responses.slice(0, 5).map((r, i) => (
                    <div key={String(r.id ?? i)} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="font-mono text-slate-300">
                        {String(r.recipientId ?? "recipient")} · {formatCents(r.amountCents)}
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            Boolean(r.useful)
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          useful: {Boolean(r.useful) ? "true" : "false"}
                        </span>
                        <span className="font-mono text-[11px] text-sky-300">
                          score: {typeof r.deltaUtility === "number" ? r.deltaUtility.toFixed(4) : "—"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Step 5: Simulation Controls */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    5. Simulation Session Controls
                  </h2>
                  <p className="text-xs text-slate-400">
                    <code>/simulation/sessions</code> · Available when <code>effectiveAccessMode === &quot;simulation&quot;</code>.
                  </p>
                </div>
                {simulationId && (
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                    {simulationId}
                  </span>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleStartSim}
                  disabled={busyKey !== null}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  POST /simulation/sessions
                </button>
                <button
                  type="button"
                  onClick={handleGetSim}
                  disabled={!simulationId || busyKey !== null}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  GET Session
                </button>
                <button
                  type="button"
                  onClick={handleAdvanceSim}
                  disabled={!simulationId || busyKey !== null}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
                >
                  POST /advance
                </button>
                <button
                  type="button"
                  onClick={handleEndSim}
                  disabled={!simulationId || busyKey !== null}
                  className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-900/60 disabled:opacity-40"
                >
                  POST /end
                </button>
              </div>

              {simState && (
                <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950/80 p-3 font-mono text-[11px] text-slate-300">
                  {JSON.stringify(simState, null, 2)}
                </pre>
              )}
            </section>

            {/* Advanced: Backend-Only (X-API-Key) Section */}
            <section className="rounded-xl border border-purple-500/40 bg-purple-950/15 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-purple-500/20 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-purple-300 ring-1 ring-purple-500/40">
                  Advanced
                </span>
                <h2 className="text-sm font-semibold text-white">
                  Backend-Only Endpoints (<code>X-API-Key</code> Required)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-300">
                These endpoints reject browser Player JWTs (<code>403 DEVELOPER_API_KEY_REQUIRED</code>).{" "}
                <code>src/worker.ts</code> verifies the player&apos;s JWT first and attaches your secret{" "}
                <code>X-API-Key</code> server-side.
              </p>

              {/* Mint & Grants */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div className="text-xs font-medium text-white">
                    <code>POST /wallets/mint</code>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    On-demand cycle minting for <code>developer_managed</code> games.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={mintAmountCents}
                      onChange={(e) => setMintAmountCents(e.target.value)}
                      className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={handleMint}
                      disabled={busyKey !== null}
                      className="rounded bg-purple-600 px-3 py-1 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
                    >
                      Mint ({formatCents(Number(mintAmountCents))})
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div className="text-xs font-medium text-white">
                    <code>POST /wallets/grants</code>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Award a custom bonus/grant to a player&apos;s wallet.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={grantAmountCents}
                      onChange={(e) => setGrantAmountCents(e.target.value)}
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white"
                    />
                    <input
                      type="text"
                      value={grantReason}
                      onChange={(e) => setGrantReason(e.target.value)}
                      className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={handleGrant}
                      disabled={busyKey !== null}
                      className="rounded bg-purple-600 px-3 py-1 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
                    >
                      Grant
                    </button>
                  </div>
                </div>
              </div>

              {/* Sandbox Buckets & Mathematical Model */}
              <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">
                      <code>GET /sandbox/buckets</code> — Hidden Sandbox Parameters &amp; Math Model
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Exposes per-bucket ground-truth parameters so your backend can build level progression, difficulty curves, or oracle scoring.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadBuckets}
                    disabled={busyKey !== null}
                    className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-50"
                  >
                    Fetch Buckets
                  </button>
                </div>

                {/* Mathematical Model Explanation */}
                <div className="mt-3 rounded-lg bg-slate-900/90 p-3 text-[11px] leading-relaxed text-slate-300">
                  <p className="font-semibold text-purple-200">
                    Mathematical Model (cumulative funding <code>x = cents / 100</code> in USD):
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>
                      <strong>Logistic Utility Curve:</strong>{" "}
                      <code>U(x) = 1 / (1 + exp(-k * (x - x0)))</code>.{" "}
                      <code>x0</code> is the USD inflection point (steepest marginal return);{" "}
                      <code>k</code> controls how sharply utility transitions from under-funded to saturated.
                    </li>
                    <li>
                      <strong>Log-Odds Noise (<code>noiseSigma</code>):</strong>{" "}
                      Gaussian noise <code>eps ~ N(0, noiseSigma^2)</code> perturbs{" "}
                      <code>p = U(x_new)</code> into{" "}
                      <code>p_noisy = (p * exp(eps)) / (p * exp(eps) + (1 - p))</code> to sample{" "}
                      <code>useful ∈ &#123;0, 1&#125;</code>.
                    </li>
                    <li>
                      <strong>Response Cadence (<code>responseProb</code>, <code>responseDecay</code>):</strong>{" "}
                      Each cycle, a pending transfer resolves with probability{" "}
                      <code>currentResponseProb</code>; if silent, it decays via{" "}
                      <code>p_next = p_curr * (1 - responseDecay)</code>.
                    </li>
                  </ul>
                </div>

                {buckets.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left font-mono text-[11px] text-slate-300">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-1.5 pr-3">Bucket</th>
                          <th className="py-1.5 pr-3">k</th>
                          <th className="py-1.5 pr-3">x0 ($)</th>
                          <th className="py-1.5 pr-3">noiseSigma</th>
                          <th className="py-1.5 pr-3">respProb</th>
                          <th className="py-1.5">decay</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {buckets.map((b) => (
                          <tr key={b.id}>
                            <td className="py-1.5 pr-3 text-slate-200">
                              {b.regionTag?.name ?? b.id} / {b.categoryTag?.name ?? "—"}
                            </td>
                            <td className="py-1.5 pr-3">{b.k}</td>
                            <td className="py-1.5 pr-3">{b.x0}</td>
                            <td className="py-1.5 pr-3">{b.noiseSigma}</td>
                            <td className="py-1.5 pr-3">{b.responseProb}</td>
                            <td className="py-1.5">{b.responseDecay}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {advancedStatus && (
                <p className="mt-3 rounded-lg bg-slate-950/80 px-3 py-2 text-xs text-purple-200">
                  {advancedStatus}
                </p>
              )}
            </section>

            {/* Ready to Connect to GG Arena Callout (after Advanced section) */}
            {mode === "local" && (
              <section className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-5 text-sm text-amber-100">
                <h2 className="font-semibold text-amber-200">
                  Ready to connect to GG Arena?
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-amber-100/90">
                  You are currently exploring in offline Simulation Mode. When you are ready to connect to
                  a live GG Arena environment,{" "}
                  <strong>create a game in the GG Arena Developer Dashboard</strong> to obtain your{" "}
                  <code className="rounded bg-amber-900/60 px-1 py-0.5">GGARENA_GAME_ID</code> and{" "}
                  <code className="rounded bg-amber-900/60 px-1 py-0.5">GGARENA_API_KEY</code>, copy{" "}
                  <code className="rounded bg-amber-900/60 px-1 py-0.5">.dev.vars.example</code> to{" "}
                  <code className="rounded bg-amber-900/60 px-1 py-0.5">.dev.vars</code> (with{" "}
                  <code className="rounded bg-amber-900/60 px-1 py-0.5">SIMULATION_MODE = &quot;external&quot;</code>
                  ), and run{" "}
                  <code className="rounded bg-amber-900/60 px-1 py-0.5">npx wrangler dev --port 8788</code>.
                </p>
              </section>
            )}
          </div>

          {/* Right Pane: Live API Inspector */}
          <aside className="lg:col-span-5">
            <div className="sticky top-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">Live API Inspector</h2>
                  <p className="text-[11px] text-slate-400">
                    Every click logs the exact upstream method, path, auth mode, and JSON payload.
                  </p>
                </div>
                {logs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLogs([])}
                    className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    Clear
                  </button>
                )}
              </div>

              {logs.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Click any button on the left to inspect live GG Arena API requests and responses.
                </div>
              ) : (
                <div className="mt-3 max-h-[75vh] space-y-3 overflow-y-auto pr-1">
                  {logs.map((entry, idx) => (
                    <div
                      key={`${entry.timestamp}-${idx}`}
                      className="rounded-lg border border-slate-800 bg-slate-950/90 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 font-mono">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              entry.upstream.method === "POST"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-sky-500/20 text-sky-300"
                            }`}
                          >
                            {entry.upstream.method}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              entry.ok
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {entry.status}
                          </span>
                        </div>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {entry.upstream.authMode}
                        </span>
                      </div>

                      <div className="mt-1.5 break-all font-mono text-[11px] text-slate-300">
                        {entry.upstream.path}
                      </div>

                      {entry.idempotencyKey && (
                        <div className="mt-1 font-mono text-[10px] text-slate-500">
                          Idempotency-Key: {entry.idempotencyKey}
                        </div>
                      )}

                      {entry.requestBody && Object.keys(entry.requestBody).length > 0 && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                            Request JSON
                          </summary>
                          <pre className="mt-1 overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[10px] text-slate-300">
                            {JSON.stringify(entry.requestBody, null, 2)}
                          </pre>
                        </details>
                      )}

                      <details className="mt-2" open={idx === 0}>
                        <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                          Response JSON
                        </summary>
                        <pre className="mt-1 overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[10px] text-emerald-200/90">
                          {JSON.stringify(entry.data, null, 2)}
                        </pre>
                      </details>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
