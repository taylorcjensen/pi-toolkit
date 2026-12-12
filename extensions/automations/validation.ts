import { homedir } from "node:os";
import { option } from "../lib/settings.ts";
import { isAbsolute, join, normalize, resolve } from "node:path";
import {
	AUTOMATION_DEFINITION_VERSION,
	SCHEDULE_KEYS,
	type AutomationCondition,
	type CalendarSchedule,
	type ScheduleKey,
	type ValidatedAutomation,
} from "./types.ts";

export const NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SKILL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const ALLOWED_FIELDS = new Set([
	"version", "name", "prompt", "schedule", "cwd", "model", "skills", "condition",
	"timeoutSeconds", "enabled", "once", "notify",
]);
const SCHEDULE_RANGES: Record<ScheduleKey, readonly [number, number]> = {
	Month: [1, 12],
	Day: [1, 31],
	Weekday: [0, 6],
	Hour: [0, 23],
	Minute: [0, 59],
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownFields(value: Record<string, unknown>, allowed: Set<string>, context: string): void {
	const unknown = Object.keys(value).filter((key) => !allowed.has(key));
	if (unknown.length > 0) throw new Error(`${context} has unknown field(s): ${unknown.join(", ")}`);
}

function requireString(value: unknown, field: string, maximumLength: number): string {
	if (typeof value !== "string" || value.trim() === "") throw new Error(`${field} must be a non-empty string`);
	if (value.length > maximumLength) throw new Error(`${field} must be at most ${maximumLength} characters`);
	return value;
}

function optionalBoolean(value: unknown, field: string, fallback: boolean): boolean {
	if (value === undefined) return fallback;
	if (typeof value !== "boolean") throw new Error(`${field} must be a boolean`);
	return value;
}

function positiveInteger(value: unknown, field: string, fallback?: number): number {
	if (value === undefined && fallback !== undefined) return fallback;
	if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 86_400) {
		throw new Error(`${field} must be an integer from 1 to 86400`);
	}
	return value as number;
}

function validateScheduleEntry(value: unknown, context: string): CalendarSchedule {
	if (!isRecord(value)) throw new Error(`${context} must be an object`);
	if (Object.keys(value).length === 0) throw new Error(`${context} must contain at least one calendar field`);
	rejectUnknownFields(value, new Set(SCHEDULE_KEYS), context);

	const schedule: CalendarSchedule = {};
	for (const key of SCHEDULE_KEYS) {
		const fieldValue = value[key];
		if (fieldValue === undefined) continue;
		const [minimum, maximum] = SCHEDULE_RANGES[key];
		if (!Number.isInteger(fieldValue) || (fieldValue as number) < minimum || (fieldValue as number) > maximum) {
			throw new Error(`${context}.${key} must be an integer from ${minimum} to ${maximum}`);
		}
		schedule[key] = fieldValue as number;
	}
	return schedule;
}

function validateSchedule(value: unknown): CalendarSchedule | CalendarSchedule[] {
	if (!Array.isArray(value)) return validateScheduleEntry(value, "schedule");
	if (value.length === 0) throw new Error("schedule must not be an empty array");
	if (value.length > 64) throw new Error("schedule must contain at most 64 entries");
	return value.map((entry, index) => validateScheduleEntry(entry, `schedule[${index}]`));
}

function validateSkills(value: unknown): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.length > 32) throw new Error("skills must be an array with at most 32 entries");
	const skills = value.map((entry, index) => {
		if (typeof entry !== "string" || !SKILL_PATTERN.test(entry)) {
			throw new Error(`skills[${index}] must be a safe skill name`);
		}
		return entry;
	});
	if (new Set(skills).size !== skills.length) throw new Error("skills must not contain duplicates");
	return skills;
}

function validateCondition(value: unknown): AutomationCondition | undefined {
	if (value === undefined) return undefined;
	if (!isRecord(value)) throw new Error("condition must be an object");
	rejectUnknownFields(value, new Set(["command", "timeoutSeconds"]), "condition");
	return {
		command: requireString(value.command, "condition.command", 16_384),
		...(value.timeoutSeconds === undefined ? {} : {
			timeoutSeconds: positiveInteger(value.timeoutSeconds, "condition.timeoutSeconds"),
		}),
	};
}

function validateNotify(value: unknown): { discord: boolean } {
	const discord = option("automations", "discordByDefault", false);
	if (value === undefined) return { discord };
	if (!isRecord(value)) throw new Error("notify must be an object");
	rejectUnknownFields(value, new Set(["discord"]), "notify");
	return { discord: optionalBoolean(value.discord, "notify.discord", discord) };
}

export function validateAutomationDefinition(value: unknown, expectedName?: string): ValidatedAutomation {
	if (!isRecord(value)) throw new Error("automation definition must be an object");
	rejectUnknownFields(value, ALLOWED_FIELDS, "automation definition");
	if (value.version !== AUTOMATION_DEFINITION_VERSION) {
		throw new Error(`version must equal ${AUTOMATION_DEFINITION_VERSION}`);
	}
	const name = requireString(value.name, "name", 64);
	if (!NAME_PATTERN.test(name)) throw new Error("name must use lowercase letters, numbers, and interior hyphens only");
	if (expectedName !== undefined && name !== expectedName) {
		throw new Error(`definition name '${name}' must match filename '${expectedName}.json'`);
	}

	const cwd = value.cwd === undefined ? undefined : requireString(value.cwd, "cwd", 4096);
	if (cwd?.includes("\0")) throw new Error("cwd must not contain NUL bytes");
	const model = value.model === undefined ? undefined : requireString(value.model, "model", 256);

	return {
		version: AUTOMATION_DEFINITION_VERSION,
		name,
		prompt: requireString(value.prompt, "prompt", 200_000),
		schedule: validateSchedule(value.schedule),
		...(cwd === undefined ? {} : { cwd }),
		...(model === undefined ? {} : { model }),
		skills: validateSkills(value.skills),
		...(value.condition === undefined ? {} : { condition: validateCondition(value.condition) }),
		timeoutSeconds: positiveInteger(value.timeoutSeconds, "timeoutSeconds", 900),
		enabled: optionalBoolean(value.enabled, "enabled", true),
		once: optionalBoolean(value.once, "once", false),
		notify: validateNotify(value.notify),
	};
}

export function assertSafeAutomationName(name: string): void {
	if (!NAME_PATTERN.test(name)) throw new Error("unsafe automation name");
}

export function expandHomePath(value: string, home = homedir()): string {
	if (value === "~") return home;
	if (value.startsWith("~/")) return join(home, value.slice(2));
	return isAbsolute(value) ? normalize(value) : resolve(value);
}
