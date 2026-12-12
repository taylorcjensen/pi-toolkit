#!/usr/bin/env tsx
import { readFile } from "node:fs/promises";
import { defaultAutomationPaths } from "./paths.ts";
import { planSync, synchronizeLaunchAgents } from "./sync.ts";
import { runAutomation } from "./runner.ts";
import { validateAutomationDefinition } from "./validation.ts";

function usage(): never {
	console.error("Usage: pi-automations <run <name> [--scheduled] | sync [--dry-run] | validate <file>>");
	process.exit(2);
}

async function main(argv: string[]): Promise<number> {
	const [command, ...args] = argv;
	const paths = defaultAutomationPaths();
	if (command === "run") {
		const name = args[0];
		if (!name || args.some((argument, index) => index > 0 && argument !== "--scheduled")) usage();
		const trigger = args.includes("--scheduled") ? "scheduled" : "manual";
		const record = await runAutomation(paths, name, { trigger });
		process.stdout.write(`${JSON.stringify({
			name: record.name,
			runId: record.runId,
			status: record.status,
			exitCode: record.exitCode,
		})}\n`);
		return record.exitCode;
	}
	if (command === "sync") {
		if (args.some((argument) => argument !== "--dry-run")) usage();
		const actions = args.includes("--dry-run") ? await planSync(paths) : await synchronizeLaunchAgents(paths);
		process.stdout.write(`${JSON.stringify(actions, null, 2)}\n`);
		return 0;
	}
	if (command === "validate") {
		if (args.length !== 1) usage();
		const parsed = JSON.parse(await readFile(args[0], "utf8"));
		process.stdout.write(`${JSON.stringify(validateAutomationDefinition(parsed), null, 2)}\n`);
		return 0;
	}
	usage();
}

try {
	process.exitCode = await main(process.argv.slice(2));
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
