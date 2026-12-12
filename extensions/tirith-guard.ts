// Pi CLI extension: intercepts bash tool calls and runs tirith security check.
//
// Environment:
//   TIRITH_BIN              — overrides the binary option
//   TIRITH_HOOK_WARN_ACTION — "deny" (default) or "allow"
//   TIRITH_FAIL_OPEN        — "1" to allow on error (default: deny)

import { execFileSync } from "node:child_process";
import { isIPv4 } from "node:net";
import { executablePath } from "./lib/security-path.ts";
import { option } from "./lib/settings.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Returns true if the IP string is in a private/loopback range. */
function isPrivateIP(ip: string): boolean {
  if (!isIPv4(ip)) return false;
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 ||                          // 10.0.0.0/8
    a === 127 ||                         // 127.0.0.0/8 loopback
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT/Tailscale
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
    (a === 192 && b === 168)             // 192.168.0.0/16
  );
}

/** Extract all IPv4 addresses from a string. */
function extractIPs(str: string): string[] {
  return [...str.matchAll(/\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/g)].map(m => m[1]);
}

/** Rule IDs that should be ignored when all IPs in the command are private. */
const PRIVATE_IP_RULES = new Set([
  "raw_ip_url",
  "plain_http_to_sink",
  "private_network_access",
]);

/** Interpreters that use -c or -e for inline code (piped data becomes stdin, not code). */
const INLINE_CODE_INTERPRETERS = /\b(python3?|ruby|perl|node)\b/;
const INLINE_CODE_FLAGS = /\s+-(c|e)\s+/;

/**
 * Check if a pipe_to_interpreter finding is a false positive because the
 * interpreter is invoked with -c/-e (inline code). In that case, piped data
 * is just stdin input to known code, not executable code itself.
 */
function isPipeToInlineCode(command: string): boolean {
  // Find the last pipe segment — that's where the interpreter lives
  const pipeIdx = command.lastIndexOf("|");
  if (pipeIdx === -1) return false;
  const rhs = command.slice(pipeIdx + 1);
  return INLINE_CODE_INTERPRETERS.test(rhs) && INLINE_CODE_FLAGS.test(rhs);
}

/**
 * Filter tirith findings, removing:
 * - private-network-related hits where ALL IPs are private ranges
 * - pipe_to_interpreter hits where the interpreter uses -c/-e (inline code)
 */
function filterFindings(findings: any[], command: string): any[] {
  return findings.filter((f: any) => {
    if (f.rule_id === "insecure_tls_flags" && option("tirith-guard", "ignoreInsecureTls", false)) {
      return false;
    }

    // Filter private-IP rules
    if (option("tirith-guard", "ignorePrivateIp", false) && PRIVATE_IP_RULES.has(f.rule_id)) {
      const ips = extractIPs(command);
      return ips.length === 0 || ips.some(ip => !isPrivateIP(ip));
    }

    // Filter pipe-to-interpreter when interpreter has inline code flag
    if (f.rule_id === "pipe_to_interpreter" && option("tirith-guard", "ignoreInlinePipe", false) && isPipeToInlineCode(command)) {
      return false;
    }

    return true;
  });
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return undefined;

    const command = event.input?.command as string | undefined;
    if (typeof command !== "string" || !command.trim()) return undefined;

    let tirithBin: string;
    try {
      tirithBin = executablePath(process.env.TIRITH_BIN || option<string>("tirith-guard", "binary", ""));
    } catch {
      return { block: true, reason: "tirith: use an absolute path, ~/ or a command on PATH" };
    }
    if (!tirithBin) return { block: true, reason: "tirith: configure tirith-guard.binary" };

    try {
      execFileSync(
        tirithBin,
        ["check", "--json", "--non-interactive", "--shell", "posix", "--", command],
        { timeout: 10_000, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
      );
      // Exit 0 = clean, allow
      return undefined;
    } catch (err: any) {
      // execFileSync throws on non-zero exit or other errors
      if (err.code === "ENOENT") {
        if (process.env.TIRITH_FAIL_OPEN === "1") return undefined;
        return {
          block: true,
          reason: `tirith: ${tirithBin} not found — check the tirith-guard configuration`,
        };
      }

      if (err.killed) {
        if (process.env.TIRITH_FAIL_OPEN === "1") return undefined;
        return { block: true, reason: "tirith: check timed out — blocked for safety" };
      }

      const exitCode: number | undefined = err.status;
      if (exitCode == null) {
        if (process.env.TIRITH_FAIL_OPEN === "1") return undefined;
        return {
          block: true,
          reason: "tirith: unexpected checker error",
        };
      }

      const stdout: string = err.stdout || "";

      // Unexpected exit code
      if (exitCode !== 1 && exitCode !== 2) {
        if (process.env.TIRITH_FAIL_OPEN === "1") return undefined;
        return {
          block: true,
          reason: `tirith: unexpected exit code ${exitCode} — blocked for safety`,
        };
      }

      // Parse findings and filter out private-IP raw_ip_url hits
      let findings: any[] = [];
      let parseError = false;
      if (!stdout.trim()) {
        parseError = true;
      } else {
        try {
          const verdict = JSON.parse(stdout);
          if (!Array.isArray(verdict.findings) || !verdict.findings.length) parseError = true;
          else findings = filterFindings(verdict.findings, command);
        } catch {
          parseError = true;
        }
      }

      // If all findings were filtered out, allow
      if (!parseError && findings.length === 0) return undefined;

      // Exit 2 = warn — check TIRITH_HOOK_WARN_ACTION
      if (exitCode === 2) {
        const warnAction = (process.env.TIRITH_HOOK_WARN_ACTION || "deny").toLowerCase();
        if (!parseError && warnAction === "allow") return undefined;
      }

      // Exit 1 = block, Exit 2 + deny = block
      let reason = "Tirith security check failed";
      if (parseError) {
        reason = "Tirith: missing or invalid findings";
      } else if (findings.length > 0) {
        const parts = findings.map((f: any) => {
          const title = f.title || f.rule_id || "unknown";
          const severity = f.severity || "";
          return severity ? `[${severity}] ${title}` : title;
        });
        reason = "Tirith: " + parts.join("; ");
      }

      return { block: true, reason };
    }
  });
}
