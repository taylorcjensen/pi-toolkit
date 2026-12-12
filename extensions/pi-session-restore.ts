import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { spawnSync } from "node:child_process";
import { option as setting } from "./lib/settings.ts";

const option = "@pi_restore_session";

export default function piSessionRestore(pi: ExtensionAPI): void {
	const pane = process.env.TMUX_PANE;
	if (!process.env.TMUX || !pane || !/^%\d+$/.test(pane) || !setting("pi-session-restore", "publishPath", false)) return;

	function tmux(...args: string[]): string | undefined {
		const result = spawnSync("tmux", args, { encoding: "utf8" });
		return result.status === 0 ? result.stdout.trim() : undefined;
	}

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		const file = ctx.sessionManager.getSessionFile();
		if (!file) {
			tmux("set-option", "-p", "-u", "-t", pane, option);
			return;
		}
		tmux("set-option", "-p", "-t", pane, option, JSON.stringify({ file, pid: process.pid }));
	});
	pi.on("session_shutdown", () => {
		const saved = tmux("show-option", "-p", "-v", "-t", pane, option);
		if (!saved) return;
		try {
			if (JSON.parse(saved).pid === process.pid) {
				tmux("set-option", "-p", "-u", "-t", pane, option);
			}
		} catch {
			// A malformed option is not owned by this process.
		}
	});
}
