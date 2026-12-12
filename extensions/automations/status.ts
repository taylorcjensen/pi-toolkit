import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { promisify } from "node:util";
import { readAutomationHistory } from "./history.ts";
import { launchAgentLabel } from "./plist.ts";
import { lockPath, type AutomationPaths } from "./paths.ts";
import { listAutomations } from "./storage.ts";
import { planSync } from "./sync.ts";
import type { AutomationRunRecord } from "./types.ts";

export type AutomationScheduleState = "current" | "pending-add" | "pending-change" | "pending-remove" | "disabled" | "launchd-off";

const execFileAsync = promisify(execFile);

export type LaunchAgentInspector = (name: string) => Promise<boolean>;

export type AutomationStatus = {
	name: string;
	enabled: boolean;
	once: boolean;
	scheduleState: AutomationScheduleState;
	launchdLoaded: boolean | null;
	lockPresent: boolean;
	latestRun?: Omit<AutomationRunRecord, "output" | "conditionOutput" | "error"> & { hasOutput: boolean; hasError: boolean };
};

async function pathExists(path: string): Promise<boolean> {
	try {
		await lstat(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}

function scheduleState(enabled: boolean, action: "add" | "change" | "remove" | "unchanged" | undefined): AutomationScheduleState {
	if (action === "add") return "pending-add";
	if (action === "change") return "pending-change";
	if (action === "remove") return "pending-remove";
	return enabled ? "current" : "disabled";
}

function summarizeRun(record: AutomationRunRecord): AutomationStatus["latestRun"] {
	const { output, conditionOutput: _conditionOutput, error, ...metadata } = record;
	return { ...metadata, hasOutput: output.length > 0, hasError: Boolean(error) };
}

async function defaultLaunchAgentInspector(name: string, prefix: string): Promise<boolean> {
	const userId = process.getuid?.();
	if (userId === undefined) throw new Error("cannot determine user ID for launchd domain");
	try {
		await execFileAsync("launchctl", ["print", `gui/${userId}/${launchAgentLabel(name, prefix)}`]);
		return true;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (/(?:could not find service|service not found|no such process|failed:\s*3)\b/i.test(message)) return false;
		throw new Error(`failed to inspect launchd state for '${name}': ${message}`);
	}
}

export async function getAutomationStatuses(
	paths: AutomationPaths,
	options: { inspectLaunchAgent?: LaunchAgentInspector } = {},
): Promise<AutomationStatus[]> {
	const inspectLaunchAgent = options.inspectLaunchAgent ?? ((name: string) => defaultLaunchAgentInspector(name, paths.labelPrefix));
	const definitions = await listAutomations(paths);
	const actions = new Map((paths.launchd ? await planSync(paths) : []).map((action) => [action.name, action.kind]));
	return await Promise.all(definitions.map(async (definition) => {
		const history = await readAutomationHistory(paths, definition.name, { limit: 1 });
		return {
			name: definition.name,
			enabled: definition.enabled,
			once: definition.once,
			scheduleState: paths.launchd ? scheduleState(definition.enabled, actions.get(definition.name)) : "launchd-off",
			launchdLoaded: paths.launchd ? await inspectLaunchAgent(definition.name) : null,
			lockPresent: await pathExists(lockPath(paths, definition.name)),
			...(history.records[0] ? { latestRun: summarizeRun(history.records[0]) } : {}),
		};
	}));
}
