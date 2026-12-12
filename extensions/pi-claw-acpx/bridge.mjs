import { spawn } from "node:child_process";
import { readFile, mkdir, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { acpCommand, bridgeKey, InboundGate, safeEnv, shellQuote, sshArgs, validateConfig } from "./protocol.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export class ClawError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

async function bounded(promise, timeoutMs, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new ClawError("TIMEOUT", message)), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}

export async function readConfig(agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent")) {
  // Keep trusted settings in the user's agent directory, never in the package or project.
  if (!isAbsolute(agentDir)) throw new Error("pi-claw-acpx requires an absolute Pi agent directory");
  const file = join(agentDir, "extensions", "pi-claw-acpx", "config.json");
  let source;
  try { source = await readFile(file, "utf8"); }
  catch (error) {
    if (error.code === "ENOENT") throw new ClawError("NOT_CONFIGURED", "Configure pi-claw-acpx in " + file + " before connecting");
    throw error;
  }
  return validateConfig(JSON.parse(source));
}

async function createRuntime({ config, sessionKey, stateDir, lifecycle, observe }) {
  let module;
  try { module = await import("acpx/runtime"); }
  catch { throw new ClawError("DEPENDENCY_MISSING", "Could not load acpx/runtime; check the toolkit dependency acpx 0.22.0"); }
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  return module.createAcpRuntime({
    cwd: "/", sessionStore: module.createFileSessionStore({ stateDir }),
    agentRegistry: module.createAgentRegistry({ overrides: { "claw-ssh": acpCommand(config, sessionKey) } }),
    permissionMode: "deny-all", nonInteractivePermissions: "deny", fs: false, terminal: false,
    agentProcessEnvAllow: ["SSH_AUTH_SOCK"], mcpServers: [], timeoutMs: config.requestTimeoutMs,
    processLifecycle: lifecycle, onAcpMessage: observe,
  });
}

