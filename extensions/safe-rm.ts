import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isToolCallEventType } from "@earendil-works/pi-coding-agent";

import { configuredPath } from "./lib/security-path.ts";

/**
 * Block detected rm commands unless a recovery directory is configured.
 * Only rewrite simple paths and globs. This is not a shell parser.
 */
export default function (pi: ExtensionAPI) {
  let trashDir = "";
  try {
    trashDir = configuredPath("safe-rm", "trashDir");
  } catch {
    // Invalid configuration must still register the blocking hook.
  }
  const RM_COMMAND_RE = /^(\s*)rm\s+(.*)/;

  const SHORT_FLAGS = new Set([
    "-r", "-R", "-f", "-d", "-v",
  ]);
  const LONG_FLAGS = new Set([
    "--recursive", "--force", "--dir", "--verbose",
  ]);
  const COMBINED_SHORT_RE = /^-[rRfdv]+$/;
  const GLOB_RE = /[*?[]/;

  function shellEscape(p: string): string {
    return `'${p.replace(/'/g, "'\\''")}'`;
  }

  /**
   * Replace every quoted region (single, double, backtick) and backslash
   * escape with spaces, so a regex pass over the result can't be fooled
   * by shell metacharacters that live inside string literals.
   */
  function stripQuotedRegions(line: string): string {
    let out = "";
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === "\\" && !inSingle && i + 1 < line.length) {
        out += "  ";
        i++;
        continue;
      }
      if (ch === "'" && !inDouble && !inBacktick) {
        inSingle = !inSingle;
        out += " ";
        continue;
      }
      if (ch === '"' && !inSingle && !inBacktick) {
        inDouble = !inDouble;
        out += " ";
        continue;
      }
      if (ch === "`" && !inSingle) {
        inBacktick = !inBacktick;
        out += " ";
        continue;
      }
      if (inSingle || inDouble || inBacktick) {
        out += " ";
        continue;
      }
      out += ch;
    }
    return out;
  }

  /** Does this line contain rm in a command position (not inside strings)? */
  function lineHasRmCommand(line: string): boolean {
    const trimmed = stripQuotedRegions(line).trimStart();
    // rm at start of line (with optional sudo)
    if (/^(?:sudo\s+)?rm\s/.test(trimmed)) return true;
    // rm after a command separator (; && || |)
    if (/[;&|]\s*(?:sudo\s+)?rm\s/.test(trimmed)) return true;
    // rm as argument to xargs or find -exec
    if (/\bxargs\s+.*?\brm\b/.test(trimmed)) return true;
    if (/-exec\s+.*?\brm\b/.test(trimmed)) return true;
    return false;
  }

  function isSimpleRmLine(line: string): boolean {
    const stripped = stripQuotedRegions(line).trimStart();
    if (!RM_COMMAND_RE.test(stripped)) return false;
    if (/[|;`]|\$\(|&&|\|\||\\$/.test(stripped)) return false;
    if (/\bxargs\b|\bfind\b.*-exec/.test(stripped)) return false;
    return true;
  }

  function extractPaths(line: string): string[] | undefined {
    const rest = line.match(RM_COMMAND_RE)?.[2];
    if (!rest) return;
    const paths: string[] = [];
    let flags = true;
    for (const token of rest.matchAll(/(?:^|\s+)("[^"]*"|'[^']*'|\S+)(?=\s|$)/g)) {
      const tok = token[1];
      if (flags && tok === "--") {
        flags = false;
        continue;
      }
      if (flags && (SHORT_FLAGS.has(tok) ||
          LONG_FLAGS.has(tok) || COMBINED_SHORT_RE.test(tok))) continue;

      // Never re-expand a quoted glob or interpolate untrusted shell syntax.
      if (/^'[^']*'$/.test(tok) || /^"[^"$`\\]*"$/.test(tok)) {
        const literal = tok.slice(1, -1);
        if (flags && literal.startsWith("-")) return;
        paths.push(shellEscape(literal));
      } else if (/^[a-zA-Z0-9_.,+%:@/*?\[\]-]+$/.test(tok)) {
        if (flags && tok.startsWith("-")) return;
        paths.push(GLOB_RE.test(tok) ? tok : shellEscape(tok));
      } else {
        return;
      }
    }
    return paths;
  }

  /** Move into an existing recovery directory without replacing earlier entries. */
  function trashCommand(paths: string[]): string {
    const dir = shellEscape(trashDir);
    return `( [ -d ${dir} ] || exit 1; for _f in ${paths.join(" ")}; do case "$_f" in -*) _f="./$_f";; esac; _b=$(basename "$_f") || exit 1; _d=${dir}/"$_b"; if [ -e "$_d" ] || [ -L "$_d" ]; then _d="$_d.$(date +%s).$$"; fi; [ ! -e "$_d" ] && [ ! -L "$_d" ] && mv -n "$_f" "$_d" || exit 1; done )`;
  }

  type Segment = { text: string; separator: string };

  /**
   * Split a line into segments at top-level `&&`, `||`, and `;`.
   * Quote- and backslash-aware: separators inside '...', "...", or `...` are ignored.
   * Each Segment carries its trailing separator so the line can be reassembled losslessly.
   */
  function splitSegments(line: string): Segment[] {
    const segments: Segment[] = [];
    let current = "";
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;
    let i = 0;

    while (i < line.length) {
      const ch = line[i];
      const next = line[i + 1];

      // Backslash escape (single quotes don't process escapes in shell)
      if (ch === "\\" && !inSingle && i + 1 < line.length) {
        current += ch + next;
        i += 2;
        continue;
      }

      if (ch === "'" && !inDouble && !inBacktick) {
        inSingle = !inSingle;
        current += ch;
        i++;
        continue;
      }
      if (ch === '"' && !inSingle && !inBacktick) {
        inDouble = !inDouble;
        current += ch;
        i++;
        continue;
      }
      if (ch === "`" && !inSingle) {
        inBacktick = !inBacktick;
        current += ch;
        i++;
        continue;
      }

      if (!inSingle && !inDouble && !inBacktick) {
        if (ch === "&" && next === "&") {
          segments.push({ text: current, separator: "&&" });
          current = "";
          i += 2;
          continue;
        }
        if (ch === "|" && next === "|") {
          segments.push({ text: current, separator: "||" });
          current = "";
          i += 2;
          continue;
        }
        if (ch === ";") {
          segments.push({ text: current, separator: ";" });
          current = "";
          i++;
          continue;
        }
      }

      current += ch;
      i++;
    }

    segments.push({ text: current, separator: "" });
    return segments;
  }

  function rewriteSegment(segment: string): { result: string; blocked: boolean } {
    if (!lineHasRmCommand(segment)) return { result: segment, blocked: false };
    if (!trashDir || !isSimpleRmLine(segment)) return { result: segment, blocked: true };
    const paths = extractPaths(segment);
    if (!paths?.length) return { result: segment, blocked: true };
    const match = segment.match(/^(\s*)/);
    const indent = match ? match[1] : "";
    return { result: indent + trashCommand(paths), blocked: false };
  }

  function rewriteRm(command: string): { result: string; hasUnrewrittenRm: boolean } {
    let hasUnrewrittenRm = false;
    const result = command
      .split("\n")
      .map((line) => {
        const segments = splitSegments(line);
        return segments
          .map((seg) => {
            const { result: r, blocked } = rewriteSegment(seg.text);
            if (blocked) hasUnrewrittenRm = true;
            return r + seg.separator;
          })
          .join("");
      })
      .join("\n");
    return { result, hasUnrewrittenRm };
  }

  pi.on("tool_call", async (event, _ctx) => {
    if (!isToolCallEventType("bash", event)) return;

    const cmd = event.input.command;
    if (!cmd) return;

    // Quick bail: no "rm" substring anywhere in the command.
    if (!cmd.includes("rm")) return;

    const { result, hasUnrewrittenRm } = rewriteRm(cmd);

    if (hasUnrewrittenRm) {
      return {
        block: true,
        reason: "safe-rm: no recovery directory configured or unsupported rm syntax. Ask the user before deleting anything.",
      };
    }

    if (result !== cmd) {
      event.input.command = result;
    }
  });
}
