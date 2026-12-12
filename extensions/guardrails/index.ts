import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardrailsSettings } from "./commands/settings-command";
import { configLoader } from "./config";
import { setupGuardrailsHooks } from "./hooks";
import { bindSessionPolicy } from "./session-policy";
import { pendingWarnings } from "./utils/warnings";

/**
 * Guardrails Extension
 *
 * Security hooks to prevent potentially dangerous operations:
 * - policies: File access policies with per-rule protection levels
 * - permission-gate: Prompts for confirmation on dangerous commands
 *
 * Toolchain features (preventBrew, preventPython, enforcePackageManager,
 * packageManager) have been moved to @aliou/pi-toolchain. Old configs
 * containing these fields are auto-migrated on first load.
 *
 * Configuration:
 * - Global: ~/.pi/agent/extensions/guardrails.json
 * - Project: .pi/extensions/guardrails.json
 * - Command: /guardrails:settings
 */
export default function (pi: ExtensionAPI) {
  bindSessionPolicy(pi, configLoader, {
    install: (config) => setupGuardrailsHooks(pi, config),
    registerSettings: registerGuardrailsSettings,
    warnings: pendingWarnings,
  });
}
