#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { basename, dirname, isAbsolute } from "node:path";
import { existsSync } from "node:fs";
import { settings } from "./monitor-settings.mjs";
import { isLiveSolePiPane } from "./sole-pi-pane.mjs";
import { isSetupOnlyTopic, SESSION_TOPIC_RULE } from "./topic-rules.mjs";

const { provider, model, standaloneExtensions: extensions = [] } = settings;
const LOOP_INTERVAL_MS = 15_000;
const LEASE_MS = 120_000;
const HISTORY_LIMIT = 10;
const MAX_SESSION_NAME_LENGTH = 120;
const PI = "\uE22C";

const WINDOW_HISTORY_OPTION = "@pi_auto_name_history";
const WINDOW_IS_PI_OPTION = "@pi_auto_name_is_pi";
const WINDOW_AGENT_TYPE_OPTION = "@pi_auto_name_agent_type";
const WINDOW_PROJECT_OPTION = "@pi_auto_name_project";
const WINDOW_CWD_OPTION = "@pi_auto_name_cwd";
const SESSION_MONITOR_LEASE_OPTION = "@pi_auto_name_monitor_lease";
const SESSION_MANUAL_NAME_OPTION = "@pi_auto_name_manual_session";
const SESSION_OBSERVED_HISTORY_OPTION = "@pi_auto_name_observed_history";

let lastGlobalSnapshot;
let stopped = false;

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

main().catch((error) => {
	console.error(`[pi-tmux-session-namer] ${error?.message ?? error}`);
	process.exitCode = 1;
});

async function main() {
	if (settings.shareAllTmuxSessions !== true || typeof provider !== "string" || !provider.trim()
		|| typeof model !== "string" || !model.trim()) {
		throw new Error("Set auto-name.shareAllTmuxSessions, provider and model before starting the monitor.");
	}
	if (!Array.isArray(extensions) || extensions.some(file => typeof file !== "string" || !isAbsolute(file) || !existsSync(file))) {
		throw new Error("standaloneExtensions must contain only existing absolute paths.");
	}
	if (!hasTmuxServer()) {
		await sleep(LOOP_INTERVAL_MS);
	}

	while (!stopped) {
		await scanTmuxSessions();
		await sleep(LOOP_INTERVAL_MS);
	}
}

function stop() {
	stopped = true;
}

async function scanTmuxSessions() {
	const workspace = buildWorkspaceSnapshot();
	const globalSnapshot = JSON.stringify(workspace.sessions.map(({ currentName, ...session }) => session));
	if (globalSnapshot === lastGlobalSnapshot) return;
	if (workspace.sessions.length === 0) {
		lastGlobalSnapshot = globalSnapshot;
		return;
	}

	try {
		const generatedNames = await generateSessionNames({ sessions: workspace.sessions });
		let appliedAnyName = false;
		for (const session of workspace.sessions) {
			const normalized = normalizeSessionName(generatedNames[session.sessionId]);
			if (!normalized) continue;
			appliedAnyName = true;
			if (normalized !== session.currentName && Number(tmux([
				"display-message", "-p", "-t", session.sessionId, "#{session_windows}",
			])) > 1) {
				renameSession(session.sessionId, normalized);
			}
		}
		if (appliedAnyName) {
			lastGlobalSnapshot = globalSnapshot;
		}
	} catch (error) {
		console.error(`[pi-tmux-session-namer] global naming failed: ${error?.message ?? error}`);
	}
}

function buildWorkspaceSnapshot() {
	const sessions = [];
	for (const session of listSessions()) {
		writeLease(session.id);
		const windows = listWindows(session.id);
		if (windows.length === 0) continue;
		if (windows.length === 1) {
			const lockedName = getManualSessionName(session.id);
			if (lockedName && lockedName !== session.name) renameSession(session.id, lockedName);
			continue; // Sesh reads the live window label directly; nothing to summarize.
		}

		const observedHistory = updateObservedHistory(session.id, windows);
		const [primaryWindow, ...supportingWindows] = windows
			.sort((a, b) => a.index - b.index)
			.map((window) => summarizeWindow(window, observedHistory));

		sessions.push({
			sessionId: session.id,
			currentName: isSetupOnlyTopic(session.name.split("|").at(-1)) ? "" : session.name,
			suggestedPrefix: primaryWindow.project ?? cwdLabel(primaryWindow.cwd),
			primaryWindow,
			supportingWindows,
		});
	}
	return { sessions };
}

