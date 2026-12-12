import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { option } from "../lib/settings.ts";
import { MONITOR_DEBOUNCE_MS, MONITOR_INTERVAL_MS, MONITOR_LEASE_MS } from "./constants.ts";
import { chooseSuggestedPrefix, generateSessionName, summarizeWindows } from "./naming.ts";
import { isInternalSessionName, normalizeSessionName } from "./names.ts";
import { isLiveSolePiPane } from "./sole-pi-pane.mjs";
import {
	getOwnSessionId,
	listSessionWindows,
	paneExists,
	readManualSessionName,
	readMonitorLease,
	renameSession,
	runTmux,
	windowExists,
	writeMonitorLease,
} from "./tmux.ts";

export class SessionNameMonitor {
	private ctx?: ExtensionContext;
	private interval?: ReturnType<typeof setInterval>;
	private debounce?: ReturnType<typeof setTimeout>;
	private lastSnapshotHash?: string;
	private namingInFlight = false;

	start(ctx: ExtensionContext): void {
		if (!process.env.TMUX || !option("auto-name", "shareWorkspace", false)) return;
		this.ctx = ctx;
		this.requestTick();
		if (!this.interval) {
			this.interval = setInterval(() => this.requestTick(), MONITOR_INTERVAL_MS);
			this.interval.unref?.();
		}
	}

	stop(): void {
		this.ctx = undefined;
		if (this.interval) clearInterval(this.interval);
		if (this.debounce) clearTimeout(this.debounce);
		this.interval = undefined;
		this.debounce = undefined;
	}

	requestTick(): void {
		if (!this.ctx || !process.env.TMUX) return;
		if (this.debounce) clearTimeout(this.debounce);
		this.debounce = setTimeout(() => {
			this.debounce = undefined;
			this.tick().catch(() => {});
		}, MONITOR_DEBOUNCE_MS);
		this.debounce.unref?.();
	}

	private async tick(): Promise<void> {
		if (this.namingInFlight) return;
		const ctx = this.ctx;
		const sessionId = getOwnSessionId();
		if (!ctx || !sessionId || !this.claimLease(sessionId)) return;

		const manual = readManualSessionName(sessionId);
		const panes = runTmux(["list-panes", "-s", "-t", sessionId, "-F", "#{pane_id}"]);
		if (manual?.name && !isInternalSessionName(manual.name)
			&& (!manual.windowId || windowExists(manual.windowId))
			&& isLiveSolePiPane(manual, panes, processExists)) {
			this.lastSnapshotHash = undefined;
			if (getOwnSessionId() === sessionId) renameSession(manual.name);
			return;
		}

		if (getOwnSessionId() !== sessionId) return;
		const windows = listSessionWindows(sessionId);
		if (windows.length < 2) {
			this.lastSnapshotHash = undefined;
			return; // Sesh reads single-window labels directly.
		}

		const [primaryWindow, ...supportingWindows] = summarizeWindows(windows);
		if (!primaryWindow) return;
		const snapshotHash = JSON.stringify({ primaryWindow, supportingWindows });
		if (snapshotHash === this.lastSnapshotHash) return;
		this.lastSnapshotHash = snapshotHash;

		this.namingInFlight = true;
		try {
			const currentSessionName = getCurrentSessionName(sessionId) ?? "";
			if (getOwnSessionId() !== sessionId || this.ctx !== ctx) return;
			const generated = await generateSessionName(ctx, {
				currentSessionName,
				suggestedPrefix: chooseSuggestedPrefix(primaryWindow),
				primaryWindow,
				supportingWindows,
			});
			const normalized = normalizeSessionName(generated);
			if (normalized && this.ctx === ctx && getOwnSessionId() === sessionId && Number(runTmux([
				"display-message", "-p", "-t", sessionId, "#{session_windows}",
			])) > 1) renameSession(normalized);
		} finally {
			this.namingInFlight = false;
		}
	}

	private claimLease(sessionId: string): boolean {
		const now = Date.now();
		const lease = readMonitorLease(sessionId);
		if (lease?.pid === process.pid) {
			writeMonitorLease(sessionId, now + MONITOR_LEASE_MS);
			return true;
		}

		if (lease && lease.expiresAt > now && processExists(lease.pid) && (!lease.paneId || paneExists(lease.paneId))) {
			return false;
		}

		writeMonitorLease(sessionId, now + MONITOR_LEASE_MS);
		return true;
	}
}

function getCurrentSessionName(sessionId: string): string | undefined {
	return runTmux(["display-message", "-p", "-t", sessionId, "#S"]);
}

function processExists(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}
