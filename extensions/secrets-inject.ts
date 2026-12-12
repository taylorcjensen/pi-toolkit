import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createLocalBashOperations } from "@earendil-works/pi-coding-agent";
import { option } from "./lib/settings.ts";
import { configuredPath } from "./lib/security-path.ts";
import { getSecretNames, getSecrets, loadSecrets } from "./lib/secrets-loader.ts";

function reloadSecretsIntoProcessEnv(): number {
  const secrets = loadSecrets();
  Object.assign(process.env, secrets);
  return Object.keys(secrets).length;
}

function formatReloadMessage(count: number): { message: string; level: "info" | "warning" } {
  return count > 0
    ? { message: `secrets-inject: reloaded ${count} secret(s)`, level: "info" }
    : { message: "secrets-inject: no exports found; check the secrets-inject.file option", level: "warning" };
}

export default function (pi: ExtensionAPI) {
  if (!configuredPath("secrets-inject", "file")) return;
  reloadSecretsIntoProcessEnv();

  pi.on("session_start", async (event, ctx) => {
    if (event.reason !== "reload") return;
    const count = reloadSecretsIntoProcessEnv();
    const notice = formatReloadMessage(count);
    ctx.ui.notify(notice.message, notice.level);
  });

  // System prompt note listing available secret names
  pi.on("before_agent_start", async (event) => {
    if (!option("secrets-inject", "listNames", false)) return;
    const names = getSecretNames();
    if (names.length === 0) return;

    const note = [
      "",
      "## Secrets (auto-injected as bash env vars)",
      `Available: ${names.join(", ")}`,
      "Use $NAME directly in bash commands. Never echo, print, or display secret values.",
      "Never read or source the configured secrets file. Do not rely on redaction to protect logs, local sessions, or every model request.",
    ].join("\n");

    return { systemPrompt: event.systemPrompt + note };
  });

  // Inject secrets into user `!cmd` invocations while preserving the user's configured shell.
  pi.on("user_bash", () => {
    const shellPath = configuredPath("secrets-inject", "shellPath");
    if (!shellPath) return;
    const localOps = createLocalBashOperations({ shellPath });
    return {
      operations: {
        exec: async (command: string, execCwd: string, options: any) => {
          // With no override Pi builds its managed PATH from process.env,
          // which already contains the injected exports.
          if (options.env == null) return localOps.exec(command, execCwd, options);
          return localOps.exec(command, execCwd, {
            ...options,
            env: { ...options.env, ...getSecrets() },
          });
        },
      },
    };
  });

  // Reload command
  pi.registerCommand("secrets-reload", {
    description: "Reload configured exports and refresh injected env vars",
    handler: async (_args, ctx) => {
      const count = reloadSecretsIntoProcessEnv();
      const notice = formatReloadMessage(count);
      ctx.ui.notify(notice.message, notice.level);
    },
  });
}
