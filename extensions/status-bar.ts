/**
 * Rich two-line footer: model/context, live oMLX output speed and optional ChatGPT plan usage;
 * cwd/branch/diff stats and tool tally. Intercom coordinates both usage meters.
 */

import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { basename, join } from "node:path";
import { codexIdentity, freshPlanUsage } from "./lib/chatgpt-companion-meter.ts";
import { createKeyrouterUsageMeter } from "./lib/chatgpt-keyrouter-meter.ts";
import { CHATGPT_USAGE_POLL_MS, createChatgptUsage, type UsageReading } from "./lib/chatgpt-usage.ts";
import { renderModeIndicators } from "./lib/mode-indicators.ts";
import { option } from "./lib/settings.ts";
import { watchOmlxOutputSpeed } from "./lib/omlx-output-speed.ts";
import {
	formatUsageWindowReset,
	resolveUsageWindowBucket,
	type UsageWindow,
	type UsageWindowBucket,
} from "./lib/usage-windows.ts";
import { homedir } from "node:os";
import { readFileSync, existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// ── Token loading ──────────────────────────────────────────────────────────

function agentDir(): string {
	return process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
}

function loadPiAuth(): Record<string, any> | null {
	try {
		const authPath = join(agentDir(), "auth.json");
		if (existsSync(authPath)) {
			return JSON.parse(readFileSync(authPath, "utf-8"));
		}
	} catch {}
	return null;
}

const chatgptUsage = option("status-bar", "chatgptUsage", false);
const keyrouterUsage = option("status-bar", "keyrouterUsage", false);
const gitStats = option("status-bar", "gitStats", false);
const legacyHistory = option("status-bar", "legacyUsageHistory", false);

const USAGE_STATE_DIR = join(homedir(), ".local", "state", "pi-usage-meter");
const COMPANION_CONFIG_PATH = join(USAGE_STATE_DIR, "companion.json");

function companionSettings(): { enabled: boolean; keyrouterLabels?: unknown } {
	try {
		if (!chatgptUsage && !keyrouterUsage) return { enabled: false };
		const data = JSON.parse(readFileSync(COMPANION_CONFIG_PATH, "utf8"));
		return { enabled: data?.enabled === true, keyrouterLabels: data?.keyrouterLabels };
	} catch { return { enabled: false }; }
}

function companionEnabled(): boolean { return companionSettings().enabled; }

// ── Burn rate tracking ─────────────────────────────────────────────────────

interface UsageSnapshot {
	provider: "claude" | "codex";
	window: "5h" | "7d";
	pct: number;
	timestamp: number;
	resetsAt: string;
}

interface BurnRateData {
	snapshots: UsageSnapshot[];
}

const MIN_SNAPSHOT_INTERVAL = 30_000;
const MIN_POINTS_FOR_PROJECTION = 3;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const WEEKLY_FAST_LOOKBACK_MS = 6 * HOUR_MS;
const LOOKBACK_MS: Record<UsageWindowBucket, number> = {
	"5h": 20 * 60_000,
	"7d": DAY_MS,
};
const BASELINE_MIN_SPAN_MS: Record<UsageWindowBucket, number> = {
	"5h": 5 * 60_000,
	"7d": DAY_MS - HOUR_MS, // Allow for polling gaps at the edges of the day.
};

function recordSnapshot(
	data: BurnRateData,
	provider: "claude" | "codex",
	window: "5h" | "7d",
	pct: number,
	resetsAt: string,
	now: number,
) {

	// Keep recent history across quota resets; expire it by age, not by reset ID.
	const cutoff = now - LOOKBACK_MS[window];
	data.snapshots = data.snapshots.filter(
		s => !(s.provider === provider && s.window === window && s.timestamp < cutoff)
	);

	// Skip if too recent, unless this is the first reading after a reset.
	const matching = data.snapshots.filter(
		s => s.provider === provider && s.window === window
	);
	if (matching.length > 0) {
		const last = matching[matching.length - 1];
		if (last.resetsAt === resetsAt && now - last.timestamp < MIN_SNAPSHOT_INTERVAL) return;
	}

	data.snapshots.push({ provider, window, pct, timestamp: now, resetsAt });

	// Bound the cache without trimming a full lookback at the allowed sample cadence.
	const maxSnapshots = Math.ceil(LOOKBACK_MS[window] / MIN_SNAPSHOT_INTERVAL) + 1;
	const forWindow = data.snapshots.filter(
		s => s.provider === provider && s.window === window
	);
	if (forWindow.length > maxSnapshots) {
		const cutoff = forWindow[forWindow.length - maxSnapshots].timestamp;
		data.snapshots = data.snapshots.filter(
			s => !(s.provider === provider && s.window === window && s.timestamp < cutoff)
		);
	}
}

function recordUsageWindowSnapshot(
	data: BurnRateData,
	provider: "claude" | "codex",
	usageWindow: UsageWindow | undefined,
	legacyBucket: UsageWindowBucket,
	timestamp: number,
) {
	if (!usageWindow) return;
	const bucket = resolveUsageWindowBucket(usageWindow, legacyBucket);
	recordSnapshot(data, provider, bucket, usageWindow.pct, usageWindow.resets_at, timestamp);
}

function averagePacePerMs(snapshots: UsageSnapshot[], minSpanMs: number): number {
	if (snapshots.length < MIN_POINTS_FOR_PROJECTION) return 0;

	let spent = 0;
	let observedMs = 0;
	for (let i = 1; i < snapshots.length; i++) {
		const before = snapshots[i - 1];
		const after = snapshots[i];
		const intervalMs = after.timestamp - before.timestamp;
		if (intervalMs <= 0) continue;

		if (before.resetsAt === after.resetsAt) {
			spent += after.pct - before.pct;
		} else {
			const reset = Date.parse(before.resetsAt);
			if (!(before.timestamp < reset && reset <= after.timestamp)) continue;
			// Count only observed post-reset spend, not the counter drop or an assumed spend to 100%.
			spent += after.pct;
		}
		observedMs += intervalMs;
	}
	return observedMs >= minSpanMs ? spent / observedMs : 0;
}

function willExceed(
	data: BurnRateData,
	provider: "claude" | "codex",
	window: "5h" | "7d",
	usage: UsageWindow,
): boolean {
	const now = Date.now();
	const remainingMs = Date.parse(usage.resets_at) - now;
	if (!Number.isFinite(remainingMs) || remainingMs <= 0) return false;

	const cutoff = now - LOOKBACK_MS[window];
	const snapshots = data.snapshots
		.filter(s => s.provider === provider && s.window === window && s.timestamp >= cutoff && s.timestamp <= now)
		.sort((a, b) => a.timestamp - b.timestamp);

	const baselineRate = averagePacePerMs(snapshots, BASELINE_MIN_SPAN_MS[window]);
	if (baselineRate > 0 && usage.pct + baselineRate * remainingMs >= 100) return true;
	if (window !== "7d") return false;

	// A short burst only matters for the weekly meter if exhaustion is imminent.
	const fastSamples = snapshots.filter(s => s.timestamp >= now - WEEKLY_FAST_LOOKBACK_MS);
	const fastRate = averagePacePerMs(fastSamples, 30 * 60_000);
	return fastRate > 0 && usage.pct + fastRate * Math.min(remainingMs, DAY_MS) >= 100;
}

// Retain recent pace history from the previous standalone cache only when
// it belongs to the same paired grants. It is no longer a source of readings.
function legacyUsageHistory(key: string): BurnRateData {
	try {
		if (!legacyHistory) return { snapshots: [] };
		const saved = JSON.parse(readFileSync(join(homedir(), ".pi", "agent", "usage-cache.json"), "utf8"));
		if (saved?.codex?.identity === key && Array.isArray(saved.burnRate?.snapshots)) {
			return { snapshots: saved.burnRate.snapshots.filter((sample: UsageSnapshot) =>
				sample?.provider === "codex" && sample.timestamp >= Date.now() - DAY_MS) };
		}
	} catch {}
	return { snapshots: [] };
}

const TOOL_COUNTER_ENABLED = false;

export default function (pi: ExtensionAPI) {
	const counts: Record<string, number> = {};
	let redrawFooter: (() => void) | undefined;
	let lastPace: { key: string; reading: UsageReading; pace: BurnRateData } | undefined;
	const usage = createChatgptUsage({
		file: join(USAGE_STATE_DIR, "usage.sqlite3"), events: pi.events,
		onChange: () => redrawFooter?.(),
	});
	const keyrouterMeter = createKeyrouterUsageMeter({
		configPath: process.env.PI_KEYROUTER_CONFIG || join(agentDir(), "pi-keyrouter.json"),
		usage, enabled: () => keyrouterUsage && companionEnabled(),
	});
	pi.events?.on("pi-keyrouter:quota", (data) => {
		const req = data as { source?: string; accountId?: string; reply?: (result: unknown) => void };
		if (!keyrouterUsage || req?.source !== "chatgpt-weekly" || typeof req.accountId !== "string" ||
			typeof req.reply !== "function" || !companionEnabled()) return;
		req.reply(keyrouterMeter.lookup(req.accountId));
	});

	// Cached git status
	let cachedDiffStats: { added: number; removed: number; files: number } | null = null;
	let cachedAheadBehind: { ahead: number; behind: number } | null = null;
	let lastGitStatusFetch = 0;
	let gitStatusCwd: string | undefined;
	let gitStatusPending = false;
	const gitLifetime = new AbortController();
	const GIT_STATUS_POLL_INTERVAL = 5_000;

	function parseAheadBehind(output: string): { ahead: number; behind: number } | null {
		const [behind, ahead] = output.trim().split(/\s+/).map((part) => parseInt(part, 10));
		if (!Number.isFinite(ahead) || !Number.isFinite(behind)) return null;
		return { ahead, behind };
	}

	function parseDiffStats(unstaged: string, staged: string) {
		let added = 0;
		let removed = 0;
		const touchedFiles = new Set<string>();
		for (const line of (unstaged + "\n" + staged).split("\n")) {
			const parts = line.trim().split("\t");
			if (parts.length >= 3 && parts[0] !== "-") {
				added += parseInt(parts[0]) || 0;
				removed += parseInt(parts[1]) || 0;
				touchedFiles.add(parts[2]);
			}
		}
		return { added, removed, files: touchedFiles.size };
	}

	function invalidateGitStatus() {
		lastGitStatusFetch = 0;
		redrawFooter?.();
	}

	function scheduleGitStatus(cwd: string) {
		if (gitStatusCwd !== cwd) {
			gitStatusCwd = cwd;
			cachedDiffStats = cachedAheadBehind = null;
			lastGitStatusFetch = 0;
		}
		const now = Date.now();
		if (gitStatusPending || gitLifetime.signal.aborted || now - lastGitStatusFetch < GIT_STATUS_POLL_INTERVAL) return;
		gitStatusPending = true;
		lastGitStatusFetch = now;
		// Render the last snapshot immediately. Start at most one batch, after render returns.
		queueMicrotask(() => void refreshGitStatus(cwd, now));
	}

	async function refreshGitStatus(cwd: string, startedAt: number) {
		const { signal } = gitLifetime;
		const current = () => !signal.aborted && lastGitStatusFetch === startedAt;
		try {
			if (!current()) return;
			const git = (...args: string[]) => execFileAsync("git", args, { cwd, encoding: "utf8", timeout: 3000, signal })
				.then(result => result.stdout, () => null);
			const [unstaged, staged, upstream] = await Promise.all([
				git("diff", "--numstat"),
				git("diff", "--cached", "--numstat"),
				git("rev-list", "--left-right", "--count", "@{upstream}...HEAD"),
			]);
			if (!current()) return; // Ignore a batch invalidated by a tool or branch change.
			cachedDiffStats = unstaged !== null && staged !== null ? parseDiffStats(unstaged, staged) : null;
			cachedAheadBehind = upstream !== null ? parseAheadBehind(upstream) : null;
		} finally {
			gitStatusPending = false;
			if (!signal.aborted) redrawFooter?.();
		}
	}

	function usesBuiltinCodex(ctx: ExtensionContext): boolean {
		return typeof ctx.modelRegistry.getRegisteredProviderConfig === "function" &&
			ctx.modelRegistry.getProviderAuthStatus?.("openai-codex")?.source === "stored" &&
			!ctx.modelRegistry.getRegisteredProviderConfig("openai-codex") &&
			(ctx.model?.provider !== "openai-codex" ||
				(ctx.model.baseUrl === "https://chatgpt.com/backend-api" && !ctx.model.headers));
	}

	function standaloneUsage(ctx: ExtensionContext) {
		const resolve = () => usesBuiltinCodex(ctx) && companionEnabled()
			? codexIdentity(loadPiAuth()?.["openai-codex"]) : null;
		const pair = resolve();
		if (!pair) return;
		const reading = usage.read(pair, { resolve });
		const { sample, history } = reading;
		if (!sample || !freshPlanUsage(sample.usage, sample.fetchedAt, CHATGPT_USAGE_POLL_MS * 2)) return;
		if (lastPace?.reading !== reading || lastPace?.key !== pair.key) {
			const pace = legacyUsageHistory(pair.key);
			for (const point of history) {
				recordUsageWindowSnapshot(pace, "codex", point.usage.primary, "5h", point.fetchedAt);
				recordUsageWindowSnapshot(pace, "codex", point.usage.secondary, "7d", point.fetchedAt);
			}
			lastPace = { key: pair.key, reading, pace };
		}
		return { usage: sample.usage, pace: lastPace.pace };
	}

	function refreshUsage(ctx: ExtensionContext) {
		const settings = companionSettings();
		if (!settings.enabled || ctx.hasUI === false) return { rows: [] };
		let selected: string | undefined;
		if (keyrouterUsage && ctx.model?.provider === "openai-codex" && usesBuiltinCodex(ctx)) {
			pi.events?.emit?.("pi-keyrouter:active-codex", { reply: (id: string | undefined) => { selected = id; } });
		}
		const rows = keyrouterUsage ? keyrouterMeter.read(settings.keyrouterLabels, selected) : [];
		return { rows, standalone: chatgptUsage && !rows.length ? standaloneUsage(ctx) : undefined };
	}

	pi.on("tool_execution_end", async (event) => {
		if (TOOL_COUNTER_ENABLED) {
			counts[event.toolName] = (counts[event.toolName] || 0) + 1;
		}
		invalidateGitStatus();
	});

	let omlxSpeed: string | undefined;
	let stopOmlxMeter: (() => void) | undefined;
	pi.on("session_shutdown", () => {
		redrawFooter = undefined;
		gitLifetime.abort();
		usage.close();
		stopOmlxMeter?.();
		stopOmlxMeter = undefined;
	});

	pi.on("session_start", async (_event, ctx) => {
		for (const key of Object.keys(counts)) delete counts[key];
		usage.start(ctx.sessionManager.getSessionId());
		refreshUsage(ctx);

		ctx.ui.setFooter((tui, theme, footerData) => {
			const redraw = () => tui.requestRender();
			redrawFooter = redraw;
			const unsub = footerData.onBranchChange(() => {
				cachedDiffStats = cachedAheadBehind = null;
				invalidateGitStatus();
			});
			// Only a session that creates a footer participates. Keep the channel
			// for the session lifetime, even if Pi recreates its footer component.
			stopOmlxMeter ??= watchOmlxOutputSpeed(pi.events, ctx.sessionManager.getSessionId(), (speed) => {
				omlxSpeed = speed;
				redrawFooter?.();
			});

			return {
				dispose() {
					unsub();
					if (redrawFooter === redraw) redrawFooter = undefined;
				},
				invalidate() {},
				render(width: number): string[] {
					const { rows: planRows, standalone } = refreshUsage(ctx);

					const dir = basename(ctx.cwd);
					const branch = footerData.getGitBranch();
					const model = ctx.model?.id || "no-model";

					// ── Line 1: model + context + tokens | oMLX output speed  plan usage ──

					// Accumulate tokens from session branch
					let tokIn = 0;
					let tokOut = 0;
					for (const entry of ctx.sessionManager.getBranch()) {
						if (entry.type === "message" && entry.message.role === "assistant") {
							const m = entry.message as AssistantMessage;
							tokIn += m.usage.input;
							tokOut += m.usage.output;
						}
					}
					const fmt = (n: number) => n < 1000 ? `${n}` : `${(n / 1000).toFixed(1)}k`;

					const ctxUsage = ctx.getContextUsage();
					const ctxTokens = ctxUsage?.tokens;
					const ctxLabel = ctxTokens == null ? "—" : ctxTokens < 1000 ? `${ctxTokens}` : `${Math.round(ctxTokens / 1000)}K`;
					const rawCtxPct = ctxUsage?.percent ?? 0;
					const ctxPct = Number.isFinite(rawCtxPct) ? Math.max(0, Math.min(100, rawCtxPct)) : 0;
					const fractions = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
					const barWidth = 10;
					const steps = Math.round(ctxPct / 100 * barWidth * fractions.length);
					const filled = Math.floor(steps / fractions.length);
					const partial = fractions[steps % fractions.length] ?? "";
					const empty = barWidth - filled - partial.length;
					// Paint behind the fractional cell too, so the track has no gap at the fill edge.
					const ctxBar = theme.bg("selectedBg", theme.fg("accent", "█".repeat(filled) + partial) + " ".repeat(empty));

					const stashIcon = footerData.getExtensionStatuses().get("stash");
					let l1Left =
						theme.fg("text", theme.bold(` \uE22C ${model} `)) +
						ctxBar +
						theme.fg("dim", " ") +
						theme.fg("accent", ctxLabel) +
						theme.fg("dim", "  ") +
						theme.fg("text", fmt(tokIn)) +
						theme.fg("dim", " in ") +
						theme.fg("text", fmt(tokOut)) +
						theme.fg("dim", " out") +
						(stashIcon ? "  " + theme.fg("accent", stashIcon) : "");

					// ── Format one provider's usage ──
					function fmtUsagePct(pct: number, projectedExceed: boolean): string {
						if (pct >= 100) return theme.fg("error", theme.bold(`${pct}%`));
						if (projectedExceed) return theme.fg("warning", `${pct}%`);
						return theme.fg("success", `${pct}%`);
					}

					function fmtStandalone(): string | null {
						if (!standalone) return null;
						const { usage, pace } = standalone;
						const parts: string[] = [];

						function appendWindow(window: UsageWindow | undefined, legacyBucket: UsageWindowBucket): void {
							if (!window) return;
							const bucket = resolveUsageWindowBucket(window, legacyBucket);
							const projectedExceed = willExceed(
								pace,
								"codex",
								bucket,
								window,
							);
							const resetStr = formatUsageWindowReset(window, legacyBucket);
							parts.push(
								fmtUsagePct(window.pct, projectedExceed) +
								theme.fg("dim", " ") +
								theme.fg("muted", resetStr)
							);
						}

						appendWindow(usage.primary, "5h");
						appendWindow(usage.secondary, "7d");

						if (parts.length === 0) return null;
						return theme.fg("dim", "plan: ") + parts.join(theme.fg("dim", " "));
					}

					let l1Right: string;
					const providers = planRows.length ? planRows.map(({ label, active, weekly }) => {
						const name = active ? theme.bold(label) : theme.fg("dim", label);
						const usage = weekly
							? fmtUsagePct(weekly.pct, false) + " " + theme.fg("muted", formatUsageWindowReset(weekly, "7d"))
							: theme.fg("muted", "—");
						return name + theme.fg("dim", ": ") + usage;
					}) : [fmtStandalone()].filter(Boolean);

					if (providers.length > 0) {
						l1Right = providers.join(theme.fg("dim", "  ")) + theme.fg("dim", " ");
					} else if (!companionEnabled()) {
						l1Right = theme.fg("dim", "usage opt-in off ");
					} else {
						l1Right = theme.fg("dim", "usage unavailable ");
					}

					if (omlxSpeed !== undefined) {
						const speed = theme.fg("dim", "oMLX ") + theme.fg("accent", omlxSpeed) + theme.fg("dim", " tok/s");
						const right = speed + "  " + l1Right;
						const leftWidth = width - visibleWidth(right) - 1;
						if (leftWidth > 0) l1Right = right;
					}
					const leftWidth = Math.max(0, width - visibleWidth(l1Right) - 1);
					if (visibleWidth(l1Left) > leftWidth) {
						l1Left = leftWidth ? truncateToWidth(l1Left, leftWidth) : "";
					}

					const pad1 = " ".repeat(Math.max(1, width - visibleWidth(l1Left) - visibleWidth(l1Right)));
					const line1 = truncateToWidth(l1Left + pad1 + l1Right, width, "");

					// ── Line 2: cwd + branch + diff stats | tool tally ──

					if (gitStats && ctx.isProjectTrusted?.()) scheduleGitStatus(ctx.cwd);

					// Build line 2 left side as groups, joined by 2sp.
					// Empty groups vanish — no phantom spaces.
					const l2Groups: string[] = [];

					l2Groups.push(theme.fg("accent", "\uF07B " + dir));

					if (branch) {
						let branchGroup = theme.fg("syntaxKeyword", "\uE0A0 " + branch);
						if (cachedAheadBehind && (cachedAheadBehind.ahead > 0 || cachedAheadBehind.behind > 0)) {
							if (cachedAheadBehind.ahead > 0) {
								branchGroup += theme.fg("dim", " ") + theme.fg("success", `↑${cachedAheadBehind.ahead}`);
							}
							if (cachedAheadBehind.behind > 0) {
								branchGroup += theme.fg("dim", " ") + theme.fg("warning", `↓${cachedAheadBehind.behind}`);
							}
						}
						l2Groups.push(branchGroup);
					}

					const modeStr = renderModeIndicators(theme);
					if (modeStr) {
						l2Groups.push(modeStr);
					}

					if (cachedDiffStats && (cachedDiffStats.added > 0 || cachedDiffStats.removed > 0)) {
						l2Groups.push(
							theme.fg("muted", `${cachedDiffStats.files}f `) +
							theme.fg("success", `+${cachedDiffStats.added}`) +
							theme.fg("dim", " ") +
							theme.fg("error", `-${cachedDiffStats.removed}`)
						);
					}

					const l2Left = " " + l2Groups.join(theme.fg("dim", "  "));

					const entries = Object.entries(counts);
					const l2Right = entries.length === 0
						? ""
						: entries.map(
							([name, count]) =>
								theme.fg("accent", name) + theme.fg("dim", " ") + theme.fg("success", `${count}`)
						).join(theme.fg("dim", " ")) + theme.fg("dim", " ");

					const pad2 = " ".repeat(Math.max(1, width - visibleWidth(l2Left) - visibleWidth(l2Right)));
					const line2 = truncateToWidth(l2Left + pad2 + l2Right, width, "");

					return [line1, line2];
				},
			};
		});
	});
}
