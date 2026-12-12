// Sent through SSH stdin-independent node -e; no files or credentials are copied.
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const output = process.stdout.write.bind(process.stdout);
const emit = value => output(JSON.stringify(value) + "\n");
// OpenClaw's logging is not part of our wire protocol and may include private data.
for (const key of ["log", "info", "warn", "error", "debug"]) console[key] = () => {};
let client;
let stopped = false;
let ready = false;
let subscribing = false;
const pending = [];
let watchdog;
let stopping;

async function stop(code = 0) {
  if (stopping) return stopping;
  stopped = true;
  ready = false;
  clearTimeout(watchdog);
  stopping = (async () => {
    const force = setTimeout(() => process.exit(code || 1), 2500);
    try { await client?.stopAndWait({ timeoutMs: 1500 }); } catch { /* No credential-bearing errors on the wire. */ }
    clearTimeout(force);
    process.exit(code);
  })();
  return stopping;
}
function fail(code) {
  if (stopped) return;
  emit({ type: "error", code });
  void stop(1);
}
function assistantMessage(event, options) {
  if ((!ready && !subscribing) || event?.event !== "chat") return;
  const p = event.payload;
  if (p?.sessionKey !== options.sessionKey || p.state !== "final") return;
  const message = p.message;
  if (!message || message.role !== "assistant" || !Array.isArray(message.content)) return;
  // Never relay reasoning, tool inputs, tool results, or other transcript messages.
  const text = message.content.filter(block => block?.type === "text" && typeof block.text === "string")
    .map(block => block.text).join("\n");
  if (!text.trim() || (!p.runId && !message.id)) return;
  const truncated = text.length > options.maxMessageChars;
  const frame = { type: "message", sessionKey: options.sessionKey,
    runId: typeof p.runId === "string" ? p.runId : undefined,
    messageId: typeof message.id === "string" ? message.id : undefined,
    digest: createHash("sha256").update(text).digest("hex"),
    text: truncated ? text.slice(0, options.maxMessageChars) + "\n[message truncated]" : text,
    truncated };
  if (ready) emit(frame);
  else if (pending.length < 16) pending.push(frame);
  else fail("OBSERVER_EARLY_MESSAGE_OVERFLOW");
}

process.once("SIGTERM", () => void stop());
process.once("SIGINT", () => void stop());
process.stdin.on("data", () => {});
process.stdin.once("end", () => void stop());
process.stdin.once("error", () => void stop(1));
process.stdout.once("error", () => void stop(1));
process.stdin.resume();

try {
  const options = JSON.parse(process.argv[1]);
  if (!/^\/[^\0\r\n]+$/.test(options.packageRoot) ||
      !/^agent:[a-z0-9_-]+:pi-claw-acpx:[a-z0-9_-]+:[a-z0-9_-]+$/.test(options.sessionKey) ||
      !Number.isInteger(options.maxMessageChars) || options.maxMessageChars < 100 || options.maxMessageChars > 64000) {
    throw new Error("Invalid observer options");
  }
  const sdk = name => import(pathToFileURL(options.packageRoot + "/dist/plugin-sdk/" + name + ".js").href);
  const { captureRuntimeConfigAsyncReader, readRuntimeConfig } = await sdk("runtime-config-snapshot");
  const { GatewayClient, resolveGatewayAuth } = await sdk("gateway-runtime");
  const { resolveGatewayPort } = await sdk("gateway-config-runtime");
  await captureRuntimeConfigAsyncReader()();
  const config = readRuntimeConfig();
  if (config.gateway?.mode === "remote" || config.gateway?.tls?.enabled) {
    fail("OBSERVER_REQUIRES_LOCAL_NON_TLS_GATEWAY");
  } else {
    const auth = resolveGatewayAuth({ authConfig: config.gateway?.auth ?? {}, env: process.env });
    if (!auth.token && !auth.password && auth.mode !== "none") throw new Error("No resolved gateway credentials");
    watchdog = setTimeout(() => fail("OBSERVER_CONNECT_TIMEOUT"), options.connectTimeoutMs);
    client = new GatewayClient({
      url: "ws://127.0.0.1:" + resolveGatewayPort(config, process.env),
      token: auth.token, password: auth.password,
      clientName: "cli", clientDisplayName: "pi-claw-acpx observer", clientVersion: "0.1.0",
      mode: "cli", scopes: ["operator.read"], sharedStateMode: "read-only",
      caps: ["session-scoped-events", "chat-only-assistant-text"],
      onHelloOk: () => {
        void (async () => {
          subscribing = true;
          const ack = await client.request("sessions.messages.subscribe", {
            key: options.sessionKey, subscriptionId: "pi-claw-acpx",
          });
          if (stopped) return;
          if (ack.key !== options.sessionKey) throw new Error("Unexpected subscription target");
          ready = true;
          clearTimeout(watchdog);
          emit({ type: "ready", sessionKey: options.sessionKey });
          for (const frame of pending.splice(0)) emit(frame);
        })().catch(() => fail("OBSERVER_SUBSCRIBE_FAILED"));
      },
      onEvent: event => {
        if (stopped) return;
        if (event.event === "socket.drain" && event.payload?.sessionKey === options.sessionKey) {
          fail("OBSERVER_SESSION_REPLACED");
          return;
        }
        assistantMessage(event, options);
      },
      onConnectError: () => fail("OBSERVER_CONNECT_FAILED"),
      onGap: () => fail("OBSERVER_EVENT_GAP"),
      onClose: () => {
        if (stopped) return;
        // Fail closed rather than silently miss messages or reopen a retired session.
        fail("OBSERVER_CONNECTION_LOST");
      },
    });
    if (!stopped) client.start();
  }
} catch {
  fail("OBSERVER_INITIALIZATION_FAILED");
}
