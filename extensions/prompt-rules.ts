import { option } from "./lib/settings.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const PI_PREAMBLE =
	"You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.";

export default function (pi: ExtensionAPI) {
	pi.on("before_agent_start", (event) => {
		const { customPrompt, sections } = event.systemPromptOptions;
		if (customPrompt) return;

		// Pi reserves sections.preamble. Replace only its default opening in the chained prompt.
		const prompt = event.systemPrompt;
		if (!prompt.startsWith(PI_PREAMBLE + "\n")) return;
		let systemPrompt = option("prompt-rules", "preamble", PI_PREAMBLE) + prompt.slice(PI_PREAMBLE.length);
		if (sections.rules === undefined) {
			systemPrompt = systemPrompt.replace(/^<rules>\n[\s\S]*?\n<\/rules>$/m, (rules) =>
				rules.replace(/^- Be concise in your responses\n/m, ""),
			);
		}
		return { systemPrompt };
	});
}
