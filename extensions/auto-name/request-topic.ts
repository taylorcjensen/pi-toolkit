import { option } from "../lib/settings.ts";
import { MAX_WINDOW_TASK_LENGTH } from "./constants.ts";
import { normalizeWindowTask } from "./names.ts";
import { isSetupOnlyTopic } from "./topic-rules.mjs";

const greeting = new RegExp(option("auto-name", "greetingPattern", "^(?:(?:hey|hi|please)[,!.\\s]+)+"), "i");

export function typedRequest(text: string): string {
	const input = text.trim();
	// Name the supplied action, not the name or expansion of a slash command.
	return input.startsWith("/") ? input.replace(/^\/\S+(?:\s+|$)/, "").trim() : input;
}

export function redactNamingText(text: string): string {
	let safe = text;
	for (const [key, value] of Object.entries(process.env)) {
		if (value && value.length >= 6 && /(?:API|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|WEBHOOK)/i.test(key)) {
			safe = safe.replaceAll(value, "[redacted]");
		}
	}
	return safe
		.replace(/-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/gi, "[redacted]")
		.replace(/\bhttps?:\/\/[^\s<>"']+/gi, (url) => url
			.replace(/^(https?:\/\/)[^/?#@]+@/i, "$1[redacted]@")
			.replace(/([?&#](?:password|api[-_]?key|access[-_]?token|token|secret|sig|signature|x-amz-signature)=)[^&#]*/gi, "$1[redacted]"))
		.replace(/(?<![?&#])\b(password|api[-_ ]?key|access[-_ ]?token|secret)\s*[:=]\s*(?:"[^"\n]+"|'[^'\n]+'|[^\s,;]+)/gi, "$1 [redacted]")
		.replace(/\b(?:bearer\s+\S+|(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{16,})/gi, "[redacted]");
}

/** A local title, used before the naming model answers and for drafts shown in tmux. */
export function requestTopic(text: string, limit = MAX_WINDOW_TASK_LENGTH): string | undefined {
	const firstLine = redactNamingText(text.replace(/\bhttps?:\/\/\S+/gi, "link")).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, " ")
		.trim()
		.replace(greeting, "")
		.replace(/^(?:(?:can|could|would|will) you|(?:i(?:'d| would) like|i want|i need) (?:you )?to)\s+/i, "")
		.replace(/^please\s+/i, "")
		.replace(/^[#>*\-\s]+/, "")
		.split(/\r?\n/, 1)[0];
	const task = normalizeWindowTask(firstLine);
	if (!task || isSetupOnlyTopic(task)) return undefined;
	return task.length > limit ? (task.slice(0, limit + 1).replace(/\s\S*$/, "").trim() || task.slice(0, limit)) : task;
}

export function pendingTitle(text: string): string | undefined {
	if (!text.trim()) return undefined;
	const prefix = "pending: ";
	return prefix + (requestTopic(typedRequest(text), MAX_WINDOW_TASK_LENGTH - prefix.length) ?? "draft request");
}
