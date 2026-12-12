/** Publishes activity the owning terminal does not already get from Pi. */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { option } from "./lib/settings.ts";
import { createSubagentActivityMonitor, type SubagentProgress } from "./lib/subagent-activity";

type WorkState = "working" | "partial" | "idle";
type Activity = Exclude<WorkState, "idle"> | "finished" | "reset";
type RexSubagentStatus = "working" | "done" | "clear";

export interface AgentStateOptions {
  paneId?: string;
  publish?: (paneId: string, activity: Activity) => void;
}

function publishToTmux(paneId: string, activity: Activity) {
  const helper = option("agent-state", "paneHelper", "");
  const args = ["pi", paneId];
  if (!helper) args.unshift(fileURLToPath(new URL("../bin/sesh-pane-activity", import.meta.url)));
  const worker = activity === "working" || activity === "partial" ? String(process.pid) : "0";
  try {
    execFileSync(helper || "bash", [...args, worker, activity], { stdio: "ignore", timeout: 1000 });
  } catch {
    // A pane can disappear while Pi is shutting down. Activity is best effort.
  }
}

export function registerRexSubagents(
  pi: ExtensionAPI,
  write: (data: string) => void = (data) => process.stdout.write(data),
) {
  const { monitor, dispose } = createSubagentActivityMonitor(pi);
  // Pi core owns the root record. Separate background work gets its own unread completion.
  let state: RexSubagentStatus | undefined;
  let lastReport: string | undefined;
  let current: SubagentProgress | undefined;
  let parentWorking = false;
  const title = Buffer.from("Background subagents").toString("base64");
  const publish = (next: RexSubagentStatus, progress?: SubagentProgress) => {
    let report = `id=pi-subagents:app=pi:state=${next}`;
    if (progress?.total) {
      const message = Buffer.from(`${progress.finished}/${progress.total} finished`).toString("base64");
      report += `:title=${title}:msg=${message}`;
      if (next === "working") report += `:progress=${Math.round(100 * progress.finished / progress.total)}`;
    }
    if (lastReport === report) return;
    lastReport = report;
    state = next;
    write(`\x1b]7501;${report}\x1b\\`);
  };
  const unsubscribe = monitor.onProgress((progress) => {
    current = progress;
    if (progress.working) publish("working", progress);
    else if (state === "working") {
      if (!parentWorking && progress.total > 0 && progress.finished === progress.total) publish("done", progress);
      else publish("clear");
    }
  });
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;
    parentWorking = false;
    publish("clear"); // A session change is not a worker completion.
    monitor.bindSession(ctx);
    if (current?.working) publish("working", current);
  });
  pi.on("agent_start", () => {
    parentWorking = true;
    if (state === "done") publish("clear");
  });
  pi.on("agent_settled", () => {
    parentWorking = false;
  });
  pi.on("session_shutdown", () => {
    if (state === "working") publish("clear");
    unsubscribe();
    dispose();
  });
}

export function registerAgentState(pi: ExtensionAPI, options: AgentStateOptions = {}) {
  // Headless and delegated Pi processes must not claim their parent's pane.
  if (process.env.PI_SUBAGENT_CHILD === "1") return;
  if (!options.paneId && !process.env.TMUX && process.env.REX_BLOCK && process.stdin.isTTY && process.stdout.isTTY) {
    if (option("agent-state", "rex", false)) return registerRexSubagents(pi);
    return;
  }
  const paneId = options.paneId ?? (process.stdin.isTTY ? process.env.TMUX_PANE : undefined);
  if (!paneId || !/^%\d+$/.test(paneId)) return;

  const publish = (activity: Activity) => (options.publish ?? publishToTmux)(paneId, activity);
  const { monitor, dispose } = createSubagentActivityMonitor(pi);
  let attached = false;
  let parentWorking = false;
  let compacting = false;
  let workState: WorkState = "idle";

  function updateMarker() {
    if (!attached) return;
    const next = parentWorking || compacting ? "working" : monitor.isBusy() ? "partial" : "idle";
    if (next === workState) return;
    workState = next;
    publish(next === "idle" ? "finished" : next);
  }

  const unsubscribeActivity = monitor.onChange(updateMarker);
  pi.on("session_start", async (_event, ctx) => {
    if (!ctx.hasUI) return;
    if (!attached) {
      attached = true;
      publish("reset");
    }
    monitor.bindSession(ctx);
    updateMarker();
  });

  pi.on("agent_start", async () => {
    parentWorking = true;
    updateMarker();
  });
  pi.on("agent_settled", async () => {
    parentWorking = false;
    updateMarker();
  });
  pi.on("session_before_compact", () => {
    compacting = true;
    updateMarker();
  });
  const endCompaction = () => {
    compacting = false;
    updateMarker();
  };
  pi.on("session_compact", endCompaction);
  pi.on("session_compact_failed", endCompaction);
  pi.on("session_shutdown", async () => {
    if (attached) publish("reset");
    attached = false;
    unsubscribeActivity();
    dispose();
  });
}

export default registerAgentState;
