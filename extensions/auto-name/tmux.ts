import { spawn, spawnSync } from "node:child_process";
import {
	MAX_SESSION_NAME_LENGTH,
	SESSION_MANUAL_NAME_OPTION,
	SESSION_MONITOR_LEASE_OPTION,
	WINDOW_AGENT_TYPE_OPTION,
	WINDOW_CWD_OPTION,
	WINDOW_HISTORY_LIMIT,
	WINDOW_HISTORY_OPTION,
	WINDOW_IS_PI_OPTION,
	WINDOW_PROJECT_OPTION,
	WINDOW_UPDATED_AT_OPTION,
} from "./constants.ts";
import { buildWindowLabel, normalizeSessionName, normalizeWindowTask } from "./names.ts";

const PROJECT_TITLE_OPTION = "@pi_auto_name_seed_title";

export type WindowMetadata = {
	agentType?: string;
	cwd?: string;
	history: string[];
	isPi: boolean;
	project?: string;
	updatedAt?: number;
};

export type TmuxWindowInfo = {
	id: string;
	index: number;
	name: string;
	active: boolean;
	paneCommand?: string;
	paneTitle?: string;
	cwd?: string;
	metadata: WindowMetadata;
};

export type MonitorLease = {
	pid: number;
	paneId?: string;
	windowId?: string;
	expiresAt: number;
};

export type ManualSessionName = {
	name: string;
	windowId?: string;
	paneId?: string;
	pid?: number;
	updatedAt: number;
};

export function runTmux(args: string[]): string | undefined {
	if (!process.env.TMUX) return undefined;
	const result = spawnSync("tmux", args, { encoding: "utf8" });
	if (result.status !== 0) return undefined;
	return result.stdout.trim();
}

export function runTmuxOk(args: string[]): boolean {
	if (!process.env.TMUX) return false;
	return spawnSync("tmux", args, { stdio: "ignore" }).status === 0;
}

export function getOwnWindowId(): string | undefined {
	const paneId = process.env.TMUX_PANE;
	if (!paneId) return undefined;
	return runTmux(["display-message", "-p", "-t", paneId, "#{window_id}"]);
}

export function getOwnSessionId(): string | undefined {
	const paneId = process.env.TMUX_PANE;
	if (!paneId) return undefined;
	return runTmux(["display-message", "-p", "-t", paneId, "#{session_id}"]);
}

export function windowExists(windowId: string | undefined): boolean {
	if (!windowId) return false;
	return Boolean(runTmux(["display-message", "-p", "-t", windowId, "#{window_id}"]));
}

export function paneExists(paneId: string | undefined): boolean {
	if (!paneId) return false;
	return Boolean(runTmux(["display-message", "-p", "-t", paneId, "#{pane_id}"]));
}

export function renameSession(sessionName: string): void {
	const sessionId = getOwnSessionId();
	if (!sessionId) return;
	runTmuxOk(["rename-session", "-t", sessionId, literalTmuxTitle(sessionName)]);
}

/** The primary Pi window can replace a generated session name before the shared monitor runs. */
export function renameGeneratedSession(project: string, task: string): void {
	const id = getOwnSessionId();
	if (!id) return;
	const current = runTmux(["display-message", "-p", "-t", id, "#{session_name}"]);
	const owned = getSessionOption(id, PROJECT_TITLE_OPTION);
	if (!current || (current !== owned && !/-\d{6}-\d+$/.test(current))) return;
	const wid = getOwnWindowId();
	const windows = runTmux(["list-windows", "-t", id, "-F", "#{window_id} #{window_panes}"])?.split("\n");
	if (!wid || windows?.[0] !== `${wid} 1`) return;
	const base = normalizeSessionName(`${project}|${task}`);
	if (!base?.includes("|") || current === base) return;
	if (runTmuxOk(["rename-session", "-t", id, base])) {
		setSessionOption(id, PROJECT_TITLE_OPTION, base);
	} else {
		const suffix = ` (${id.slice(1)})`;
		const alternate = `${base.slice(0, MAX_SESSION_NAME_LENGTH - suffix.length).trimEnd()}${suffix}`;
		if (runTmuxOk(["rename-session", "-t", id, alternate])) setSessionOption(id, PROJECT_TITLE_OPTION, alternate);
	}
}

/** Listen on tmux's event stream, without polling or handling keystrokes. */
export function watchPaneFocusOut(onLeave: () => void): () => void {
	const pane = process.env.TMUX_PANE;
	if (!process.env.TMUX || !pane || !/^%\d+$/.test(pane)) return () => {};
	const args = ["wait-for", "-E", "-F", `#{==:#{pane},${pane}}`, "pane-focus-out"];
	let stopped = false;
	let child = arm();
	function arm() {
		const waiter = spawn("tmux", args, { stdio: "ignore" });
		waiter.on("error", () => {});
		waiter.on("exit", (code) => {
			if (stopped || code !== 0) return;
			child = arm();
			onLeave();
		});
		return waiter;
	}
	return () => {
		stopped = true;
		child.kill();
	};
}