function getManualSessionName(sessionId) {
	const manual = readJsonOption("session", sessionId, SESSION_MANUAL_NAME_OPTION);
	if (typeof manual?.name !== "string" || !manual.name.trim() || isInternalSessionName(manual.name)) return undefined;
	if (manual.windowId && !windowExists(manual.windowId)) return undefined;
	const panes = tmux(["list-panes", "-s", "-t", sessionId, "-F", "#{pane_id}"]);
	return isLiveSolePiPane(manual, panes, processExists) ? manual.name.trim() : undefined;
}

function processExists(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

function summarizeWindow(window, observedHistory) {
	const { command, cwd } = getActivePaneInfo(window.id);
	const isPi = getOption("window", window.id, WINDOW_IS_PI_OPTION) === "1";
	const agentType = getOption("window", window.id, WINDOW_AGENT_TYPE_OPTION) || undefined;
	const history = isPi ? getPiWindowHistory(window.id, agentType) : (observedHistory[window.id] ?? []);
	const visible = isPi ? stripPiWindowLabel(window.name, agentType) : window.name;
	const currentName = isPi && visible.startsWith("pending: ") ? (history[0] ?? "") : visible;
	return {
		agentType,
		command,
		currentName: isPi && isSetupOnlyTopic(currentName) ? "" : currentName,
		cwd: cwd || getOption("window", window.id, WINDOW_CWD_OPTION),
		history,
		index: window.index,
		isPi,
		project: getOption("window", window.id, WINDOW_PROJECT_OPTION) || undefined,
	};
}

function updateObservedHistory(sessionId, windows) {
	const existing = readJsonOption("session", sessionId, SESSION_OBSERVED_HISTORY_OPTION) ?? {};
	const next = {};
	for (const window of windows) {
		const isPi = getOption("window", window.id, WINDOW_IS_PI_OPTION) === "1";
		if (isPi) continue;
		const previous = Array.isArray(existing[window.id]) ? existing[window.id] : [];
		const name = normalizeWindowTask(window.name);
		next[window.id] = name
			? [name, ...previous.filter((item) => item !== name)].slice(0, HISTORY_LIMIT)
			: previous.slice(0, HISTORY_LIMIT);
	}
	setOption("session", sessionId, SESSION_OBSERVED_HISTORY_OPTION, JSON.stringify(next));
	return next;
}

async function generateSessionNames(payload) {
	const prompt = buildPrompt(payload);
	// Load only explicitly trusted extensions; do not recursively load the naming extension.
	const authExtensions = extensions.flatMap(file => ["-e", file]);
	const child = spawn("pi", [
		"--no-extensions",
		...authExtensions,
		"--no-skills",
		"--no-context-files",
		"--no-tools",
		"--no-session",
		"--model",
		`${provider}/${model}`,
		"--thinking",
		"off",
		"-p",
		prompt,
	], {
		env: { ...process.env, PI_TMUX_SESSION_NAMER_CHILD: "1" },
		stdio: ["ignore", "pipe", "pipe"],
	});

	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (chunk) => { stdout += chunk; });
	child.stderr.on("data", (chunk) => { stderr += chunk; });

	const exitCode = await new Promise((resolve, reject) => {
		child.on("error", reject);
		child.on("close", resolve);
	});
	if (exitCode !== 0) {
		throw new Error(`pi naming call failed with ${exitCode}: ${stderr.trim().slice(0, 500)}`);
	}
	return parseSessionNameMap(stdout);
}

