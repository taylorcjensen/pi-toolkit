import { open } from "node:fs/promises";
import type { AutomationPaths } from "./paths.ts";
import { historyPath } from "./paths.ts";
import type { AutomationRunRecord } from "./types.ts";

const DEFAULT_HISTORY_LIMIT = 10;
const MAX_HISTORY_LIMIT = 100;
const DEFAULT_MAX_READ_BYTES = 2 * 1024 * 1024;

export type AutomationHistory = {
	records: AutomationRunRecord[];
	truncated: boolean;
};

function parseRecord(line: string, name: string): AutomationRunRecord {
	let value: unknown;
	try {
		value = JSON.parse(line);
	} catch (error) {
		throw new Error(`failed to parse history for '${name}': ${error instanceof Error ? error.message : String(error)}`);
	}
	if (typeof value !== "object" || value === null || (value as { name?: unknown }).name !== name) {
		throw new Error(`history for '${name}' contains an invalid record`);
	}
	return value as AutomationRunRecord;
}

export async function readAutomationHistory(
	paths: AutomationPaths,
	name: string,
	options: { limit?: number; maxReadBytes?: number } = {},
): Promise<AutomationHistory> {
	const limit = options.limit ?? DEFAULT_HISTORY_LIMIT;
	if (!Number.isInteger(limit) || limit < 1 || limit > MAX_HISTORY_LIMIT) {
		throw new Error(`history limit must be an integer from 1 to ${MAX_HISTORY_LIMIT}`);
	}
	const maxReadBytes = options.maxReadBytes ?? DEFAULT_MAX_READ_BYTES;
	if (!Number.isInteger(maxReadBytes) || maxReadBytes < 1) throw new Error("history read bound must be a positive integer");

	let handle;
	try {
		handle = await open(historyPath(paths, name), "r");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { records: [], truncated: false };
		throw error;
	}
	try {
		const { size } = await handle.stat();
		const start = Math.max(0, size - maxReadBytes);
		const length = size - start;
		const buffer = Buffer.alloc(length);
		await handle.read(buffer, 0, length, start);
		let text = buffer.toString("utf8");
		if (start > 0) {
			const firstLineEnd = text.indexOf("\n");
			text = firstLineEnd === -1 ? "" : text.slice(firstLineEnd + 1);
		}
		const lines = text.split("\n").filter((line) => line.trim() !== "");
		const selected = lines.slice(-limit).reverse();
		return {
			records: selected.map((line) => parseRecord(line, name)),
			truncated: start > 0 || lines.length > limit,
		};
	} finally {
		await handle.close();
	}
}
