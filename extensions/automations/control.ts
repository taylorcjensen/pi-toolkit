import { createAutomation, listAutomations, readAutomation, removeAutomation, writeAutomation } from "./storage.ts";
import { defaultAutomationPaths, type AutomationPaths } from "./paths.ts";
import { readAutomationHistory, type AutomationHistory } from "./history.ts";
import { runAutomation } from "./runner.ts";
import { getAutomationStatuses } from "./status.ts";
import { planSync, synchronizeLaunchAgents } from "./sync.ts";
import type { ReconcileAction } from "./plist.ts";
import type { AutomationDefinition, AutomationRunRecord, ValidatedAutomation } from "./types.ts";
import { assertSafeAutomationName } from "./validation.ts";

const MAX_LIST_RESULTS = 200;
const MAX_PROMPT_PREVIEW = 8_000;
const MAX_COMMAND_PREVIEW = 2_000;
const MAX_RUN_OUTPUT_PREVIEW = 4_000;
const MAX_ERROR_PREVIEW = 1_000;

export type AutomationChanges = {
	prompt?: string;
	schedule?: AutomationDefinition["schedule"];
	cwd?: string | null;
	model?: string | null;
	skills?: string[];
	condition?: AutomationDefinition["condition"] | null;
	timeoutSeconds?: number;
	enabled?: boolean;
	once?: boolean;
	notify?: AutomationDefinition["notify"];
};

export type AutomationAction =
	| { action: "list" }
	| { action: "get"; name: string }
	| { action: "add"; definition: AutomationDefinition }
	| { action: "update"; name: string; changes: AutomationChanges }
	| { action: "enable"; name: string }
	| { action: "disable"; name: string }
	| { action: "remove"; name: string }
	| { action: "run"; name: string }
	| { action: "sync"; dryRun?: boolean }
	| { action: "status"; name?: string }
	| { action: "history"; name: string; limit?: number };

export type AutomationControlDependencies = {
	paths?: AutomationPaths;
	create?: typeof createAutomation;
	list?: typeof listAutomations;
	read?: typeof readAutomation;
	write?: typeof writeAutomation;
	remove?: typeof removeAutomation;
	synchronize?: typeof synchronizeLaunchAgents;
	plan?: typeof planSync;
	run?: typeof runAutomation;
	history?: typeof readAutomationHistory;
	statuses?: typeof getAutomationStatuses;
};

function truncate(value: string, maximum: number): { value: string; truncated: boolean } {
	if (value.length <= maximum) return { value, truncated: false };
	return { value: value.slice(0, maximum), truncated: true };
}

function definitionView(definition: ValidatedAutomation): Record<string, unknown> {
	const prompt = truncate(definition.prompt, MAX_PROMPT_PREVIEW);
	const command = definition.condition ? truncate(definition.condition.command, MAX_COMMAND_PREVIEW) : undefined;
	return {
		...definition,
		prompt: prompt.value,
		...(prompt.truncated ? { promptTruncated: true } : {}),
		...(definition.condition ? {
			condition: { ...definition.condition, command: command!.value },
			...(command!.truncated ? { conditionCommandTruncated: true } : {}),
		} : {}),
	};
}

function definitionSummary(definition: ValidatedAutomation): Record<string, unknown> {
	return {
		name: definition.name,
		enabled: definition.enabled,
		once: definition.once,
		schedule: definition.schedule,
		...(definition.cwd ? { cwd: definition.cwd } : {}),
		...(definition.model ? { model: definition.model } : {}),
		skills: definition.skills,
	};
}

function actionSummary(actions: ReconcileAction[]): Array<{ name: string; kind: ReconcileAction["kind"] }> {
	return actions.map(({ name, kind }) => ({ name, kind }));
}

function runView(record: AutomationRunRecord): Record<string, unknown> {
	const output = truncate(record.output, MAX_RUN_OUTPUT_PREVIEW);
	const error = record.error ? truncate(record.error, MAX_ERROR_PREVIEW) : undefined;
	return {
		...record,
		output: output.value,
		...(output.truncated ? { responseOutputTruncated: true } : {}),
		...(error ? { error: error.value, ...(error.truncated ? { responseErrorTruncated: true } : {}) } : {}),
	};
}

function historyView(history: AutomationHistory): Record<string, unknown> {
	return {
		truncated: history.truncated,
		records: history.records.map((record) => {
			const { output, conditionOutput, error, ...metadata } = record;
			return {
				...metadata,
				hasOutput: output.length > 0,
				hasConditionOutput: Boolean(conditionOutput),
				hasError: Boolean(error),
			};
		}),
	};
}