// Names are format-expanded by tmux; a trailing semicolon is parsed as a
// command separator unless followed by a no-op format.
function literalTmuxTitle(title: string): string {
	const escaped = title.replaceAll("#", "##");
	return escaped.endsWith(";") ? `${escaped}#{l:}` : escaped;
}

export function renameWindow(task: string, agentType?: string): void {
	const label = buildWindowLabel(task, agentType);
	const windowId = getOwnWindowId();
	if (windowId) {
		runTmuxOk(["rename-window", "-t", windowId, literalTmuxTitle(label)]);
	}
	setPaneTitle(label);
}

export function setPaneTitle(title: string): void {
	const paneId = process.env.TMUX_PANE;
	if (!paneId) return;
	runTmuxOk(["select-pane", "-t", paneId, "-T", literalTmuxTitle(title)]);
}

export function enablePaneBorders(): void {
	runTmuxOk(["set-option", "-g", "pane-border-status", "top"]);
	runTmuxOk(["set-option", "-g", "pane-border-format", " #{pane_title} "]);
}

export function disablePaneBorders(): void {
	runTmuxOk(["set-option", "-g", "pane-border-status", "off"]);
}

export function restoreAutomaticWindowRename(): void {
	const windowId = getOwnWindowId();
	if (!windowId) return;
	runTmuxOk(["set-window-option", "-t", windowId, "automatic-rename", "on"]);
}

export function setWindowOption(windowId: string, option: string, value: string): void {
	runTmuxOk(["set-window-option", "-t", windowId, option, value]);
}

export function getWindowOption(windowId: string, option: string): string | undefined {
	return runTmux(["show-window-options", "-v", "-t", windowId, option]);
}

export function unsetWindowOption(windowId: string, option: string): void {
	runTmuxOk(["set-window-option", "-u", "-t", windowId, option]);
}

export function setSessionOption(sessionId: string, option: string, value: string): void {
	runTmuxOk(["set-option", "-t", sessionId, option, value]);
}

export function getSessionOption(sessionId: string, option: string): string | undefined {
	return runTmux(["show-options", "-v", "-t", sessionId, option]);
}

export function unsetSessionOption(sessionId: string, option: string): void {
	runTmuxOk(["set-option", "-u", "-t", sessionId, option]);
}

export function getWindowHistory(windowId: string, agentType?: string): string[] {
	const raw = getWindowOption(windowId, WINDOW_HISTORY_OPTION);
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed
			.map((value) => normalizeWindowTask(String(value), agentType))
			.filter((value): value is string => Boolean(value))
			.slice(0, WINDOW_HISTORY_LIMIT);
	} catch {
		return [];
	}
}

export function recordWindowMetadata(task: string, project: string, agentType?: string): void {
	const windowId = getOwnWindowId();
	if (!windowId) return;
	const history = getWindowHistory(windowId, agentType);
	const normalizedTask = normalizeWindowTask(task, agentType);
	const nextHistory = normalizedTask
		? [normalizedTask, ...history.filter((item) => item !== normalizedTask)].slice(0, WINDOW_HISTORY_LIMIT)
		: history.slice(0, WINDOW_HISTORY_LIMIT);

	setWindowOption(windowId, WINDOW_IS_PI_OPTION, "1");
	setWindowOption(windowId, WINDOW_AGENT_TYPE_OPTION, agentType ?? "");
	setWindowOption(windowId, WINDOW_PROJECT_OPTION, project);
	setWindowOption(windowId, WINDOW_CWD_OPTION, process.cwd());
	setWindowOption(windowId, WINDOW_HISTORY_OPTION, JSON.stringify(nextHistory));
	setWindowOption(windowId, WINDOW_UPDATED_AT_OPTION, String(Date.now()));
}

export function recordManualSessionName(name: string): void {
	const sessionId = getOwnSessionId();
	if (!sessionId) return;
	const manual: ManualSessionName = {
		name,
		windowId: getOwnWindowId(),
		paneId: process.env.TMUX_PANE,
		pid: process.pid,
		updatedAt: Date.now(),
	};
	setSessionOption(sessionId, SESSION_MANUAL_NAME_OPTION, JSON.stringify(manual));
}

