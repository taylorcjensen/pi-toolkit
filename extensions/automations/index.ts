import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Check, Errors } from "typebox/value";
import {
	executeAutomationAction,
	type AutomationAction,
	type AutomationControlDependencies,
} from "./control.ts";

const NAME_PATTERN = "^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$";
const MAX_TOOL_RESPONSE_CHARS = 32_000;
const strict = { additionalProperties: false } as const;

const nameSchema = Type.String({
	pattern: NAME_PATTERN,
	maxLength: 64,
	description: "Exact automation name",
});
const scheduleEntrySchema = Type.Object({
	Month: Type.Optional(Type.Integer({ minimum: 1, maximum: 12 })),
	Day: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
	Weekday: Type.Optional(Type.Integer({ minimum: 0, maximum: 6 })),
	Hour: Type.Optional(Type.Integer({ minimum: 0, maximum: 23 })),
	Minute: Type.Optional(Type.Integer({ minimum: 0, maximum: 59 })),
}, { ...strict, minProperties: 1 });
const scheduleSchema = Type.Union([
	scheduleEntrySchema,
	Type.Array(scheduleEntrySchema, { minItems: 1, maxItems: 64 }),
]);
const conditionSchema = Type.Object({
	command: Type.String({ minLength: 1, maxLength: 16_384 }),
	timeoutSeconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 86_400 })),
}, strict);
const notifySchema = Type.Object({
	discord: Type.Optional(Type.Boolean()),
}, strict);
const skillsSchema = Type.Array(
	Type.String({ pattern: "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$" }),
	{ maxItems: 32, uniqueItems: true },
);
const definitionSchema = Type.Object({
	version: Type.Literal(1),
	name: nameSchema,
	prompt: Type.String({ minLength: 1, maxLength: 200_000 }),
	schedule: scheduleSchema,
	cwd: Type.Optional(Type.String({ minLength: 1, maxLength: 4_096 })),
	model: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
	skills: Type.Optional(skillsSchema),
	condition: Type.Optional(conditionSchema),
	timeoutSeconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 86_400 })),
	enabled: Type.Optional(Type.Boolean()),
	once: Type.Optional(Type.Boolean()),
	notify: Type.Optional(notifySchema),
}, strict);
const changesSchema = Type.Object({
	prompt: Type.Optional(Type.String({ minLength: 1, maxLength: 200_000 })),
	schedule: Type.Optional(scheduleSchema),
	cwd: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 4_096 }), Type.Null()])),
	model: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 256 }), Type.Null()])),
	skills: Type.Optional(skillsSchema),
	condition: Type.Optional(Type.Union([conditionSchema, Type.Null()])),
	timeoutSeconds: Type.Optional(Type.Integer({ minimum: 1, maximum: 86_400 })),
	enabled: Type.Optional(Type.Boolean()),
	once: Type.Optional(Type.Boolean()),
	notify: Type.Optional(notifySchema),
}, { ...strict, minProperties: 1 });

const automationActionSchema = Type.Union([
	Type.Object({ action: Type.Literal("list") }, strict),
	Type.Object({ action: Type.Literal("get"), name: nameSchema }, strict),
	Type.Object({ action: Type.Literal("add"), definition: definitionSchema }, strict),
	Type.Object({ action: Type.Literal("update"), name: nameSchema, changes: changesSchema }, strict),
	Type.Object({ action: Type.Literal("enable"), name: nameSchema }, strict),
	Type.Object({ action: Type.Literal("disable"), name: nameSchema }, strict),
	Type.Object({ action: Type.Literal("remove"), name: nameSchema }, strict),
	Type.Object({ action: Type.Literal("run"), name: nameSchema }, strict),
	Type.Object({ action: Type.Literal("sync"), dryRun: Type.Optional(Type.Boolean()) }, strict),
	Type.Object({ action: Type.Literal("status"), name: Type.Optional(nameSchema) }, strict),
	Type.Object({
		action: Type.Literal("history"),
		name: nameSchema,
		limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20, default: 10 })),
	}, strict),
], { description: "A strict Pi automations management action" });

const actionNames = [
	"list", "get", "add", "update", "enable", "disable", "remove", "run", "sync", "status", "history",
] as const;

export const automationsParameters = Type.Object({
	action: Type.Unsafe<AutomationAction["action"]>({
		type: "string",
		enum: actionNames,
		description: "Automation operation to perform",
	}),
	name: Type.Optional(nameSchema),
	definition: Type.Optional(definitionSchema),
	changes: Type.Optional(changesSchema),
	dryRun: Type.Optional(Type.Boolean()),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20, default: 10 })),
}, {
	...strict,
	description: "Pi automations action. Required fields depend on action and are validated before routing.",
});

export function validateAutomationAction(value: unknown): AutomationAction {
	if (Check(automationActionSchema, value)) return value as AutomationAction;
	const error = [...Errors(automationActionSchema, value)][0];
	const location = error?.instancePath ? ` at ${error.instancePath}` : "";
	throw new Error(`invalid automations action${location}: ${error?.message ?? "input does not match an action contract"}`);
}

export async function executeAutomationsTool(
	params: unknown,
	signal?: AbortSignal,
	dependencies: AutomationControlDependencies = {},
): Promise<unknown> {
	return await executeAutomationAction(validateAutomationAction(params), dependencies, signal);
}

function boundedJson(value: unknown): string {
	const json = JSON.stringify(value, null, 2);
	if (json.length <= MAX_TOOL_RESPONSE_CHARS) return json;
	return `${json.slice(0, MAX_TOOL_RESPONSE_CHARS - 96)}\n[response bounded at ${MAX_TOOL_RESPONSE_CHARS} characters; narrow the request]`;
}

export default function automationsExtension(pi: ExtensionAPI): void {
	pi.registerTool<typeof automationsParameters>({
		name: "automations",
		label: "Automations",
		description: "Manage Pi automations. Lists, reads, validates, mutates, reconciles, runs, and inspects bounded status/history. Add, update, enable, disable, and remove automatically reconcile launchd only if configured on macOS. Remove and run require an exact name.",
		parameters: automationsParameters,
		async execute(_toolCallId, params, signal) {
			const result = await executeAutomationsTool(params, signal);
			return { content: [{ type: "text", text: boundedJson(result) }], details: undefined };
		},
	});
}