function applyChanges(current: ValidatedAutomation, changes: AutomationChanges): AutomationDefinition {
	const keys = Object.keys(changes);
	const allowed = new Set([
		"prompt", "schedule", "cwd", "model", "skills", "condition", "timeoutSeconds", "enabled", "once", "notify",
	]);
	const unknown = keys.filter((key) => !allowed.has(key));
	if (unknown.length > 0) throw new Error(`update changes have unknown or immutable field(s): ${unknown.join(", ")}`);
	if (keys.length === 0) throw new Error("update changes must include at least one field");

	const updated: Record<string, unknown> = { ...current };
	for (const [key, value] of Object.entries(changes)) {
		if (value === null) delete updated[key];
		else if (value !== undefined) updated[key] = value;
	}
	updated.version = current.version;
	updated.name = current.name;
	return updated as AutomationDefinition;
}

async function reconcileMutation(
	operation: string,
	paths: AutomationPaths,
	synchronize: typeof synchronizeLaunchAgents,
): Promise<Array<{ name: string; kind: ReconcileAction["kind"] }> | "launchd-off"> {
	if (!paths.launchd) return "launchd-off";
	try {
		return actionSummary(await synchronize(paths));
	} catch (error) {
		throw new Error(`${operation} was saved, but launchd reconciliation failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}

export async function executeAutomationAction(
	request: AutomationAction,
	dependencies: AutomationControlDependencies = {},
	signal?: AbortSignal,
): Promise<unknown> {
	const paths = dependencies.paths ?? defaultAutomationPaths();
	const create = dependencies.create ?? createAutomation;
	const list = dependencies.list ?? listAutomations;
	const read = dependencies.read ?? readAutomation;
	const write = dependencies.write ?? writeAutomation;
	const remove = dependencies.remove ?? removeAutomation;
	const synchronize = dependencies.synchronize ?? synchronizeLaunchAgents;
	const plan = dependencies.plan ?? planSync;
	const run = dependencies.run ?? runAutomation;
	const history = dependencies.history ?? readAutomationHistory;
	const statuses = dependencies.statuses ?? getAutomationStatuses;

	switch (request.action) {
		case "list": {
			const definitions = await list(paths);
			return {
				automations: definitions.slice(0, MAX_LIST_RESULTS).map(definitionSummary),
				truncated: definitions.length > MAX_LIST_RESULTS,
			};
		}
		case "get":
			assertSafeAutomationName(request.name);
			return definitionView(await read(paths, request.name));
		case "add": {
			const definition = await create(paths, request.definition);
			const reconciliation = await reconcileMutation(`automation '${definition.name}'`, paths, synchronize);
			return { automation: definitionSummary(definition), reconciliation };
		}
		case "update": {
			assertSafeAutomationName(request.name);
			const current = await read(paths, request.name);
			const definition = await write(paths, applyChanges(current, request.changes));
			const reconciliation = await reconcileMutation(`automation '${definition.name}'`, paths, synchronize);
			return { automation: definitionSummary(definition), reconciliation };
		}
		case "enable":
		case "disable": {
			assertSafeAutomationName(request.name);
			const current = await read(paths, request.name);
			const definition = await write(paths, { ...current, enabled: request.action === "enable" });
			const reconciliation = await reconcileMutation(`automation '${definition.name}'`, paths, synchronize);
			return { automation: definitionSummary(definition), reconciliation };
		}
		case "remove":
			assertSafeAutomationName(request.name);
			await read(paths, request.name);
			await remove(paths, request.name);
			return {
				removed: request.name,
				reconciliation: await reconcileMutation(`removal of automation '${request.name}'`, paths, synchronize),
			};
		case "run":
			assertSafeAutomationName(request.name);
			return runView(await run(paths, request.name, { trigger: "manual", signal }));
		case "sync": {
			const actions = request.dryRun ? await plan(paths) : await synchronize(paths);
			return { dryRun: request.dryRun ?? false, actions: actionSummary(actions) };
		}
		case "status": {
			const allStatuses = await statuses(paths);
			if (request.name === undefined) {
				return { statuses: allStatuses.slice(0, MAX_LIST_RESULTS), truncated: allStatuses.length > MAX_LIST_RESULTS };
			}
			assertSafeAutomationName(request.name);
			const status = allStatuses.find((entry) => entry.name === request.name);
			if (!status) throw new Error(`automation '${request.name}' does not exist`);
			return status;
		}
		case "history":
			assertSafeAutomationName(request.name);
			await read(paths, request.name);
			return { name: request.name, ...historyView(await history(paths, request.name, { limit: request.limit ?? 10 })) };
	}
}
