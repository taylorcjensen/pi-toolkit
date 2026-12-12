import { spawn, type ChildProcess } from "node:child_process";
import { lstat, open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { watchIntercomOwner } from "../lib/intercom-owner.ts";
import { option } from "../lib/settings.ts";

const stateDir = join(homedir(), ".pi/trakt-mcp");
const workerScript = fileURLToPath(new URL("./worker.py", import.meta.url));
const description = "Trakt movies, shows, history, ratings, watchlists, recommendations, check-ins, and account authentication.";
type Endpoint = { port: number; token: string };

async function readyEndpoint(signal?: AbortSignal): Promise<Endpoint | undefined> {
  try {
    const dir = await lstat(stateDir);
    if (!dir.isDirectory() || dir.uid !== process.getuid?.() || (dir.mode & 0o077)) return;
    const file = await open(join(stateDir, "endpoint.json"), "r");
    let endpoint: Endpoint;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) || stat.size > 512) return;
      endpoint = JSON.parse(await file.readFile("utf8"));
    } finally { await file.close(); }
    if (!Number.isInteger(endpoint.port) || endpoint.port < 1 || endpoint.port > 65535 ||
        typeof endpoint.token !== "string" || !/^[\w-]{43}$/.test(endpoint.token)) return;
    const timeout = AbortSignal.timeout(500);
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/ready`, {
      headers: { Authorization: `Bearer ${endpoint.token}` }, redirect: "error",
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    await response.body?.cancel();
    if (response.status === 204) return endpoint;
  } catch {
    // No live, locally authenticated worker yet.
  }
}

function startWorker(): ChildProcess {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["HOME", "USER", "PATH", "TMPDIR", "LANG", "LC_ALL", "UV_CACHE_DIR",
    "TRAKT_CLIENT_ID", "TRAKT_CLIENT_SECRET", "TRAKT_AUTH_TOKEN_PATH"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  // Only this one child runs the upstream package. Closing stdin revokes its
  // lifetime lease even if the elected Pi crashes. No Trakt token goes over Intercom.
  const child = spawn("uvx", ["--from", "trakt-mcp@0.11.2", "python", workerScript, stateDir], {
    env, stdio: ["pipe", "ignore", "ignore"],
  });
  child.on("error", () => {});
  child.stdin?.on("error", () => {});
  child.unref();
  return child;
}

export default function traktMcp(pi: ExtensionAPI) {
  let worker: ChildProcess | undefined;
  let ownerLifetime: AbortController | undefined;
  let checking = false;
  let nextAttemptAt = 0;
  let stopChannel: (() => void) | undefined;
  let requestOwner: ((payload: unknown) => void) | undefined;
  let endpoint: Endpoint | undefined;

  async function wakeWorker() {
    const owner = ownerLifetime;
    if (!owner || checking || worker || Date.now() < nextAttemptAt) return;
    checking = true;
    try {
      if (await readyEndpoint(owner.signal) || owner.signal.aborted || !process.env.TRAKT_CLIENT_ID) return;
      const child = startWorker();
      worker = child;
      child.once("close", () => {
        if (worker !== child) return;
        worker = undefined;
        nextAttemptAt = Date.now() + 750;
      });
    } finally { checking = false; }
  }

  pi.on("session_start", (_event, ctx) => {
    stopChannel = watchIntercomOwner(pi.events, {
      namespace: "trakt-mcp/worker/v1",
      sessionId: ctx.sessionManager.getSessionId(),
      ownerEligible: Boolean(process.env.TRAKT_CLIENT_ID),
      startOwner() {
        const lifetime = new AbortController();
        ownerLifetime = lifetime;
        return () => {
          lifetime.abort();
          ownerLifetime = undefined;
          worker?.stdin?.destroy();
        };
      },
      onRequester(request) { requestOwner = request; },
      onRequest(payload) { if (payload === "wake") void wakeWorker(); },
    });
  });
  pi.on("session_shutdown", () => {
    stopChannel?.();
    stopChannel = undefined;
    requestOwner = undefined;
    endpoint = undefined;
  });

  async function connect(signal?: AbortSignal) {
    if (!process.env.TRAKT_CLIENT_ID && !option("trakt-mcp", "useSharedAccount", false)) {
      throw new Error("Set TRAKT_CLIENT_ID or explicitly allow an existing account with options.trakt-mcp.useSharedAccount.");
    }
    if (typeof pi.getMcpServers !== "function" || typeof pi.registerMcpServer !== "function") {
      throw new Error("Trakt requires Pi with native MCP registration and codemode support.");
    }
    if (pi.getMcpServers().some(server => server.name === "trakt") && !endpoint) {
      throw new Error("Another extension already registered Trakt MCP.");
    }
    const deadline = performance.now() + 22_000;
    let nextWake = 0;
    for (;;) {
      signal?.throwIfAborted();
      const ready = await readyEndpoint(signal);
      signal?.throwIfAborted();
      if (ready) {
        if (endpoint?.port !== ready.port || endpoint.token !== ready.token) {
          try {
            pi.registerMcpServer("trakt", {
              url: `http://127.0.0.1:${ready.port}/mcp`, exposure: "codemode", description,
              headers: { Authorization: `Bearer ${ready.token}` },
            });
          } catch {
            throw new Error("Pi could not register the Trakt worker. Check native MCP support.");
          }
          endpoint = ready;
        }
        // Pi's late MCP registration starts asynchronously. Don't report ready
        // until its native connection has actually exposed the tools.
        while (!pi.getAllTools().some(tool => tool.name.startsWith("mcp__trakt__") && tool.exposure !== "hidden")) {
          if (performance.now() >= deadline) throw new Error("Trakt worker is up, but Pi did not expose its MCP tools. Check /mcp.");
          await delay(100, undefined, { signal });
        }
        return;
      }
      if (performance.now() >= deadline) {
        throw new Error("No elected Trakt worker became ready. Check pi-intercom, uvx, and TRAKT_CLIENT_ID.");
      }
      if (performance.now() >= nextWake) {
        try { requestOwner?.("wake"); } catch { /* Election or reconnection may still be in progress. */ }
        nextWake = performance.now() + 750;
      }
      await delay(150, undefined, { signal });
    }
  }

  pi.registerTool({
    name: "trakt_connect",
    label: "Connect to Trakt",
    description: `${description} Call this first when the user needs Trakt. It starts or reuses the shared MCP worker on demand. Then discover its tools with codemode using the mcp__trakt namespace.`,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: Type.Object({}),
    async execute(_id, _params, signal) {
      await connect(signal);
      return { content: [{ type: "text", text: "Trakt MCP is available. Discover tools in the mcp__trakt namespace." }], details: {} };
    },
  });
  pi.registerCommand("trakt-connect", {
    description: "Connect to the shared Trakt MCP on demand",
    async handler(_args, ctx) {
      try { await connect(ctx.signal); ctx.ui.notify("Trakt MCP is available.", "info"); }
      catch (error) { ctx.ui.notify(String(error), "warning"); }
    },
  });

  // If a pane already knows a native Trakt tool, refresh its transport after
  // owner loss/idle shutdown. Unrelated tool discovery must remain cold.
  pi.on("tool_call", async (event, ctx) => {
    if (!event.toolName.startsWith("mcp__trakt__") && !(event.toolName === "codemode" &&
        typeof event.input.code === "string" && /\bmcp__trakt__\w+/.test(event.input.code))) return;
    try { await connect(ctx.signal); }
    catch (error) { return { block: true, reason: String(error) }; }
  });
}
