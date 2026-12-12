/**
 * Pattern compilation for guardrails matching.
 *
 * Two contexts with different default semantics:
 * - File context: default is glob matching against filename.
 * - Command context: default is substring matching against raw command string.
 *
 * Both support `regex: true` for full regex matching.
 */

import { homedir } from "node:os";
import { matchesGlob } from "node:path";
import type { PatternConfig } from "../config";
import { pendingWarnings } from "./warnings";

/**
 * Expand a leading `~/` in a pattern to the user's home directory.
 *
 * Rules like `{ pattern: "~/.secrets" }` only work if the matcher expands
 * `~` the same way a shell would. The read tool resolves user-supplied
 * paths to absolute paths before the hook fires, so the candidate input
 * is always absolute. If the pattern still has a literal `~`, it will
 * never match. This function brings the pattern into the same form as
 * the candidate.
 *
 * Only `~/` at the very start is expanded (matches shell semantics).
 * Other `~` characters are left alone so legitimate filenames containing
 * `~` aren't mangled.
 */
export function expandTildePattern(pattern: string): string {
  if (pattern.startsWith("~/")) {
    return homedir() + pattern.slice(1);
  }
  return pattern;
}

export interface CompiledPattern {
  test: (input: string) => boolean;
  source: PatternConfig;
}

/**
 * Normalize file paths before matching.
 * - Expand a leading `~/` to the user's home directory (matches what a
 *   shell would do — bash command args like `cat ~/.secrets` arrive at
 *   guardrails with the literal `~`, because pi parses the command before
 *   any shell expansion happens).
 * - Use forward slashes for cross-platform consistency.
 * - Drop leading "./" segments.
 * - Collapse duplicate slashes.
 *
 * Both sides of pattern matching MUST be normalized the same way for the
 * match to work. compileFilePattern also expands `~/` in patterns via
 * expandTildePattern, so a pattern `~/.secrets` and a candidate `~/.secrets`
 * both end up as `/Users/<you>/.secrets` before matchesGlob compares them.
 */
export function normalizeFilePath(input: string): string {
  const expanded = input.startsWith("~/")
    ? homedir() + input.slice(1)
    : input;
  const normalized = expanded
    .replaceAll("\\", "/")
    .replace(/^(?:\.\/)+/, "")
    .replace(/\/{2,}/g, "/");
  return normalized;
}

/**
 * Compile a single pattern for file-context matching.
 * Default: glob matching.
 * - If pattern includes `/`, match full normalized relative path.
 * - Otherwise, match basename only (backward compatible).
 * regex: true -> full regex (case-insensitive) against normalized path.
 */
function matchesFileGlob(candidate: string, pattern: string): boolean {
  if (matchesGlob(candidate, pattern)) return true;

  if (!pattern.startsWith(".") && candidate.startsWith(".")) {
    return matchesGlob(candidate.slice(1), pattern);
  }

  return false;
}

export function compileFilePattern(config: PatternConfig): CompiledPattern {
  // Expand a leading `~/` to the user's home dir so rules like
  // `{ pattern: "~/.secrets" }` actually match resolved absolute paths.
  const expandedPattern = expandTildePattern(config.pattern);

  if (config.regex) {
    try {
      const re = new RegExp(expandedPattern, "i");
      return {
        test: (input) => re.test(normalizeFilePath(input)),
        source: config,
      };
    } catch {
      pendingWarnings.push(
        `Invalid regex in guardrails config: ${config.pattern}`,
      );
      return { test: () => false, source: config };
    }
  }

  const matchFullPath = expandedPattern.includes("/");

  // For recursive directory patterns like `~/.ssh/**`, also match the bare
  // parent dir itself. Without this, `ls ~/.ssh` (which normalizes to
  // `/Users/<you>/.ssh` with no trailing slash) bypasses the rule, even
  // though the rule clearly intends to protect everything ssh-related.
  // matchesGlob's `**` matches inside the dir but not the dir itself.
  const recursiveParent = expandedPattern.endsWith("/**")
    ? expandedPattern.slice(0, -3)
    : null;

  return {
    test: (input) => {
      const normalized = normalizeFilePath(input);
      const candidate = matchFullPath
        ? normalized
        : (normalized.split("/").pop() ?? normalized);

      if (matchesFileGlob(candidate, expandedPattern)) return true;
      if (recursiveParent && candidate === recursiveParent) return true;
      return false;
    },
    source: config,
  };
}

/**
 * Compile a single pattern for command-context matching.
 * Default: substring match against raw command string.
 * regex: true -> full regex against raw command string.
 */
export function compileCommandPattern(config: PatternConfig): CompiledPattern {
  if (config.regex) {
    try {
      const re = new RegExp(config.pattern);
      return { test: (input) => re.test(input), source: config };
    } catch {
      pendingWarnings.push(
        `Invalid regex in guardrails config: ${config.pattern}`,
      );
      return { test: () => false, source: config };
    }
  }

  return {
    test: (input) => input.includes(config.pattern),
    source: config,
  };
}

/**
 * Compile an array of patterns for file-context matching.
 */
export function compileFilePatterns(
  configs: PatternConfig[],
): CompiledPattern[] {
  return configs.map(compileFilePattern);
}

/**
 * Compile an array of patterns for command-context matching.
 */
export function compileCommandPatterns(
  configs: PatternConfig[],
): CompiledPattern[] {
  return configs.map(compileCommandPattern);
}
