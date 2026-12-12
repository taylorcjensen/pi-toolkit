import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { option } from "../lib/settings.ts";

// Own the routing rules for these tools. Keep the package's schemas, detailed help and handlers.
const guidelines: Record<string, string[]> = {
  exec_command: [
    "Use native Bash for one-shot commands, installations and credential-bearing requests. Its hooks do not cover managed terminals; do not switch routes to bypass a refusal.",
    option("unified-exec", "persistentGuideline", "Use exec_command for headless jobs. Poll finite jobs with write_stdin; use short interactive yields and check the matching output before dependent input."),
    "Leave on_exit at none unless the user explicitly requests a wake for a finite job. Disarm a stale wake with set_on_exit, not kill_session.",
  ],
  write_stdin: [
    "A yield or interrupted wait is not completion. Handle user steering before continuing. Reserve yield_until for an explicitly requested wait on a finite, noninteractive job; never use it for a prompt, server or watcher.",
  ],
  set_on_exit: [],
};

export default async function (pi: ExtensionAPI) {
  const entry = join(getAgentDir(), "npm", "node_modules", "pi-unified-exec", "src", "index.ts");
  if (!existsSync(entry)) throw new Error("Install pi-unified-exec in the agent npm environment before using this bridge.");
  const { default: unifiedExec } = await import(pathToFileURL(entry).href) as { default: (api: ExtensionAPI) => void };
  unifiedExec({
    ...pi,
    registerFlag(name, options) {
      // Keep native Bash available with its command-specific safety hooks.
      pi.registerFlag(name, name === "keep-builtin-bash" && options.type === "boolean" ? {
        ...options,
        default: true,
        description: "Keep guarded Bash alongside managed terminals (enabled by default in this setup).",
      } : options);
    },
    registerTool(tool) {
      const local = guidelines[tool.name];
      pi.registerTool(local ? { ...tool, promptGuidelines: local } : tool);
    },
  });
}
