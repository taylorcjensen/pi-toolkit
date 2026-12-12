import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";

const ASYNC_STARTED_EVENT = "subagent:async-started";
const ASYNC_COMPLETE_EVENT = "subagent:async-complete";
const JOBS_CHANGED_EVENT = "subagent:jobs-changed";
const RPC_READY_EVENT = "subagents:rpc:v1:ready";
const RPC_REQUEST_EVENT = "subagents:rpc:v1:request";
const RPC_REPLY_EVENT_PREFIX = "subagents:rpc:v1:reply:";
const RPC_TIMEOUT_MS = 2_000;
const ACTIVE_STATES = new Set(["queued", "running"]);
const SETTLED_STATES = new Set(["complete", "failed", "partial", "paused", "stopped", "rejected"]);

interface EventBus {
  on(event: string, handler: (data: unknown) => void): (() => void) | void;
  emit(event: string, data: unknown): void;
}

interface SessionManager {
  getSessionFile(): string | null | undefined;
  getSessionId(): string | null | undefined;
}

interface AsyncStatusRun {
  id?: unknown;
  state?: unknown;
  kind?: unknown;
  children?: unknown;
}

export interface SubagentProgress {
  working: boolean;
  finished: number;
  total: number;
}

type RunProgress = Pick<SubagentProgress, "finished" | "total">;

interface StatusReply {
  version?: unknown;
  requestId?: unknown;
  success?: unknown;
  data?: {
    asyncSnapshot?: {
      kind?: unknown;
      version?: unknown;
      runs?: unknown;
      omitted?: { runs?: number; children?: number; byteLimitExceeded?: boolean };
    };
  };
}

export interface SubagentActivityMonitor {
  bindSession(ctx: Pick<ExtensionContext, "sessionManager">): void;
  isBusy(): boolean;
  onChange(listener: (busy: boolean) => void): () => void;
  onProgress(listener: (progress: SubagentProgress) => void): () => void;
}

interface MonitorHandle {
  monitor: SubagentActivityMonitor;
  dispose(): void;
}

function currentSessionId(sessionManager: SessionManager): string | null {
  return sessionManager.getSessionFile() ?? sessionManager.getSessionId() ?? null;
}

function eventRecord(data: unknown): Record<string, unknown> | null {
  return data && typeof data === "object" && !Array.isArray(data)
    ? data as Record<string, unknown>
    : null;
}

function readSnapshot(data: unknown) {
  const reply = eventRecord(data) as StatusReply | null;
  if (!reply || reply.version !== 1 || reply.success !== true) return null;
  const snapshot = reply.data?.asyncSnapshot;
  if (
    snapshot?.kind !== "pi-subagents.async-status-snapshot"
    || snapshot.version !== 1
    || !Array.isArray(snapshot.runs)
  ) return null;

  return {
    runs: snapshot.runs as AsyncStatusRun[],
    truncated: (snapshot.omitted?.runs ?? 0) > 0 || snapshot.omitted?.byteLimitExceeded === true,
    childrenTruncated: (snapshot.omitted?.children ?? 0) > 0,
  };
}

function readSteps(run: AsyncStatusRun, known: RunProgress | undefined): RunProgress | undefined {
  // Both direct runs and workflows expose child agents as steps. Host checks
  // have their own kind and do not belong in the subagent count.
  if (!Array.isArray(run.children)) return;
  const steps = (run.children as AsyncStatusRun[]).filter((step) => step?.kind === "step");
  if (!steps.length || (known && steps.length < known.total)) return;
  return {
    total: steps.length,
    finished: steps.filter((step) => typeof step.state === "string" && SETTLED_STATES.has(step.state)).length,
  };
}