function buildPrompt(payload) {
	return [
		"Name the multi-window tmux sessions in a workspace from one global view.",
		"Use the global context to disambiguate similar sessions. A session may need a different directory prefix even if that session itself did not change, because another similar session exists elsewhere.",
		"Return ONLY a JSON object mapping the supplied sessionId strings to new tmux session names.",
		"Schema example only, not a naming example:",
		'{"$18":"dir|Topic","$22":"dir|Topic"}',
		"Rules:",
		`- Each name must be ASCII, spaces allowed, up to ${MAX_SESSION_NAME_LENGTH} characters.`,
		"- Use the shortest name that clearly identifies the workspace among all sessions.",
		"- Name format is <dir>|<Topic> with exactly one pipe character.",
		"- Use / only inside the directory context when a parent directory is needed to distinguish similar leaf directories.",
		"- Prefer the shortest directory context that uniquely identifies that session among all sessions.",
		"- If suggestedPrefix is present, use it before the pipe unless the global session set shows it is ambiguous or wrong.",
		"- The primaryWindow is the first window by index and defines the session's main idea. Base the topic on its current label and history, even if another window is active or several other windows share a different theme.",
		"- Use supportingWindows only to clarify the primary topic. Ignore unrelated windows; let them supply a topic only if the primary window has no substantive label or history.",
		`- ${SESSION_TOPIC_RULE}`,
		"- Prefer consistent topic phrasing across related sessions.",
		"- Keep topics concrete and specific, usually 2-8 words; Title Case is okay for the topic.",
		"- Do not invent or change session IDs. JSON keys must exactly match sessionId values from input.",
		"- No markdown, no explanation, no code fence.",
		"",
		JSON.stringify(payload, null, 2),
	].join("\n");
}

function parseSessionNameMap(raw) {
	const jsonText = extractJsonObject(raw);
	if (jsonText) {
		try {
			const parsed = JSON.parse(jsonText);
			if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
		} catch {
		}
	}

	const fallback = {};
	for (const line of raw.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)) {
		const match = line.match(/^(\$?\d+)\s*[:=]\s*(.+)$/);
		if (match) fallback[match[1]] = match[2];
	}
	return fallback;
}

function extractJsonObject(raw) {
	const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
	const text = fenced ? fenced[1].trim() : raw.trim();
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start === -1 || end === -1 || end <= start) return undefined;
	return text.slice(start, end + 1);
}

function listSessions() {
	const raw = tmux(["list-sessions", "-F", "#{session_id}\t#{session_name}"]);
	if (!raw) return [];
	return raw.split(/\r?\n/).filter(Boolean).map((line) => {
		const [id, name] = line.split("\t");
		return { id, name };
	}).filter((session) => session.id);
}

function listWindows(sessionId) {
	const raw = tmux(["list-windows", "-t", sessionId, "-F", "#{window_id}\t#{window_index}\t#{window_name}"]);
	if (!raw) return [];
	return raw.split(/\r?\n/).filter(Boolean).map((line) => {
		const [id, indexRaw, name] = line.split("\t");
		return { id, index: Number(indexRaw), name: name ?? "" };
	}).filter((window) => window.id);
}

function getActivePaneInfo(windowId) {
	const raw = tmux(["list-panes", "-t", windowId, "-F", "#{pane_active}\t#{pane_current_command}\t#{pane_current_path}"]);
	if (!raw) return {};
	const line = raw.split(/\r?\n/).find((candidate) => candidate.startsWith("1\t")) ?? raw.split(/\r?\n/)[0];
	const [, command, cwd] = line.split("\t");
	return { command, cwd };
}

function getPiWindowHistory(windowId, agentType) {
	const raw = getOption("window", windowId, WINDOW_HISTORY_OPTION);
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.map((item) => normalizeWindowTask(String(item), agentType))
			.filter((label) => label && !isSetupOnlyTopic(label)).slice(0, HISTORY_LIMIT);
	} catch {
		return [];
	}
}

function readJsonOption(scope, target, option) {
	const raw = getOption(scope, target, option);
	if (!raw) return undefined;
	try {
		return JSON.parse(raw);
	} catch {
		return undefined;
	}
}

function getOption(scope, target, option) {
	const args = scope === "window"
		? ["show-window-options", "-v", "-t", target, option]
		: ["show-options", "-v", "-t", target, option];
	return tmux(args);
}

