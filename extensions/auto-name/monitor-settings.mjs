// The standalone Node CLI cannot import TypeScript from an installed npm package.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

function readSettings() {
	const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
	const path = process.env.PI_TOOLKIT_CONFIG || join(agentDir, "pi-toolkit.json");
	if (!isAbsolute(path)) return {};
	try {
		return JSON.parse(readFileSync(path, "utf8"))?.options?.["auto-name"] ?? {};
	} catch {
		return {};
	}
}

export const settings = readSettings();
