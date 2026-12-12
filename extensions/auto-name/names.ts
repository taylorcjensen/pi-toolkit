import { basename } from "node:path";
import { MAX_SESSION_NAME_LENGTH, MAX_WINDOW_TASK_LENGTH, PI } from "./constants.ts";

export type AutoNames = {
	windowTask: string;
};

export function normalizeAgentType(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
	const cleaned = raw
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	if (!cleaned || cleaned === "default") return undefined;
	return cleaned;
}

export function cleanRawName(raw: string): string {
	return raw
		.replace(/^\s*["']+|["']+\s*$/g, "")
		.replace(/\.+$/g, "")
		.trim();
}

export function isInternalSessionName(raw: string | undefined): boolean {
	if (!raw) return false;
	const normalized = cleanRawName(raw).toLowerCase();
	return /^subagent-[a-z0-9-]+-[a-f0-9]{6,}(?:-\d+)?$/.test(normalized) ||
		normalized.startsWith("subagent-");
}

export function normalizeSessionName(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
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
	return cleaned || undefined;
}

export function normalizeWindowTask(raw: string | undefined, agentType?: string): string | undefined {
	if (!raw) return undefined;
	let cleaned = stripWindowLabel(cleanRawName(raw), agentType).toLowerCase();

	if (agentType && cleaned.startsWith(`${agentType}:`)) {
		cleaned = cleaned.slice(agentType.length + 1).trim();
	}

	cleaned = cleaned
		.replace(/^[a-z0-9-]+:\s*/g, "")
		.replace(/[^a-z0-9 -]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, MAX_WINDOW_TASK_LENGTH)
		.trim();

	return cleaned || undefined;
}

export function stripWindowLabel(raw: string, agentType?: string): string {
	let cleaned = raw.replace(new RegExp(`^${PI}\\s*`, "u"), "").trim();
	if (agentType && cleaned.toLowerCase().startsWith(`${agentType}:`)) {
		cleaned = cleaned.slice(agentType.length + 1).trim();
	}
	return cleaned;
}

export function projectLabelFromCwd(cwd: string): string {
	return basename(cwd).replace(/^\./, "") || "work";
}

export function buildWindowLabel(task: string, agentType?: string): string {
	return `${PI} ${agentType ? `${agentType}:${task}` : task}`;
}

export function parseWindowResponse(raw: string, agentType?: string): AutoNames | undefined {
	const lines = raw
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);

	let windowRaw: string | undefined;
	for (const line of lines) {
		const windowMatch = line.match(/^window\s*[:=]\s*(.+)$/i);
		if (windowMatch) {
			windowRaw = windowMatch[1];
			break;
		}
	}

	if (!windowRaw && lines.length === 1) {
		windowRaw = lines[0];
	}

	const windowTask = normalizeWindowTask(windowRaw, agentType);
	return windowTask ? { windowTask } : undefined;
}

export function parseSessionResponse(raw: string): string | undefined {
	const lines = raw
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);

	for (const line of lines) {
		const sessionMatch = line.match(/^session\s*[:=]\s*(.+)$/i);
		if (sessionMatch) return normalizeSessionName(sessionMatch[1]);
	}

	if (lines.length === 1) return normalizeSessionName(lines[0]);
	return undefined;
}
