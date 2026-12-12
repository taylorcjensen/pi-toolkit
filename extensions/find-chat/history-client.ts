import { lstatSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const defaultAgent = join(homedir(), ".pi/agent");
const agent = resolve((process.env.PI_CODING_AGENT_DIR || defaultAgent).replace(/^~(?=\/|$)/u, () => homedir()));
export const historyDirectory = join(agent === defaultAgent ? join(homedir(), ".pi") : agent, "session-history");
export const historySocket = join(historyDirectory, "history.sock");

class HistoryNotListening extends Error {}

/** Wait briefly for startup/handoff, but never replay a request already sent. */
export async function historyCall<T = Record<string, unknown>>(
  op: string, params: Record<string, unknown> = {}, signal?: AbortSignal, fresh = false,
): Promise<T> {
  const deadline = performance.now() + 6_000;
  for (;;) {
    signal?.throwIfAborted();
    try { return await requestOnce<T>(op, params, signal, fresh); }
    catch (error) {
      if (!(error instanceof HistoryNotListening)) throw error;
      if (performance.now() >= deadline) {
        throw new Error("History worker unavailable. Run /session-history-start to check setup.");
      }
      await delay(150, undefined, { signal });
    }
  }
}

/** One request per private connection; only the worker owns database writes. */
function requestOnce<T>(op: string, params: Record<string, unknown>, signal: AbortSignal | undefined, fresh: boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const directory = lstatSync(historyDirectory, { throwIfNoEntry: false });
    if (!directory) return reject(new HistoryNotListening());
    if (!directory.isDirectory() || directory.uid !== process.getuid?.() || (directory.mode & 0o077)) {
      return reject(new Error("Use a private history directory owned by this user (mode 0700)."));
    }
    const endpoint = lstatSync(historySocket, { throwIfNoEntry: false });
    if (!endpoint) return reject(new HistoryNotListening());
    if (!endpoint.isSocket() || endpoint.uid !== directory.uid) return reject(new Error("Unsafe history socket."));
    const socket = createConnection({ path: historySocket });
    const chunks: Buffer[] = [];
    let size = 0;
    let finished = false;
    let connected = false;
    const finish = (error?: Error, value?: T) => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener("abort", abort);
      socket.destroy();
      if (error) reject(error); else resolve(value as T);
    };
    const abort = () => finish(new Error("History request cancelled"));
    signal?.addEventListener("abort", abort, { once: true });
    socket.setTimeout(500, () => finish(connected
      ? new Error("History import is still running; use /session-search-status.") : new HistoryNotListening()));
    socket.on("connect", () => {
      connected = true;
      socket.setTimeout(125_000);
      socket.write(JSON.stringify({ op, params, fresh }) + "\n");
    });
    socket.on("data", chunk => {
      size += chunk.length;
      if (size > 128_000) return finish(new Error("History response too large; request fewer rows."));
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    socket.on("end", () => {
      try {
        const reply = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (reply.ok !== true) return finish(new Error(String(reply.error || "History query failed")));
        finish(undefined, reply.result);
      } catch { finish(new Error("Invalid history service response")); }
    });
    socket.on("error", (error: NodeJS.ErrnoException) => {
      if (!connected && (error.code === "ENOENT" || error.code === "ECONNREFUSED")) finish(new HistoryNotListening());
      else finish(new Error(connected ? "History worker disconnected." : `Could not reach history socket (${error.code ?? "unknown error"}).`));
    });
    socket.on("close", () => { if (!finished) finish(new Error("History service disconnected.")); });
  });
}
