import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { option } from "./lib/settings.ts";
import { pathToFileURL } from "node:url";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Foreground children skip ambient extensions. Auth and its quota feed must
// still run on the child's own registry so it can pick its own pool entry.
export default async function (pi: ExtensionAPI) {
	const agentDir = getAgentDir();
	const require = createRequire(join(agentDir, "npm", "package.json"));
	function localEntry(pkg: string, subpath = "") {
		const root = realpathSync(join(agentDir, "npm", "node_modules", pkg));
		const file = realpathSync(require.resolve(pkg + subpath));
		if (!file.startsWith(join(root, "/"))) throw new Error("Expected an agent-local " + pkg);
		return file;
	}
	let router: string, entry: string;
	try {
		router = localEntry("@jeryjs/pi-keyrouter");
		entry = localEntry("pi-subagents", "/required-child-extensions");
	} catch (error) {
		if (["ENOENT", "MODULE_NOT_FOUND"].includes((error as NodeJS.ErrnoException).code ?? "")) return;
		throw error;
	}
	const quota = option("keyrouter-subagents", "quotaExtension", "");
	const { registerRequiredChildExtensions } = await import(pathToFileURL(entry).href);
	let registration: { dispose(): void } | undefined;
	pi.on("session_start", (_event, ctx) => {
		registration?.dispose();
		registration = registerRequiredChildExtensions({
			sessionId: ctx.sessionManager.getSessionId(),
			extensions: [
				{ id: "keyrouter", path: router },
				...(quota ? [{ id: "keyrouter-quota", path: resolve(agentDir, quota) }] : []),
			],
		});
	});
	pi.on("session_shutdown", () => {
		registration?.dispose();
		registration = undefined;
	});
}
