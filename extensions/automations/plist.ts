import { readFile, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { automationLabelPrefix, type AutomationPaths } from "./paths.ts";
import { NAME_PATTERN } from "./validation.ts";
import { SCHEDULE_KEYS, type CalendarSchedule, type ValidatedAutomation } from "./types.ts";

export type DesiredLaunchAgent = {
	name: string;
	label: string;
	path: string;
	contents: string;
};

export type ReconcileAction =
	| { kind: "add"; name: string; path: string; contents: string }
	| { kind: "change"; name: string; path: string; contents: string }
	| { kind: "remove"; name: string; path: string }
	| { kind: "unchanged"; name: string; path: string };

function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

function indent(depth: number): string {
	return "    ".repeat(depth);
}

function renderScheduleEntry(schedule: CalendarSchedule, depth: number): string[] {
	const lines = [`${indent(depth)}<dict>`];
	for (const key of SCHEDULE_KEYS) {
		const value = schedule[key];
		if (value === undefined) continue;
		lines.push(`${indent(depth + 1)}<key>${key}</key>`, `${indent(depth + 1)}<integer>${value}</integer>`);
	}
	lines.push(`${indent(depth)}</dict>`);
	return lines;
}

function renderSchedule(schedule: CalendarSchedule | CalendarSchedule[]): string[] {
	if (!Array.isArray(schedule)) return renderScheduleEntry(schedule, 2);
	return [
		`${indent(2)}<array>`,
		...schedule.flatMap((entry) => renderScheduleEntry(entry, 3)),
		`${indent(2)}</array>`,
	];
}

export function launchAgentLabel(name: string, prefix = automationLabelPrefix()): string {
	return `${prefix}.${name}`;
}

export function launchAgentFilename(name: string, prefix = automationLabelPrefix()): string {
	return `${launchAgentLabel(name, prefix)}.plist`;
}

export function generateLaunchAgentPlist(definition: ValidatedAutomation, paths: AutomationPaths): string {
	const label = launchAgentLabel(definition.name, paths.labelPrefix);
	const launchLog = join(paths.dataDir, "launchd", `${definition.name}.log`);
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
		'<plist version="1.0">',
		'<dict>',
		`${indent(1)}<key>Label</key>`,
		`${indent(1)}<string>${escapeXml(label)}</string>`,
		`${indent(1)}<key>ProgramArguments</key>`,
		`${indent(1)}<array>`,
		`${indent(2)}<string>${escapeXml(paths.entrypoint)}</string>`,
		`${indent(2)}<string>run</string>`,
		`${indent(2)}<string>${escapeXml(definition.name)}</string>`,
		`${indent(2)}<string>--scheduled</string>`,
		`${indent(1)}</array>`,
		`${indent(1)}<key>StartCalendarInterval</key>`,
		...renderSchedule(definition.schedule),
		`${indent(1)}<key>ProcessType</key>`,
		`${indent(1)}<string>Background</string>`,
		`${indent(1)}<key>Nice</key>`,
		`${indent(1)}<integer>10</integer>`,
		`${indent(1)}<key>Umask</key>`,
		`${indent(1)}<integer>63</integer>`,
		`${indent(1)}<key>StandardOutPath</key>`,
		`${indent(1)}<string>${escapeXml(launchLog)}</string>`,
		`${indent(1)}<key>StandardErrorPath</key>`,
		`${indent(1)}<string>${escapeXml(launchLog)}</string>`,
		'</dict>',
		'</plist>',
		'',
	].join("\n");
}

export function desiredLaunchAgents(definitions: ValidatedAutomation[], paths: AutomationPaths): Map<string, DesiredLaunchAgent> {
	const desired = new Map<string, DesiredLaunchAgent>();
	for (const definition of definitions.filter((entry) => entry.enabled).sort((a, b) => a.name.localeCompare(b.name))) {
		desired.set(definition.name, {
			name: definition.name,
			label: launchAgentLabel(definition.name, paths.labelPrefix),
			path: join(paths.launchAgentsDir, launchAgentFilename(definition.name, paths.labelPrefix)),
			contents: generateLaunchAgentPlist(definition, paths),
		});
	}
	return desired;
}

export function planLaunchAgentReconciliation(
	desired: Map<string, DesiredLaunchAgent>,
	installed: Map<string, { path: string; contents: string }>,
): ReconcileAction[] {
	const names = [...new Set([...desired.keys(), ...installed.keys()])].sort();
	return names.map((name) => {
		const wanted = desired.get(name);
		const current = installed.get(name);
		if (!wanted && current) return { kind: "remove", name, path: current.path };
		if (wanted && !current) return { kind: "add", name, path: wanted.path, contents: wanted.contents };
		if (wanted && current && wanted.contents !== current.contents) {
			return { kind: "change", name, path: wanted.path, contents: wanted.contents };
		}
		return { kind: "unchanged", name, path: wanted!.path };
	});
}

export async function readInstalledLaunchAgents(paths: AutomationPaths): Promise<Map<string, { path: string; contents: string }>> {
	let filenames: string[];
	try {
		filenames = await readdir(paths.launchAgentsDir);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map();
		throw error;
	}
	const prefix = `${paths.labelPrefix}.`;
	const installed = new Map<string, { path: string; contents: string }>();
	for (const filename of filenames.sort()) {
		if (!filename.startsWith(prefix) || !filename.endsWith(".plist")) continue;
		const name = basename(filename, ".plist").slice(prefix.length);
		if (!NAME_PATTERN.test(name)) continue;
		const path = join(paths.launchAgentsDir, filename);
		installed.set(name, { path, contents: await readFile(path, "utf8") });
	}
	return installed;
}
