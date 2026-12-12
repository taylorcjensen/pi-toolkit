import { randomUUID } from "node:crypto";
import { appendFile, chmod, link, lstat, mkdir, open, readFile, readdir, rename, unlink } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import type { AutomationDefinition, AutomationRunRecord, ValidatedAutomation } from "./types.ts";
import type { AutomationPaths } from "./paths.ts";
import { definitionPath, historyPath, logPath } from "./paths.ts";
import { validateAutomationDefinition } from "./validation.ts";

async function ensurePrivateDirectory(path: string): Promise<void> {
	await mkdir(path, { recursive: true, mode: 0o700 });
	await chmod(path, 0o700);
}

export async function atomicWriteFile(path: string, contents: string, mode = 0o600): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
	const handle = await open(temporaryPath, "wx", mode);
	try {
		await handle.writeFile(contents, "utf8");
		await handle.sync();
		await handle.close();
		await rename(temporaryPath, path);
		await chmod(path, mode);
	} catch (error) {
		await handle.close().catch(() => undefined);
		await unlink(temporaryPath).catch(() => undefined);
		throw error;
	}
}

export async function readAutomation(paths: AutomationPaths, name: string): Promise<ValidatedAutomation> {
	const path = definitionPath(paths, name);
	const stats = await lstat(path);
	if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`automation definition is not a regular file: ${path}`);
	let parsed: unknown;
	try {
		parsed = JSON.parse(await readFile(path, "utf8"));
	} catch (error) {
		throw new Error(`failed to parse automation '${name}': ${error instanceof Error ? error.message : String(error)}`);
	}
	return validateAutomationDefinition(parsed, name);
}

export async function listAutomations(paths: AutomationPaths): Promise<ValidatedAutomation[]> {
	let entries;
	try {
		entries = await readdir(paths.definitionsDir, { withFileTypes: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
	const names = entries
		.filter((entry) => entry.isFile() && extname(entry.name) === ".json")
		.map((entry) => basename(entry.name, ".json"))
		.sort();
	const definitions: ValidatedAutomation[] = [];
	for (const name of names) definitions.push(await readAutomation(paths, name));
	return definitions;
}

export async function createAutomation(paths: AutomationPaths, definition: AutomationDefinition): Promise<ValidatedAutomation> {
	const validated = validateAutomationDefinition(definition);
	await ensurePrivateDirectory(paths.definitionsDir);
	const path = definitionPath(paths, validated.name);
	const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
	const handle = await open(temporaryPath, "wx", 0o600);
	try {
		await handle.writeFile(`${JSON.stringify(definition, null, 2)}\n`, "utf8");
		await handle.sync();
		await handle.close();
		await link(temporaryPath, path);
		await chmod(path, 0o600);
	} catch (error) {
		await handle.close().catch(() => undefined);
		if ((error as NodeJS.ErrnoException).code === "EEXIST") {
			throw new Error(`automation '${validated.name}' already exists`);
		}
		throw error;
	} finally {
		await unlink(temporaryPath).catch(() => undefined);
	}
	return validated;
}

export async function writeAutomation(paths: AutomationPaths, definition: AutomationDefinition): Promise<ValidatedAutomation> {
	const validated = validateAutomationDefinition(definition);
	await ensurePrivateDirectory(paths.definitionsDir);
	await atomicWriteFile(definitionPath(paths, validated.name), `${JSON.stringify(definition, null, 2)}\n`);
	return validated;
}

export async function disableOnceAutomation(paths: AutomationPaths, definition: ValidatedAutomation): Promise<void> {
	const current = await readAutomation(paths, definition.name);
	if (!current.once || !current.enabled) return;
	const persisted: AutomationDefinition = {
		...current,
		enabled: false,
	};
	await ensurePrivateDirectory(paths.definitionsDir);
	await atomicWriteFile(definitionPath(paths, definition.name), `${JSON.stringify(persisted, null, 2)}\n`);
}

export async function removeAutomation(paths: AutomationPaths, name: string): Promise<void> {
	await unlink(definitionPath(paths, name));
}

export async function appendRunHistory(paths: AutomationPaths, record: AutomationRunRecord): Promise<void> {
	const path = historyPath(paths, record.name);
	await ensurePrivateDirectory(dirname(path));
	await appendFile(path, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 });
	await chmod(path, 0o600);
}

export async function appendAutomationLog(paths: AutomationPaths, record: AutomationRunRecord): Promise<void> {
	const path = logPath(paths, record.name);
	await ensurePrivateDirectory(dirname(path));
	const header = `[${record.startedAt}] START name=${record.name} run=${record.runId} trigger=${record.trigger}`;
	const footer = `[${record.finishedAt}] END status=${record.status} exit_code=${record.exitCode} duration_ms=${record.durationMs}`;
	const sections = [header];
	if (record.conditionOutput) sections.push(record.conditionOutput);
	if (record.output) sections.push(record.output);
	if (record.error) sections.push(`ERROR: ${record.error}`);
	sections.push(footer, "");
	await appendFile(path, `${sections.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });
	await chmod(path, 0o600);
}