function setOption(scope, target, option, value) {
	const args = scope === "window"
		? ["set-window-option", "-t", target, option, value]
		: ["set-option", "-t", target, option, value];
	tmuxOk(args);
}

function writeLease(sessionId) {
	setOption("session", sessionId, SESSION_MONITOR_LEASE_OPTION, JSON.stringify({
		pid: process.pid,
		expiresAt: Date.now() + LEASE_MS,
		standalone: true,
	}));
}

function windowExists(windowId) {
	return Boolean(tmux(["display-message", "-p", "-t", windowId, "#{window_id}"]));
}

function renameSession(sessionId, name) {
	const escaped = name.replaceAll("#", "##");
	tmuxOk(["rename-session", "-t", sessionId, escaped.endsWith(";") ? `${escaped}#{l:}` : escaped]);
}

function hasTmuxServer() {
	return spawnSync("tmux", ["list-sessions"], { stdio: "ignore" }).status === 0;
}

function tmux(args) {
	const result = spawnSync("tmux", args, { encoding: "utf8" });
	if (result.status !== 0) return undefined;
	return result.stdout.trim();
}

function tmuxOk(args) {
	return spawnSync("tmux", args, { stdio: "ignore" }).status === 0;
}

function isInternalSessionName(raw) {
	if (!raw) return false;
	const normalized = cleanRawName(raw).toLowerCase();
	return /^subagent-[a-z0-9-]+-[a-f0-9]{6,}(?:-\d+)?$/.test(normalized) || normalized.startsWith("subagent-");
}

function normalizeSessionName(raw) {
	if (!raw || isInternalSessionName(raw)) return undefined;
	const cleaned = cleanRawName(raw)
		.replace(/\s*\|\s*/g, "|")
		.replace(/\s*\/\s*/g, "/")
		.replace(/[^A-Za-z0-9._/ |()-]+/g, " ")
		.replace(/-+/g, "-")
		.replace(/\s+/g, " ")
		.replace(/\/+/g, "/")
		.replace(/\|+/g, "|")
		.replace(/^[-./_| ]+|[-./_| ]+$/g, "")
		.slice(0, MAX_SESSION_NAME_LENGTH)
		.replace(/^[-./_| ]+|[-./_| ]+$/g, "");
	return cleaned && !isSetupOnlyTopic(cleaned.split("|").at(-1)) ? cleaned : undefined;
}

function normalizeWindowTask(raw, agentType) {
	if (!raw) return undefined;
	let cleaned = stripPiWindowLabel(cleanRawName(raw), agentType).toLowerCase();
	if (agentType && cleaned.startsWith(`${agentType}:`)) {
		cleaned = cleaned.slice(agentType.length + 1).trim();
	}
	cleaned = cleaned
		.replace(/^[a-z0-9-]+:\s*/g, "")
		.replace(/[^a-z0-9 -]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	return cleaned || undefined;
}

function stripPiWindowLabel(raw, agentType) {
	let cleaned = raw.replace(new RegExp(`^${PI}\\s*`, "u"), "").trim();
	if (agentType && cleaned.toLowerCase().startsWith(`${agentType}:`)) {
		cleaned = cleaned.slice(agentType.length + 1).trim();
	}
	return cleaned;
}

function cleanRawName(raw) {
	return raw.replace(/^\s*["']+|["']+\s*$/g, "").replace(/\.+$/g, "").trim();
}

function cwdLabel(cwd) {
	if (!cwd) return undefined;
	const leaf = basename(cwd).replace(/^\./, "");
	if (!leaf) return undefined;
	if (!needsParentDirectory(leaf)) return leaf;
	const parent = basename(dirname(cwd)).replace(/^\./, "");
	return parent ? `${parent}/${leaf}` : leaf;
}

function needsParentDirectory(leaf) {
	return new Set(["app", "assets", "build", "dist", "docs", "images", "img", "lib", "media", "pics", "photos", "public", "scripts", "src", "test", "tests"]).has(leaf.toLowerCase());
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
