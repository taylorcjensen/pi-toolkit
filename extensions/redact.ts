/**
 * Redact matching strings in Pi context and system prompt hooks.
 * Global and optional project files contain one term per line (# comments).
 * An optional export file supplies additional literal values.
 *
 * Supports literal strings and regex patterns (wrap in /slashes/).
 * Secrets are matched as exact literals only (no fuzzy variant). Empty and
 * whitespace-only values are skipped (an empty pattern would explode the regex).
 * Redaction is non-destructive: original data stays in the local session file,
 * not all provider requests or other extensions use these hooks.
 *
 * Commands:
 *   /redact        — reload terms and show status
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import { configuredPath } from "./lib/security-path.ts";
import { option } from "./lib/settings.ts";

export default function (pi: ExtensionAPI) {
	let termCount = 0;
	let globalTermCount = 0;
	let localTermCount = 0;
	let secretsTermCount = 0;
	let localScopeLabel = "project";
	let combinedRegex: RegExp | null = null;

	function escapeRegex(str: string): string {
		return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	}

	function parseTermsFromFile(path: string): { patterns: string[]; terms: string[] } {
		if (!existsSync(path)) return { patterns: [], terms: [] };

		const patterns: string[] = [];
		const terms = new Set<string>();
		const content = readFileSync(path, "utf-8");

		for (const line of content.split("\n")) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith("#")) continue;

			if (trimmed.startsWith("/") && trimmed.lastIndexOf("/") > 0) {
				// Regex pattern: /pattern/ or /pattern/flags
				const lastSlash = trimmed.lastIndexOf("/");
				const pattern = trimmed.slice(1, lastSlash);
				try {
					// Validate the regex
					new RegExp(pattern);
					patterns.push(pattern);
					terms.add(trimmed);
				} catch {
					// Invalid regex, skip silently
				}
			} else {
				// Literal string — exact match
				patterns.push(escapeRegex(trimmed));
				// Fuzzy variant: allow optional separators (space, dash, underscore, dot) between chars
				const chars = [...trimmed].map(escapeRegex);
				if (chars.length > 1) {
					patterns.push(chars.join("[\\s\\-_\\.]*"));
				}
				terms.add(trimmed);
			}
		}

		return { patterns, terms: [...terms] };
	}

	function parseSecretsFile(path: string): { patterns: string[]; terms: string[] } {
		if (!existsSync(path)) return { patterns: [], terms: [] };

		const patterns: string[] = [];
		const terms = new Set<string>();
		const content = readFileSync(path, "utf-8");

		for (const line of content.split("\n")) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith("#")) continue;

			// Match: export KEY="value" | export KEY='value' | export KEY=value
			const match = trimmed.match(/^export\s+([A-Z_][A-Z0-9_]*)=(.*)$/);
			if (!match) continue;

			let value = match[2];
			if (
				(value.startsWith('"') && value.endsWith('"')) ||
				(value.startsWith("'") && value.endsWith("'"))
			) {
				value = value.slice(1, -1);
			}

			// Skip empty / whitespace-only values — an empty pattern would explode the regex.
			if (value.trim().length === 0) continue;

			// Exact literal only — no fuzzy variant for opaque tokens.
			patterns.push(escapeRegex(value));
			terms.add(value);
		}

		return { patterns, terms: [...terms] };
	}

	function formatStatus(): string | undefined {
		if (termCount === 0) return undefined;

		const parts: string[] = [];
		if (globalTermCount > 0) parts.push(`global ${globalTermCount}`);
		if (secretsTermCount > 0) parts.push(`secrets ${secretsTermCount}`);
		if (localTermCount > 0) parts.push(`${localScopeLabel} ${localTermCount}`);
		return `[redact] ${parts.join("  ")}`;
	}

	function updateStatus(ctx: any): void {
		ctx.ui.setStatus("redact", formatStatus());
	}

	function notifyLoaded(ctx: any, _count: number): void {
		ctx.ui.notify(formatStatus() ?? "[redact]", "info");
	}

	function loadTerms(ctx: { cwd: string; isProjectTrusted?: () => boolean }): number {
		const { cwd } = ctx;
		const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
		const globalPath = configuredPath("redact", "termsFile", join(agentDir, "redact.txt"));
		const localPath = option("redact", "projectTerms", false) && ctx.isProjectTrusted?.()
			? join(cwd, ".pi", "redact.txt") : "";
		const secretsPath = configuredPath("redact", "exportsFile");

		localScopeLabel = basename(cwd) || "project";

		// Union all sources
		const globalData = parseTermsFromFile(globalPath);
		const localData = localPath ? parseTermsFromFile(localPath) : { patterns: [], terms: [] };
		const secretsData = parseSecretsFile(secretsPath);
		globalTermCount = globalData.terms.length;
		localTermCount = localData.terms.length;
		secretsTermCount = secretsData.terms.length;
		const termPatterns = [...globalData.patterns, ...localData.patterns];
		const allTerms = [...globalData.terms, ...localData.terms, ...secretsData.terms];

		// A short fuzzy term can have a longer regex source than a whole export.
		// Give exports priority, longest first, before any user-defined patterns.
		const byLength = (a: string, b: string) => b.length - a.length;
		const unique = [...new Set([...secretsData.patterns.sort(byLength), ...termPatterns.sort(byLength)])];
		termCount = new Set(allTerms).size;

		if (unique.length > 0) {
			combinedRegex = new RegExp(unique.join("|"), "gi");
		} else {
			combinedRegex = null;
		}

		return termCount;
	}

	function strikethrough(text: string): string {
		return [...text].map((ch) => ch + "\u0336").join("");
	}

	function redact(text: string): string {
		if (!combinedRegex) return text;
		// Strip combining strikethrough (U+0336) so we match through visual markup
		const clean = text.replace(/\u0336/g, "");
		combinedRegex.lastIndex = 0;
		return clean.replace(combinedRegex, "[REDACTED]");
	}

	function deepApply(obj: any, fn: (s: string) => string): void {
		if (Array.isArray(obj)) {
			for (let i = 0; i < obj.length; i++) {
				if (typeof obj[i] === "string") {
					obj[i] = fn(obj[i]);
				} else if (obj[i] !== null && typeof obj[i] === "object") {
					deepApply(obj[i], fn);
				}
			}
		} else if (obj !== null && typeof obj === "object") {
			for (const key of Object.keys(obj)) {
				if (typeof obj[key] === "string") {
					obj[key] = fn(obj[key]);
				} else if (obj[key] !== null && typeof obj[key] === "object") {
					deepApply(obj[key], fn);
				}
			}
		}
	}

	// Load terms on session start
	pi.on("session_start", async (_event, ctx) => {
		loadTerms(ctx);
		updateStatus(ctx);
	});

	// Redact system prompt (defense-in-depth)
	pi.on("before_agent_start", async (event, _ctx) => {
		if (!combinedRegex) return;
		return { systemPrompt: redact(event.systemPrompt) };
	});

	// Redact all messages before each LLM call
	pi.on("context", async (event, _ctx) => {
		if (!combinedRegex) return;

		for (const msg of event.messages) {
			deepApply(msg, redact);
		}

		return { messages: event.messages };
	});

	function visualRedact(text: string): string {
		if (!combinedRegex) return text;
		combinedRegex.lastIndex = 0;
		return text.replace(combinedRegex, (match) => strikethrough(match));
	}

	// Strikethrough banned terms in user input for visual feedback
	pi.on("input", async (event, _ctx) => {
		if (!combinedRegex || !event.text) return { action: "continue" as const };

		const transformed = visualRedact(event.text);
		if (transformed !== event.text) {
			return { action: "transform" as const, text: transformed };
		}
		return { action: "continue" as const };
	});

	// Strikethrough banned terms in tool results for visual feedback
	pi.on("tool_result", async (event, _ctx) => {
		if (!combinedRegex) return;

		// Strikethrough in content (what gets stored)
		const content = event.content.map((item: any) => {
			if (item.type === "text" && typeof item.text === "string") {
				return { ...item, text: visualRedact(item.text) };
			}
			return item;
		});

		// Strikethrough in details (what the TUI renders)
		const details = JSON.parse(JSON.stringify(event.details ?? {}));
		deepApply(details, visualRedact);

		// Replacing display content drops structured output unless we return it too.
		// Codemode consumes structured values directly, before context redaction.
		const structuredContent = typeof event.structuredContent === "string"
			? redact(event.structuredContent) : structuredClone(event.structuredContent);
		deepApply(structuredContent, redact);
		return { content, details, structuredContent };
	});

	// Reload command
	pi.registerCommand("redact", {
		description: "Reload redaction list and show status",
		handler: async (_args, ctx) => {
			const count = loadTerms(ctx);
			if (count > 0) {
				updateStatus(ctx);
				notifyLoaded(ctx, count);
			} else {
				ctx.ui.setStatus("redact", undefined);
				ctx.ui.notify(
					"Redact: no terms found. Check the global redact.txt file or the redact options.",
					"warning",
				);
			}
		},
	});
}
