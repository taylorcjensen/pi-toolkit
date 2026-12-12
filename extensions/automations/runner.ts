import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AutomationPaths } from "./paths.ts";
import { agentDirectory, lockPath, requireLaunchd } from "./paths.ts";
import { option } from "../lib/settings.ts";
import { acquireAutomationLock, type AutomationLock } from "./lock.ts";
import { combinedProcessOutput, processOutputMetadata, runProcess, type ProcessRequest } from "./process.ts";
import { appendAutomationLog, appendRunHistory, disableOnceAutomation, readAutomation } from "./storage.ts";
import { deliverDiscordNotification } from "./notify.ts";
import type { AutomationRunRecord, ProcessResult, RunStatus, ValidatedAutomation } from "./types.ts";
import { expandHomePath } from "./validation.ts";

export type RunnerDependencies = {
	now?: () => Date;
	runProcess?: (request: ProcessRequest) => Promise<ProcessResult>;
	acquireLock?: (path: string) => Promise<AutomationLock | null>;
	deliver?: (record: AutomationRunRecord) => Promise<{ ok: boolean; error?: string }>;
	disableOnce?: (paths: AutomationPaths, definition: ValidatedAutomation) => Promise<void>;
};

export type RunAutomationOptions = {
	trigger?: "scheduled" | "manual";
	piCommand?: string;
	home?: string;
	env?: NodeJS.ProcessEnv;
	signal?: AbortSignal;
};

export function resolveSkillPaths(skills: string[], home?: string): string[] {
	return skills.map((skill) => join(agentDirectory(home), "skills", skill, "SKILL.md"));
}

export function buildPiArguments(definition: ValidatedAutomation, home?: string): string[] {
	const args = ["--print", "--no-session", "--name", `automation:${definition.name}`];
	if (definition.model) args.push("--model", definition.model);
	for (const skillPath of resolveSkillPaths(definition.skills, home)) args.push("--skill", skillPath);
	args.push("--", definition.prompt);
	return args;
}

async function ensureSkillsExist(definition: ValidatedAutomation, home?: string): Promise<void> {
	for (const path of resolveSkillPaths(definition.skills, home)) {
		try {
			await access(path);
		} catch {
			throw new Error(`skill '${path}' does not exist`);
		}
	}
}

function makeRecord(input: {
	runId: string;
	name: string;
	trigger: "scheduled" | "manual";
	startedAt: Date;
	finishedAt: Date;
	status: RunStatus;
	exitCode: number;
	output?: string;
	outputBytes?: number;
	outputTruncated?: boolean;
	conditionOutput?: string;
	error?: string;
}): AutomationRunRecord {
	return {
		runId: input.runId,
		name: input.name,
		trigger: input.trigger,
		startedAt: input.startedAt.toISOString(),
		finishedAt: input.finishedAt.toISOString(),
		durationMs: Math.max(0, input.finishedAt.getTime() - input.startedAt.getTime()),
		status: input.status,
		exitCode: input.exitCode,
		output: input.output ?? "",
		...(input.outputBytes === undefined ? {} : { outputBytes: input.outputBytes }),
		...(input.outputTruncated === undefined ? {} : { outputTruncated: input.outputTruncated }),
		...(input.conditionOutput ? { conditionOutput: input.conditionOutput } : {}),
		...(input.error ? { error: input.error } : {}),
	};
}

async function persistRecord(paths: AutomationPaths, record: AutomationRunRecord): Promise<void> {
	await appendRunHistory(paths, record);
	await appendAutomationLog(paths, record);
}

