import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { option } from "../lib/settings.ts";
import { assertSafeAutomationName } from "./validation.ts";

export type AutomationPaths = {
	definitionsDir: string;
	dataDir: string;
	launchAgentsDir: string;
	entrypoint: string;
	launchd: boolean;
	labelPrefix: string;
};

function absolutePath(path: string, key: string): string {
	if (!isAbsolute(path)) throw new Error(`${key} must be an absolute path`);
	return path;
}

export function agentDirectory(home?: string): string {
	const configured = process.env.PI_CODING_AGENT_DIR;
	if (home === undefined && configured) return absolutePath(configured, "PI_CODING_AGENT_DIR");
	return join(home ?? homedir(), ".pi", "agent");
}

export function automationLabelPrefix(): string {
	const prefix = option("automations", "labelPrefix", "local.pi-toolkit.automation");
	if (!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+){2,}$/.test(prefix)) {
		throw new Error("labelPrefix must contain at least three dot-separated label components");
	}
	return prefix;
}

export function defaultAutomationPaths(home?: string): AutomationPaths {
	const agent = agentDirectory(home);
	const root = home ?? homedir();
	const data = join(root, ".local", "share", "pi-automations");
	const entrypoint = join(agent, "bin", "pi-automations");
	return {
		definitionsDir: join(agent, "automations"),
		dataDir: home === undefined ? absolutePath(option("automations", "dataDir", data), "dataDir") : data,
		launchAgentsDir: join(root, "Library", "LaunchAgents"),
		entrypoint: home === undefined ? absolutePath(option("automations", "entrypoint", entrypoint), "entrypoint") : entrypoint,
		labelPrefix: automationLabelPrefix(),
		launchd: process.platform === "darwin" && option("automations", "launchd", false),
	};
}

export function requireLaunchd(paths: AutomationPaths): void {
	if (!paths.launchd) throw new Error("launchd requires macOS and options.automations.launchd: true");
}

export function definitionPath(paths: AutomationPaths, name: string): string {
	assertSafeAutomationName(name);
	return join(paths.definitionsDir, `${name}.json`);
}

export function historyPath(paths: AutomationPaths, name: string): string {
	assertSafeAutomationName(name);
	return join(paths.dataDir, "history", `${name}.jsonl`);
}

export function logPath(paths: AutomationPaths, name: string): string {
	assertSafeAutomationName(name);
	return join(paths.dataDir, "logs", `${name}.log`);
}

export function lockPath(paths: AutomationPaths, name: string): string {
	assertSafeAutomationName(name);
	return join(paths.dataDir, "locks", `${name}.lock`);
}
