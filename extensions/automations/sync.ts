import { execFile } from "node:child_process";
import { access, chmod, constants, mkdir, readFile, unlink } from "node:fs/promises";
import { promisify } from "node:util";
import { requireLaunchd, type AutomationPaths } from "./paths.ts";
import { desiredLaunchAgents, planLaunchAgentReconciliation, readInstalledLaunchAgents, type ReconcileAction } from "./plist.ts";
import { atomicWriteFile, listAutomations } from "./storage.ts";

const execFileAsync = promisify(execFile);

export type Launchctl = (args: string[]) => Promise<void>;

async function defaultLaunchctl(args: string[]): Promise<void> {
	await execFileAsync("launchctl", args);
}

function isAlreadyUnloaded(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /(?:no such process|could not find service|service not found|boot-out failed:\s*3)\b/i.test(message);
}

async function bootout(path: string, launchctl: Launchctl, userId: number): Promise<void> {
	try {
		await launchctl(["bootout", `gui/${userId}`, path]);
	} catch (error) {
		if (!isAlreadyUnloaded(error)) throw error;
	}
}

async function removeIfPresent(path: string): Promise<void> {
	await unlink(path).catch((error: NodeJS.ErrnoException) => {
		if (error.code !== "ENOENT") throw error;
	});
}

async function activateAdded(action: Extract<ReconcileAction, { kind: "add" }>, launchctl: Launchctl, userId: number): Promise<void> {
	await atomicWriteFile(action.path, action.contents, 0o644);
	try {
		await launchctl(["bootstrap", `gui/${userId}`, action.path]);
	} catch (error) {
		await removeIfPresent(action.path);
		throw error;
	}
}

async function activateChanged(action: Extract<ReconcileAction, { kind: "change" }>, launchctl: Launchctl, userId: number): Promise<void> {
	const previousContents = await readFile(action.path, "utf8");
	await bootout(action.path, launchctl, userId);
	await atomicWriteFile(action.path, action.contents, 0o644);
	try {
		await launchctl(["bootstrap", `gui/${userId}`, action.path]);
	} catch (activationError) {
		await atomicWriteFile(action.path, previousContents, 0o644);
		try {
			await launchctl(["bootstrap", `gui/${userId}`, action.path]);
		} catch (rollbackError) {
			throw new AggregateError([activationError, rollbackError], `failed to activate or restore launch agent '${action.name}'`);
		}
		throw activationError;
	}
}

export async function planSync(paths: AutomationPaths): Promise<ReconcileAction[]> {
	requireLaunchd(paths);
	const definitions = await listAutomations(paths);
	const desired = desiredLaunchAgents(definitions, paths);
	const installed = await readInstalledLaunchAgents(paths);
	return planLaunchAgentReconciliation(desired, installed);
}

export async function synchronizeLaunchAgents(
	paths: AutomationPaths,
	options: { launchctl?: Launchctl; userId?: number } = {},
): Promise<ReconcileAction[]> {
	requireLaunchd(paths);
	const launchctl = options.launchctl ?? defaultLaunchctl;
	const userId = options.userId ?? process.getuid?.();
	if (userId === undefined) throw new Error("cannot determine user ID for launchd domain");
	const actions = await planSync(paths);
	if (!options.launchctl && actions.some(({ kind }) => kind === "add" || kind === "change")) {
		await access(paths.entrypoint, constants.X_OK);
	}
	await mkdir(paths.launchAgentsDir, { recursive: true });
	const launchdLogDirectory = `${paths.dataDir}/launchd`;
	await mkdir(launchdLogDirectory, { recursive: true, mode: 0o700 });
	await chmod(launchdLogDirectory, 0o700);

	for (const action of actions) {
		if (action.kind === "unchanged") continue;
		if (action.kind === "remove") {
			await bootout(action.path, launchctl, userId);
			await removeIfPresent(action.path);
			continue;
		}
		if (action.kind === "add") await activateAdded(action, launchctl, userId);
		else await activateChanged(action, launchctl, userId);
	}
	return actions;
}
