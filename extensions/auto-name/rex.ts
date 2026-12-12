import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { MONITOR_DEBOUNCE_MS, MONITOR_INTERVAL_MS } from "./constants.ts";
import { generateSessionName, inputFingerprint, type SessionWindowSummary } from "./naming.ts";
import { normalizeSessionName } from "./names.ts";
import { redactNamingText } from "./request-topic.ts";
import { isSetupOnlyTopic } from "./topic-rules.mjs";

const exec = promisify(execFile);
type WorkspaceWindow = SessionWindowSummary & { manual?: boolean };
type Snapshot = { sessionId: string; label: string; base: string; windows: WorkspaceWindow[]; panes: number };

export async function rexAction<T>(block: string, action: string, args: object, session = block): Promise<T | undefined> {
	const { stdout } = await exec("rex", ["--autostart=false", "--timeout", "3s", "do", "-s", session, "-b", block,
		action, "--args", JSON.stringify(args)], { timeout: 4000 });
	return stdout.trim() ? JSON.parse(stdout) as T : undefined;
}

function evidence(snapshot: Snapshot): WorkspaceWindow[] {
	return snapshot.windows.map(({ currentName, history, ...window }) => ({
		...window,
		currentName: isSetupOnlyTopic(currentName) ? "" : redactNamingText(currentName),
		history: Array.isArray(history) ? history.filter((title) => !isSetupOnlyTopic(title)).map(redactNamingText) : [],
	}));
}

export async function reviewRexWorkspace(ctx: ExtensionContext, block: string, cwd: string,
	previous?: string, active = () => true): Promise<string | undefined> {
	const args = { pid: process.pid, cwd };
	const snapshot = await rexAction<Snapshot>(block, "pi_session_name", args);
	if (!snapshot || !Array.isArray(snapshot.windows) || !active()) return previous;
	const windows = evidence(snapshot);
	const firstTask = windows.find((window) => window.isPi && window.currentName);
	if (!firstTask) return undefined;
	const fingerprint = inputFingerprint(JSON.stringify([snapshot.sessionId, windows]));
	if (fingerprint === previous) return previous;

	let topic = firstTask.currentName;
	if (!(snapshot.panes === 1 && firstTask.manual)) {
		// The first tab leads, with the other tabs and their title history as context,
		// just as in tmux. The workspace path is stable even if the model changes it.
		const [primaryWindow, ...supportingWindows] = windows;
		const generated = await generateSessionName(ctx, {
			currentSessionName: snapshot.label,
			suggestedPrefix: snapshot.base,
			primaryWindow,
			supportingWindows,
		}).catch(() => undefined);
		if (generated && generated.includes("|")) topic = generated.slice(generated.indexOf("|") + 1);
		else if (snapshot.label !== snapshot.base) return fingerprint;
	}
	const normalized = normalizeSessionName(topic.replaceAll("|", " "));
	if (!normalized || !active()) return previous;

	// The model can finish after a tab is closed, retitled, or moved to another workspace.
	const fresh = await rexAction<Snapshot>(block, "pi_session_name", args, snapshot.sessionId);
	if (!fresh || fresh.label !== snapshot.label || !Array.isArray(fresh.windows)
		|| inputFingerprint(JSON.stringify([fresh.sessionId, evidence(fresh)])) !== fingerprint || !active()) return previous;
	await rexAction(block, "pi_session_name", { ...args, topic: normalized, expected: snapshot.label }, snapshot.sessionId);
	return fingerprint;
}

export class RexSessionNameMonitor {
	private ctx?: ExtensionContext;
	private interval?: ReturnType<typeof setInterval>;
	private debounce?: ReturnType<typeof setTimeout>;
	private previous?: string;
	private running = false;

	constructor(private block: string, private cwd: string) {}

	start(ctx: ExtensionContext): void {
		this.ctx = ctx;
		this.requestTick();
		if (this.interval) return;
		this.interval = setInterval(() => this.requestTick(), MONITOR_INTERVAL_MS);
		this.interval.unref?.();
	}

	requestTick(): void {
		if (!this.ctx) return;
		if (this.debounce) clearTimeout(this.debounce);
		this.debounce = setTimeout(async () => {
			const ctx = this.ctx;
			if (!ctx || this.running) return;
			this.running = true;
			try {
				this.previous = await reviewRexWorkspace(ctx, this.block, this.cwd, this.previous, () => this.ctx === ctx);
			} catch {
				// Retain the existing label when Rex is unavailable.
			} finally {
				this.running = false;
			}
		}, MONITOR_DEBOUNCE_MS);
		this.debounce.unref?.();
	}

	stop(): void {
		this.ctx = undefined;
		clearInterval(this.interval);
		clearTimeout(this.debounce);
		this.interval = this.debounce = undefined;
	}
}
