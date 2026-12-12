// Pi CLI extension: intercepts bash tool calls and screens any package
// installer invocation against AI-hallucinated / slopsquat package names.
//
// Configure a checker or explicitly select the bundled registry client.
// Environment:
//   SLOPCHECK_BIN          overrides the checker option
//   SLOPGUARD              "0" disables the check globally (matches the
//                          interactive shell bypass)
//   SLOPGUARD_FAIL_OPEN    "1" allows on internal error (default: deny)

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { option } from "./lib/settings.ts";
import { executablePath } from "./lib/security-path.ts";

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, _ctx) => {
    if (event.toolName !== "bash") return undefined;

    if (process.env.SLOPGUARD === "0") return undefined;

    const command = event.input?.command as string | undefined;
    if (typeof command !== "string" || !command.trim()) return undefined;

    const checker = process.env.SLOPCHECK_BIN || option<string>("slopguard", "checker", "");
    if (!checker && !option("slopguard", "useBundledChecker", false)) {
      return { block: true, reason: "slopguard: configure checker or opt into useBundledChecker" };
    }
    let binary: string;
    try {
      binary = executablePath(checker || option<string>("slopguard", "python", "python3"));
    } catch {
      return { block: true, reason: "slopguard: use an absolute path, ~/ or a command on PATH" };
    }
    if (!binary) return { block: true, reason: "slopguard: configure slopguard.python" };
    const args = checker ? [command] : [
      "-I", fileURLToPath(new URL("../bin/slopcheck", import.meta.url)), command,
    ];

    try {
      execFileSync(binary, args, {
        timeout: 60_000,
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      // Exit 0 — allow.
      return undefined;
    } catch (err: any) {
      if (err.code === "ENOENT") {
        if (process.env.SLOPGUARD_FAIL_OPEN === "1") return undefined;
        return {
          block: true,
          reason: `slopguard: ${binary} not found — check the slopguard configuration`,
        };
      }

      if (err.killed) {
        if (process.env.SLOPGUARD_FAIL_OPEN === "1") return undefined;
        return {
          block: true,
          reason: "slopguard: slopcheck timed out — blocked for safety",
        };
      }

      const exitCode: number | undefined = err.status;
      if (exitCode == null) {
        if (process.env.SLOPGUARD_FAIL_OPEN === "1") return undefined;
        return {
          block: true,
          reason: "slopguard: unexpected checker error",
        };
      }

      // slopcheck exits 0 (allow) or 2 (block). Anything else is unexpected.
      if (exitCode !== 2) {
        if (process.env.SLOPGUARD_FAIL_OPEN === "1") return undefined;
        return {
          block: true,
          reason: `slopguard: slopcheck unexpected exit ${exitCode} — blocked for safety`,
        };
      }

      // Exit 2 — slopcheck wants the install blocked. Surface its stderr
      // (per-package phantom-guard verdicts + the block summary) so the
      // model sees exactly which package tripped the check and why.
      const stderr: string = (err.stderr || "").toString().trim();
      const reason = stderr
        ? `slopguard blocked package install:\n${stderr}`
        : "slopguard: package install blocked (no detail)";
      return { block: true, reason };
    }
  });
}
