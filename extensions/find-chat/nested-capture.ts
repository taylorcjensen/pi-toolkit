import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const policy = JSON.parse(readFileSync(new URL("./history-policy.json", import.meta.url), "utf8")) as {
  excludedTools: string[]; wrappers: string[]; privateKeys: string[]; credentialKeys: string[];
};
const excluded = new Set([...policy.excludedTools, ...policy.wrappers]);
const privateKeys = new Set(policy.privateKeys);
const credentialKeys = new Set(policy.credentialKeys);
export const normalizeTool = (name: string) => name.split(/[.:/]|__/u).at(-1)!.toLowerCase();

export function keepNested(name: string, args: Record<string, unknown>, cwd = process.cwd(), sessionDir?: string): boolean {
  const normalized = normalizeTool(name);
  if (!normalized || excluded.has(normalized)) return false;
  if (normalized === "read") {
    // read-dir-ls strips one @ before its URL/path helpers strip another.
    const path = String(args?.path ?? "").replace(/^@{1,2}/u, "");
    if (/^https?:\/\//iu.test(path)) return false;
    const candidates = [path, resolve(cwd, path.startsWith("~/") ? homedir() + path.slice(1) : path)];
    try { candidates.push(realpathSync(candidates[1])); } catch { /* Missing files still get lexical filtering. */ }
    for (const root of [sessionDir, process.env.PI_SESSION_DIR, process.env.PI_SESSION_ARCHIVE_DIR]) {
      if (!root) continue;
      const absolute = resolve(root.startsWith("~/") ? homedir() + root.slice(1) : root);
      const roots = [absolute];
      try { roots.push(realpathSync(absolute)); } catch { /* Lexical filtering still applies. */ }
      if (candidates.some(file => file.endsWith(".jsonl") && roots.some(dir => file.startsWith(dir + sep)))) return false;
    }
    if (candidates.some(value => /(?:^|[\\/])(sessions|sessions-archive|session-history)(?:[\\/]|$)/iu.test(value))) return false;
  }
  return true;
}

// Values come from Pi's injected environment, never a credential file. Native
// redaction also marks persisted sensitive strings with combining strikethrough.
export function cleanNested(value: unknown): unknown {
  const secrets = Object.entries(process.env).filter(([key,v]) => v?.trim() && /KEY|TOKEN|PASSWORD|SECRET|WEBHOOK|HUGGING_FACE|_USER|USERNAME|_URL|_API$/u.test(key))
    .map(([,v]) => v!).sort((a,b) => b.length-a.length);
  const pattern = secrets.length ? new RegExp(secrets.map(v => v.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&")).join("|"),"gu") : undefined;
  function visit(item: unknown): unknown {
    if (typeof item === "string") {
      const marked = item.replace(/(?:[^\n]\u0336)+/gu,"[REDACTED]");
      return pattern ? marked.replace(pattern,"[REDACTED]") : marked;
    }
    if (Array.isArray(item)) return item.map(visit);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item)
      .filter(([key]) => !privateKeys.has(key.toLowerCase()))
      .map(([key,v]) => [key,credentialKeys.has(key.toLowerCase()) ? "[REDACTED]" : visit(v)]));
    return item;
  }
  return visit(value);
}

/** Standard custom entries preserve allowed child results without changing Pi's
 * transcript format or model context. Never keep the wrapper script/output. */
export function registerNestedCapture(pi: ExtensionAPI) {
  const calls = new Map<string, { name: string; args: Record<string, unknown>; parent: string; cwd: string; root?: string }>();
  pi.on("tool_execution_start", (event, ctx) => {
    if (!("parentToolCallId" in event) || typeof event.parentToolCallId !== "string" || !event.parentToolCallId) return;
    calls.set(event.toolCallId, { name: event.toolName, args: event.args as Record<string, unknown>, parent: event.parentToolCallId, cwd: ctx?.cwd ?? process.cwd(), root: ctx?.sessionManager?.getSessionDir?.() });
  });
  pi.on("tool_execution_end", event => {
    const call = calls.get(event.toolCallId);
    calls.delete(event.toolCallId);
    if (!call || !keepNested(call.name,call.args,call.cwd,call.root)) return;
    const result = event.result as { content?: {type:string;text?:string}[] };
    pi.appendEntry("session-history:nested-v1", cleanNested({
      id: event.toolCallId, name: normalizeTool(call.name), arguments: call.args,
      parentToolCallId: call.parent, isError: event.isError,
      content: (result?.content ?? []).filter(b => b.type === "text").map(b => ({ type: "text", text: b.text ?? "" })),
    }));
  });
  pi.on("session_shutdown", () => calls.clear());
}
