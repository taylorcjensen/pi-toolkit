import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { configLoader, ResolvedConfig } from "./config";

type Context = Pick<ExtensionContext, "cwd" | "sessionManager" | "isProjectTrusted">;
type Loader = Pick<typeof configLoader, "load" | "loadProject" | "getConfig" | "drainMessages">;

// Settings 0.24 loads project policy only after Pi supplies the trust decision. Hooks
// compile their patterns and keep per-session approvals, so replace (don't append)
// those hooks on each session start. No tool may run on the previous policy meanwhile.
export function bindSessionPolicy(pi: ExtensionAPI, loader: Loader, options: {
  install: (config: ResolvedConfig) => () => void;
  registerSettings: (api: ExtensionAPI) => void;
  warnings: string[];
}): void {
  let active: { id: string; cwd: string; trusted: boolean; enabled: boolean } | undefined;
  let remove: (() => void) | undefined;
  let serial = Promise.resolve();
  let revision = 0;
  let registered = false;
  const current = (ctx: Context) => active !== undefined && active.id === ctx.sessionManager.getSessionId() &&
    active.cwd === ctx.cwd && active.trusted === ctx.isProjectTrusted();
  const invalidate = () => { ++revision; active = undefined; remove?.(); remove = undefined; };
  const pending = "Guardrails has no loaded policy for this session and project trust state.";
  pi.on("tool_call", (_event, ctx) => { if (!current(ctx)) return { block: true, reason: pending }; });
  pi.on("session_shutdown", invalidate);
  pi.on("session_start", (_event, ctx) => {
    invalidate();
    const mine = revision;
    const job = serial.then(async () => {
      if (mine !== revision) return;
      const scope = { id: ctx.sessionManager.getSessionId(), cwd: ctx.cwd, trusted: ctx.isProjectTrusted() };
      await loader.load(); // clear memory/session exceptions before binding the new project
      if (mine !== revision) return;
      await loader.loadProject(ctx);
      if (mine !== revision) return;
      const messages = loader.drainMessages();
      if (messages.some(m => m.startsWith("[settings] Failed to parse config") || /^\[settings\] Migration .* failed for /.test(m))) {
        throw new Error("Guardrails configuration could not be parsed or migrated; tool calls remain blocked.");
      }
      if (scope.trusted !== ctx.isProjectTrusted() || scope.cwd !== ctx.cwd || scope.id !== ctx.sessionManager.getSessionId()) return;
      const config = loader.getConfig();
      if (config.enabled) {
        remove = options.install(config);
        if (!registered) {
          // A command registered in an earlier enabled session cannot open or write
          // settings for a later disabled session (or one still loading).
          options.registerSettings({ ...pi, registerCommand(name, command) {
            pi.registerCommand(name, { ...command, async handler(args, commandCtx) {
              if (!current(commandCtx) || !active?.enabled) return;
              return command.handler(args, commandCtx);
            }});
          }});
          registered = true;
        }
      }
      active = { ...scope, enabled: config.enabled };
      for (const message of [...messages, ...options.warnings.splice(0)]) ctx.ui.notify(message, "warning");
    });
    serial = job.catch(() => {}); // allow a later session to recover; this session receives the error
    return job;
  });
}