export function isSolePiPane(): boolean {
	const sessionId = getOwnSessionId();
	const paneId = process.env.TMUX_PANE;
	if (!sessionId || !paneId) return false;
	const panes = runTmux(["list-panes", "-s", "-t", sessionId, "-F", "#{pane_id}"]);
	return panes === paneId;
}

export function readManualSessionName(sessionId: string): ManualSessionName | undefined {
	const raw = getSessionOption(sessionId, SESSION_MANUAL_NAME_OPTION);
	if (!raw) return undefined;
	try {
		const parsed = JSON.parse(raw) as Partial<ManualSessionName>;
		if (typeof parsed.name !== "string" || !parsed.name.trim()) return undefined;
		return {
			name: parsed.name.trim(),
			windowId: typeof parsed.windowId === "string" ? parsed.windowId : undefined,
			paneId: typeof parsed.paneId === "string" ? parsed.paneId : undefined,
			pid: typeof parsed.pid === "number" ? parsed.pid : undefined,
			updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
		};
	} catch {
		return undefined;
	}
}

export function clearManualSessionNameIfOwned(): void {
	const sessionId = getOwnSessionId();
	const windowId = getOwnWindowId();
	if (!sessionId || !windowId) return;
	const manual = readManualSessionName(sessionId);
	if (manual?.pid === process.pid || (!manual?.pid && manual?.windowId === windowId)) {
		unsetSessionOption(sessionId, SESSION_MANUAL_NAME_OPTION);
	}
}

export function readMonitorLease(sessionId: string): MonitorLease | undefined {
	const raw = getSessionOption(sessionId, SESSION_MONITOR_LEASE_OPTION);
	if (!raw) return undefined;
	try {
		const parsed = JSON.parse(raw) as Partial<MonitorLease>;
		if (typeof parsed.pid !== "number" || typeof parsed.expiresAt !== "number") return undefined;
		return {
			pid: parsed.pid,
			paneId: typeof parsed.paneId === "string" ? parsed.paneId : undefined,
			windowId: typeof parsed.windowId === "string" ? parsed.windowId : undefined,
			expiresAt: parsed.expiresAt,
		};
	} catch {
		return undefined;
	}
}

export function writeMonitorLease(sessionId: string, expiresAt: number): void {
	const lease: MonitorLease = {
		pid: process.pid,
		paneId: process.env.TMUX_PANE,
		windowId: getOwnWindowId(),
		expiresAt,
	};
	setSessionOption(sessionId, SESSION_MONITOR_LEASE_OPTION, JSON.stringify(lease));
}

export function listSessionWindows(sessionId: string): TmuxWindowInfo[] {
	const raw = runTmux([
		"list-windows",
		"-t",
		sessionId,
		"-F",
		"#{window_id}\t#{window_index}\t#{window_name}\t#{window_active}",
	]);
	if (!raw) return [];

	return raw.split(/\r?\n/)
		.map((line) => parseWindowLine(line))
		.filter((window): window is TmuxWindowInfo => Boolean(window));
}

function parseWindowLine(line: string): TmuxWindowInfo | undefined {
	const [id, indexRaw, name, activeRaw] = line.split("\t");
	if (!id) return undefined;
	const pane = getActivePaneInfo(id);
	const metadata = readWindowMetadata(id);
	return {
		id,
		index: Number(indexRaw),
		name: name ?? "",
		active: activeRaw === "1",
		paneCommand: pane?.command,
		paneTitle: pane?.title,
		cwd: pane?.cwd ?? metadata.cwd,
		metadata,
	};
}

function getActivePaneInfo(windowId: string): { command?: string; cwd?: string; title?: string } | undefined {
	const raw = runTmux([
		"list-panes",
		"-t",
		windowId,
		"-F",
		"#{pane_active}\t#{pane_current_command}\t#{pane_current_path}\t#{pane_title}",
	]);
	if (!raw) return undefined;

	const lines = raw.split(/\r?\n/);
	const activeLine = lines.find((line) => line.startsWith("1\t")) ?? lines[0];
	const [, command, cwd, title] = activeLine.split("\t");
	return { command, cwd, title };
}

function readWindowMetadata(windowId: string): WindowMetadata {
	const agentType = getWindowOption(windowId, WINDOW_AGENT_TYPE_OPTION) || undefined;
	return {
		agentType,
		cwd: getWindowOption(windowId, WINDOW_CWD_OPTION),
		history: getWindowHistory(windowId, agentType),
		isPi: getWindowOption(windowId, WINDOW_IS_PI_OPTION) === "1",
		project: getWindowOption(windowId, WINDOW_PROJECT_OPTION) || undefined,
		updatedAt: Number(getWindowOption(windowId, WINDOW_UPDATED_AT_OPTION)) || undefined,
	};
}