export async function runAutomation(
	paths: AutomationPaths,
	name: string,
	options: RunAutomationOptions = {},
	dependencies: RunnerDependencies = {},
): Promise<AutomationRunRecord> {
	const now = dependencies.now ?? (() => new Date());
	const execute = dependencies.runProcess ?? runProcess;
	const acquireLock = dependencies.acquireLock ?? acquireAutomationLock;
	const deliver = dependencies.deliver ?? ((record) => deliverDiscordNotification(record, options.env));
	const disableOnce = dependencies.disableOnce ?? disableOnceAutomation;
	const trigger = options.trigger ?? "manual";
	if (trigger === "scheduled") requireLaunchd(paths);
	const runId = randomUUID();
	const startedAt = now();
	const definition = await readAutomation(paths, name);
	const cwd = expandHomePath(definition.cwd ?? "~", options.home ?? homedir());

	const finish = async (status: RunStatus, exitCode: number, details: Partial<AutomationRunRecord> = {}) => {
		const record = makeRecord({
			runId, name, trigger, startedAt, finishedAt: now(), status, exitCode,
			output: details.output, outputBytes: details.outputBytes, outputTruncated: details.outputTruncated,
			conditionOutput: details.conditionOutput, error: details.error,
		});
		await persistRecord(paths, record);
		return record;
	};

	if (!definition.enabled) return await finish("disabled", 0);
	try {
		await access(cwd);
	} catch {
		return await finish("error", 1, { error: `cwd does not exist: ${cwd}` });
	}

	if (definition.condition) {
		let result: ProcessResult;
		try {
			result = await execute({
				command: option("automations", "conditionShell", "/bin/sh"),
				args: ["-lc", definition.condition.command],
				cwd,
				env: options.env,
				timeoutSeconds: definition.condition.timeoutSeconds ?? 60,
				signal: options.signal,
			});
		} catch (error) {
			if (options.signal?.aborted) throw options.signal.reason ?? error;
			return await finish("error", 1, {
				error: `condition could not run: ${error instanceof Error ? error.message : String(error)}`,
			});
		}
		if (result.exitCode !== 0 || result.timedOut) {
			const metadata = processOutputMetadata(result);
			return await finish("skipped-condition", 0, {
				conditionOutput: combinedProcessOutput(result),
				...metadata,
				error: result.timedOut ? "condition timed out" : `condition exited ${result.exitCode}`,
			});
		}
	}

	const lock = await acquireLock(lockPath(paths, name));
	if (!lock) return await finish("skipped-overlap", 0);

	let record: AutomationRunRecord;
	let activeDefinition = definition;
	let capturedOutput = "";
	let capturedMetadata: { outputBytes?: number; outputTruncated?: boolean } = {};
	try {
		activeDefinition = await readAutomation(paths, name);
		if (!activeDefinition.enabled) {
			record = await finish("disabled", 0);
		} else {
			const activeCwd = expandHomePath(activeDefinition.cwd ?? "~", options.home ?? homedir());
			await access(activeCwd).catch(() => { throw new Error(`cwd does not exist: ${activeCwd}`); });
			await ensureSkillsExist(activeDefinition, options.home);
			const result = await execute({
				command: options.piCommand ?? "pi",
				args: buildPiArguments(activeDefinition, options.home),
				cwd: activeCwd,
				env: options.env,
				timeoutSeconds: activeDefinition.timeoutSeconds,
				signal: options.signal,
			});
			capturedOutput = combinedProcessOutput(result);
			capturedMetadata = processOutputMetadata(result);
			const status: RunStatus = result.timedOut ? "timeout" : result.exitCode === 0 ? "success" : "error";
			if (status === "success" && activeDefinition.once) await disableOnce(paths, activeDefinition);
			record = await finish(status, result.exitCode, { output: capturedOutput, ...capturedMetadata });
		}
	} catch (error) {
		if (options.signal?.aborted) throw options.signal.reason ?? error;
		record = await finish("error", 1, {
			output: capturedOutput,
			...capturedMetadata,
			error: error instanceof Error ? error.message : String(error),
		});
	} finally {
		await lock.release();
	}

	options.signal?.throwIfAborted();
	if (activeDefinition.notify.discord && record.status !== "disabled") {
		const delivery = await deliver(record);
		if (!delivery.ok) {
			const deliveryRecord = { ...record, error: [record.error, `delivery failed: ${delivery.error}`].filter(Boolean).join("; ") };
			await appendAutomationLog(paths, deliveryRecord);
		}
	}
	return record;
}