async function startObserver({ config, sessionKey, onFrame, onFailure, lifecycle }) {
  const source = await readFile(join(here, "remote-observer.mjs"), "utf8");
  const options = JSON.stringify({ packageRoot: config.remotePackage, sessionKey,
    maxMessageChars: config.maxMessageChars, connectTimeoutMs: config.connectTimeoutMs });
  const command = ["env", "OPENCLAW_HIDE_BANNER=1", "OPENCLAW_SUPPRESS_NOTES=1",
    config.remoteNode, "--input-type=module", "-e", source, options].map(shellQuote).join(" ");
  lifecycle.onBeforeSpawn?.();
  const child = spawn(config.sshPath, [...sshArgs(config.host), command], {
    env: safeEnv(), stdio: ["pipe", "pipe", "ignore"],
  });
  let closed = false;
  let buffer = "";
  let readyResolve;
  let readyReject;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  // A caller can disconnect before it starts awaiting ready.
  void ready.catch(() => {});
  const exited = new Promise(resolve => child.once("close", resolve));
  const failed = code => {
    if (closed) return;
    readyReject(new ClawError(code, "OpenClaw observer failed: " + code));
    onFailure(code);
  };
  child.once("spawn", () => {
    try { lifecycle.onSpawned?.({ pid: child.pid }); }
    catch { child.kill("SIGTERM"); failed("OBSERVER_RETIRED"); }
  });
  child.once("error", () => failed("OBSERVER_SSH_FAILED"));
  child.once("close", () => {
    lifecycle.onExit?.({ pid: child.pid });
    failed("OBSERVER_EXITED");
  });
  child.stdin.on("error", () => {});
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    if (closed) return;
    buffer += chunk;
    if (Buffer.byteLength(buffer) > 262144) { failed("OBSERVER_FRAME_TOO_LARGE"); return; }
    let end;
    while ((end = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        const event = JSON.parse(line);
        if (event.type === "ready" && event.sessionKey === sessionKey) readyResolve();
        else if (event.type === "error") failed(/^OBSERVER_[A-Z_]+$/.test(event.code) ? event.code : "OBSERVER_ERROR");
        else onFrame(event);
      } catch { failed("OBSERVER_INVALID_FRAME"); return; }
    }
  });
  return {
    ready,
    async close() {
      if (closed) return;
      closed = true;
      readyReject(new ClawError("CANCELLED", "Observer closed"));
      child.stdin.end();
      await Promise.race([exited, wait(3000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      await Promise.race([exited, wait(1000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await bounded(exited, 2000, "Observer did not exit");
    },
  };
}

export class ClawBridge {
  constructor({ config, piSessionId, lifetimeId = randomUUID(), stateRoot,
    onMessage = () => {}, onStatus = () => {}, onNotice = () => {},
    runtimeFactory = createRuntime, observerFactory = startObserver }) {
    this.config = validateConfig(config);
    this.sessionKey = bridgeKey(config.agentId, piSessionId, lifetimeId);
    this.stateRoot = stateRoot ?? join(homedir(), ".local", "state", "pi-claw-acpx");
    Object.assign(this, { onMessage, onStatus, onNotice, runtimeFactory, observerFactory });
    this.connection = null;
    this.state = "disconnected";
    this.lastError = undefined;
    this.received = 0;
    this.sent = 0;
    this.pids = new Set();
  }
  status() {
    return { state: this.state, host: this.config.host, agentId: this.config.agentId,
      sessionKey: this.sessionKey, sent: this.sent, received: this.received,
      lastError: this.lastError, ownedProcesses: this.pids.size };
  }
  publish(state) { this.state = state; this.onStatus(this.status()); }
  killOwned() { for (const pid of this.pids) { try { process.kill(pid, "SIGTERM"); } catch {} } }
  retire(reason = "Pi session retired") {
    this.retired = true;
    return this.disconnect(reason);
  }
  async removeState(c) {
    // This UUID directory is allocated by this bridge, never supplied by a peer.
    await rm(c.stateDir, { recursive: true, force: true });
  }
  async stopProcesses(c) {
    for (const pid of c.pids) { try { process.kill(pid, "SIGTERM"); } catch {} }
    if (c.pids.size) {
      await wait(250);
      for (const pid of c.pids) { try { process.kill(pid, "SIGKILL"); } catch {} }
      await wait(50);
      if (c.pids.size) this.lastError ??= "PROCESS_CLEANUP_FAILED";
    }
  }
  closeRuntime(c, reason) {
    if (c.runtimeClosing) return c.runtimeClosing;
    c.runtimeClosing = (async () => {
      try {
        if (c.handle) await bounded(c.runtime.close({ handle: c.handle, reason }), 4000, "ACP close timed out");
      } finally {
        try {
          await bounded(Promise.resolve().then(() => c.runtime.shutdown?.()), 4000, "ACP shutdown timed out");
        } finally {
          await this.stopProcesses(c);
          try {
            // Session creation can still be settling when shutdown is requested.
            await bounded(c.setup?.catch(() => {}) ?? Promise.resolve(), 4000, "ACP setup did not settle");
          } finally { await this.removeState(c); }
        }
      }
    })();
    return c.runtimeClosing;
  }
  async connect(signal) {
    if (this.retired) throw new ClawError("RETIRED", "This Pi session's bridge has retired");
    if (signal?.aborted) throw new ClawError("CANCELLED", "Connect cancelled");
    if (this.connection) {
      if (this.state === "connected") return this.status();
      throw new ClawError("BUSY", "Bridge is already connecting, sending, or disconnecting");
    }
    const c = { lifetime: new AbortController(), gate: new InboundGate({ sessionKey: this.sessionKey, ...this.config }),
      stateDir: join(this.stateRoot, randomUUID()), pending: [], pids: new Set() };
    this.connection = c;
    this.lastError = undefined;
    this.publish("connecting");
    const abort = () => { void this.disconnect("Connect cancelled"); };
    signal?.addEventListener("abort", abort, { once: true });
    const lifecycle = {
      onBeforeSpawn: () => {
        if (c.lifetime.signal.aborted) throw new Error("Bridge retired");
      },
      onSpawned: ({ pid }) => {
        this.pids.add(pid);
        c.pids.add(pid);
        if (c.lifetime.signal.aborted) { try { process.kill(pid, "SIGTERM"); } catch {} throw new Error("Bridge retired"); }
      },
      onExit: ({ pid }) => { this.pids.delete(pid); c.pids.delete(pid); },
    };
    const current = () => this.connection === c && !c.lifetime.signal.aborted;
    const onFailure = code => {
      if (!current()) return;
      this.lastError = code;
      this.onNotice("pi-claw-acpx disconnected: " + code);
      void this.disconnect(code);
    };
    const deliver = message => {
      if (!current()) return;
      this.received++;
      this.onMessage(message);
    };
    try {
      c.runtime = await this.runtimeFactory({ config: this.config, sessionKey: this.sessionKey,
        stateDir: c.stateDir, lifecycle, observe: () => {} });
      if (!current()) {
        await bounded(this.closeRuntime(c, "Late runtime retired"), 4000, "Late runtime cleanup timed out");
        throw new ClawError("CANCELLED", "Connect cancelled");
      }
      c.setup = c.runtime.ensureSession({ sessionKey: this.sessionKey, agent: "claw-ssh", mode: "persistent", cwd: "/" });
      c.handle = await bounded(c.setup, this.config.connectTimeoutMs, "ACP connection timed out");
      if (!current()) throw new ClawError("CANCELLED", "Connect cancelled");
      c.observer = await this.observerFactory({ config: this.config, sessionKey: this.sessionKey, lifecycle,
        onFrame: event => {
          if (!current()) return;
          try {
            const message = c.gate.accept(event);
            if (!message) return;
            if (this.state === "connecting") {
              if (c.pending.length >= 16) throw new Error("Connection message buffer full");
              c.pending.push(message);
            } else if (["connected", "sending"].includes(this.state)) {
              // The observer is the only delivery path. ACP never echoes reply text.
              deliver(message);
            }
          } catch { onFailure("INBOUND_LIMIT_OR_DELIVERY_ERROR"); }
        }, onFailure });
      if (!current()) {
        await c.observer.close();
        throw new ClawError("CANCELLED", "Connect cancelled");
      }
      await bounded(c.observer.ready, this.config.connectTimeoutMs, "Gateway observer timed out");
      if (!current()) throw new ClawError("CANCELLED", "Connect cancelled");
      this.publish("connected");
      try { for (const message of c.pending.splice(0)) deliver(message); }
      catch { onFailure("INBOUND_LIMIT_OR_DELIVERY_ERROR"); }
      if (!current()) throw new ClawError("CANCELLED", "Connect cancelled");
      return this.status();
    } catch (error) {
      if (this.connection === c) {
        this.lastError ??= error instanceof ClawError ? error.code : "ACP_CONNECT_FAILED";
        await this.disconnect("Connect failed");
      }
      if (!c.runtime) {
        // A factory may create its state directory and then reject after disconnect.
        await this.stopProcesses(c);
        await this.removeState(c);
      }
      if (error instanceof ClawError) throw error;
      throw new ClawError("ACP_CONNECT_FAILED", "Could not initialize the remote ACP conversation; check SSH and OpenClaw health");
    } finally { signal?.removeEventListener("abort", abort); }
  }
  async send(message, signal) {
    const c = this.connection;
    if (!c || this.state !== "connected" || c.lifetime.signal.aborted) throw new ClawError("NOT_CONNECTED", "Connect pi-claw-acpx first (or wait for the active send)");
    if (typeof message !== "string" || !message.trim() || message.length > this.config.maxMessageChars) throw new ClawError("INVALID_MESSAGE", "Message is empty or exceeds the configured character limit");
    if (signal?.aborted) throw new ClawError("CANCELLED", "Send cancelled");
    this.publish("sending");
    const requestId = randomUUID();
    try {
      const turn = c.turn = c.runtime.startTurn({ handle: c.handle, text: message, mode: "prompt", requestId,
        signal: signal ? AbortSignal.any([signal, c.lifetime.signal]) : c.lifetime.signal,
        assertActive: () => { if (c.lifetime.signal.aborted) throw new Error("Bridge retired"); },
        timeoutMs: this.config.requestTimeoutMs });
      // Consume the ACP stream without injecting it. Only final native Gateway messages enter Pi.
      const consume = (async () => { for await (const _event of turn.events) { /* no reasoning/tool echo */ } })();
      const [result] = await Promise.all([turn.result, consume]);
      c.turn = undefined;
      if (result.status !== "completed") throw new ClawError(result.status === "cancelled" ? "CANCELLED" : "ACP_TURN_FAILED",
        "OpenClaw turn " + result.status + "; do not automatically retry uncertain work");
      this.sent++;
      return { requestId, status: "completed", stopReason: result.stopReason,
        sessionKey: this.sessionKey, replyDelivery: "Final replies arrive separately as OpenClaw peer messages; no duplicate ACP text is returned." };
    } catch (error) {
      if (error instanceof ClawError) throw error;
      await this.disconnect("ACP stream or transport failed");
      throw new ClawError("ACP_TURN_FAILED", "OpenClaw turn failed; inspect the conversation before retrying");
    } finally {
      c.turn = undefined;
      if (this.connection === c && !c.lifetime.signal.aborted) this.publish("connected");
    }
  }
  async disconnect(reason = "Disconnected") {
    const c = this.connection;
    if (!c) return this.status();
    if (c.closing) return c.closing;
    c.lifetime.abort();
    c.pending.length = 0;
    this.publish("disconnecting");
    c.closing = (async () => {
      const operations = [];
      if (c.observer) operations.push(Promise.resolve().then(() => c.observer.close()));
      if (c.turn) operations.push(Promise.resolve().then(() => c.turn.cancel({ reason })));
      if (c.runtime) operations.push(this.closeRuntime(c, reason));
      try {
        const results = await bounded(Promise.allSettled(operations), 7000, "Bridge cleanup timed out");
        if (results.some(result => result.status === "rejected")) this.lastError ??= "CLEANUP_FAILED";
      }
      catch { this.lastError ??= "CLEANUP_TIMEOUT"; }
      await this.stopProcesses(c);
      try { await this.removeState(c); }
      catch { this.lastError ??= "STATE_CLEANUP_FAILED"; }
      if (this.connection === c) { this.connection = null; this.publish("disconnected"); }
      return this.status();
    })();
    return c.closing;
  }
}
