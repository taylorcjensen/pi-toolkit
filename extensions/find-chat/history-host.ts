import { spawn, type ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import { createConnection } from "node:net";
import { isAbsolute, join } from "node:path";
import { option } from "../lib/settings.ts";
import { fileURLToPath } from "node:url";
import { historyDirectory, historySocket } from "./history-client.ts";

export const historyScript = fileURLToPath(new URL("./history.py", import.meta.url));

export function historyRuntime() {
  const script = realpathSync(historyScript);
  const base = option("find-chat", "python", "python3");
  const embeddings = option("find-chat", "embeddings", false);
  const venv = option("find-chat", "venv", embeddings ? join(historyDirectory, "venv") : "");
  if (venv && !isAbsolute(venv)) throw new Error("find-chat.venv must be an absolute path");
  return { script, base, venv, python: venv ? join(venv, "bin/python") : base };
}

function hasListener(): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection(historySocket);
    const finish = (available: boolean) => { socket.destroy(); done(available); };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(500, () => finish(false));
  });
}

/** The worker's flock arbitrates concurrent hosts, including separate Intercom pools. */
export function hostHistory(): () => void {
  let stopped = false;
  let worker: ChildProcess | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function later(delay = 1_000) {
    if (!stopped) retry = setTimeout(() => void ensureWorker(), delay).unref();
  }

  async function ensureWorker() {
    const serving = await hasListener();
    if (stopped) return;
    if (serving) return later(); // Another pool (or the outgoing owner) still has the lock.
    try {
      const { script, python } = historyRuntime();
      const shell = option("find-chat", "loginShell", "");
      const args = [script, "--home", historyDirectory, "serve", "--owner-stdin"];
      // stdin is a lifetime pipe, not an IPC transport; it closes even on a Pi crash.
      const child = spawn(shell || python, shell ? ["-lc", 'exec "$@"', "pi-history", python, ...args] : args,
        { stdio: ["pipe", "ignore", "ignore"] });
      worker = child;
      child.on("error", () => {}); // close schedules recovery, including on spawn failure.
      child.stdin?.on("error", () => {});
      child.once("close", (code, signal) => {
        if (worker === child) worker = undefined;
        later(code && !signal ? 3_000 : 1_000);
      });
      child.unref();
    } catch {
      later(3_000);
    }
  }

  void ensureWorker();
  return () => {
    stopped = true;
    clearTimeout(retry);
    worker?.stdin?.destroy();
  };
}