function createMonitor(events: EventBus): SubagentActivityMonitor & { dispose(): void } {
  let sessionId: string | null = null;
  let activeRuns = new Set<string>();
  const batch = new Map<string, RunProgress>();
  const progressListeners = new Set<(progress: SubagentProgress) => void>();
  let lastProgress: SubagentProgress = { working: false, total: 0, finished: 0 };
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshInFlight = false;
  let refreshPending = false;
  let revision = 0;
  let disposed = false;
  const listeners = new Set<(busy: boolean) => void>();
  const subscriptions: Array<() => void> = [];
  const pendingRpcCleanups = new Set<() => void>();

  const notifyIfChanged = (wasBusy: boolean) => {
    const busy = activeRuns.size > 0;
    if (busy !== wasBusy) for (const listener of listeners) listener(busy);
    if (!progressListeners.size) return;
    const progress = { working: busy, total: 0, finished: 0 };
    for (const { total, finished } of batch.values()) {
      progress.total += total;
      progress.finished += finished;
    }
    if (progress.working === lastProgress.working && progress.total === lastProgress.total
        && progress.finished === lastProgress.finished) return;
    lastProgress = progress;
    for (const listener of progressListeners) listener(progress);
  };

  const applySnapshot = ({ runs, truncated, childrenTruncated }: NonNullable<ReturnType<typeof readSnapshot>>) => {
    const wasBusy = activeRuns.size > 0;
    const next = new Set<string>();
    const reported = new Set<string>();
    if (!wasBusy && runs.some((run) => typeof run?.state === "string" && ACTIVE_STATES.has(run.state))) batch.clear();
    for (const run of runs) {
      if (typeof run?.id !== "string" || typeof run.state !== "string") continue;
      const { id } = run;
      reported.add(id);
      const known = batch.get(id);
      const progress = (!childrenTruncated && readSteps(run, known)) || known || { total: 1, finished: 0 };
      if (ACTIVE_STATES.has(run.state)) {
        next.add(id);
        batch.set(id, progress);
      } else if (known && SETTLED_STATES.has(run.state)) {
        batch.set(id, { total: progress.total, finished: progress.total });
      }
    }
    for (const id of activeRuns) {
      if (next.has(id) || reported.has(id)) continue;
      if (truncated) next.add(id);
      else batch.delete(id); // A cleared job is not evidence of a completion.
    }
    // Do not show a completion if the last tracked job disappeared unreported.
    if (wasBusy && !next.size && ![...activeRuns].some((id) => batch.has(id))) batch.clear();
    activeRuns = next;
    notifyIfChanged(wasBusy);
  };

  function scheduleRefresh() {
    if (disposed || !sessionId || refreshInFlight || refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      requestStatus();
    }, 250);
    refreshTimer.unref?.();
  }

  const requestStatus = () => {
    if (disposed || !sessionId) return;
    if (refreshInFlight) {
      refreshPending = true;
      return;
    }
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = undefined;
    refreshInFlight = true;
    refreshPending = false;
    const requestedSessionId = sessionId;
    const requestedRevision = revision;
    const requestId = randomUUID();
    const replyEvent = `${RPC_REPLY_EVENT_PREFIX}${requestId}`;
    let finished = false;
    let unsubscribe: (() => void) | void;
    let timeout: ReturnType<typeof setTimeout>;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      if (typeof unsubscribe === "function") unsubscribe();
      clearTimeout(timeout);
      pendingRpcCleanups.delete(cleanup);
      refreshInFlight = false;
      if (refreshPending) scheduleRefresh();
    };

    unsubscribe = events.on(replyEvent, (data) => {
      const reply = eventRecord(data);
      if (!reply || reply.requestId !== requestId) return;
      cleanup();
      if (disposed || sessionId !== requestedSessionId) return;
      if (revision !== requestedRevision) {
        scheduleRefresh();
        return;
      }
      const snapshot = readSnapshot(reply);
      if (snapshot) applySnapshot(snapshot);
    });
    timeout = setTimeout(cleanup, RPC_TIMEOUT_MS);
    timeout.unref?.();
    pendingRpcCleanups.add(cleanup);

    events.emit(RPC_REQUEST_EVENT, {
      version: 1,
      requestId,
      method: "status",
      source: { extension: "agent-activity" },
    });
  };

  const subscribe = (event: string, handler: (data: unknown) => void) => {
    const unsubscribe = events.on(event, handler);
    if (unsubscribe) subscriptions.push(unsubscribe);
  };

  subscribe(ASYNC_STARTED_EVENT, (data) => {
    const event = eventRecord(data);
    if (!event || event.sessionId !== sessionId || typeof event.id !== "string" || !event.id) return;
    if (activeRuns.has(event.id)) return;
    // The progress snapshot counts these under their running workflow. A
    // detached child can later appear as an independent root in the snapshot.
    if (progressListeners.size && typeof event.parentWorkflowRunId === "string"
        && activeRuns.has(event.parentWorkflowRunId)) return;
    const wasBusy = activeRuns.size > 0;
    if (!wasBusy) batch.clear();
    const total = event.mode === "parallel" && Array.isArray(event.agents) && event.agents.length > 0
      ? event.agents.length : 1;
    batch.set(event.id, { total, finished: 0 });
    activeRuns.add(event.id);
    revision += 1;
    notifyIfChanged(wasBusy);
  });

  subscribe(ASYNC_COMPLETE_EVENT, (data) => {
    const event = eventRecord(data);
    if (!event || event.sessionId !== sessionId) return;
    const runId = typeof event.runId === "string" ? event.runId : event.id;
    if (typeof runId !== "string" || !runId) return;
    const wasBusy = activeRuns.size > 0;
    if (!activeRuns.delete(runId)) return;
    const total = batch.get(runId)?.total ?? 1;
    batch.set(runId, { total, finished: total });
    revision += 1;
    notifyIfChanged(wasBusy);
  });

  subscribe(RPC_READY_EVENT, () => requestStatus());
  subscribe(JOBS_CHANGED_EVENT, () => {
    if (!progressListeners.size) return;
    refreshPending = true;
    scheduleRefresh();
  });

  return {
    bindSession(ctx) {
      const nextSessionId = currentSessionId(ctx.sessionManager);
      if (nextSessionId === sessionId) return;
      sessionId = nextSessionId;
      revision += 1;
      for (const cleanup of pendingRpcCleanups) cleanup();
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = undefined;
      const wasBusy = activeRuns.size > 0;
      activeRuns.clear();
      batch.clear();
      notifyIfChanged(wasBusy);
      requestStatus();
    },
    isBusy() {
      return activeRuns.size > 0;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onProgress(listener) {
      progressListeners.add(listener);
      return () => progressListeners.delete(listener);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      for (const cleanup of pendingRpcCleanups) cleanup();
      for (const unsubscribe of subscriptions) unsubscribe();
      listeners.clear();
      progressListeners.clear();
      activeRuns.clear();
      batch.clear();
      sessionId = null;
    },
  };
}

export function createSubagentActivityMonitor(
  pi: Pick<ExtensionAPI, "events">,
): MonitorHandle {
  const monitor = createMonitor(pi.events);
  let disposed = false;

  return {
    monitor,
    dispose() {
      if (disposed) return;
      disposed = true;
      monitor.dispose();
    },
  };
}
