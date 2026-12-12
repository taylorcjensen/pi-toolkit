import { option } from "../lib/settings.ts";
import type { AutomationRunRecord } from "./types.ts";

export type DiscordResult = { ok: boolean; error?: string };

function truncate(value: string, maximum: number): string {
	if (value.length <= maximum) return value;
	return `${value.slice(0, maximum - 1)}…`;
}

export function formatDiscordMessage(record: AutomationRunRecord): string {
	const summary = record.output.trim() || record.error || "No output returned.";
	return `[${record.status}] **${record.name}**\n${truncate(summary, 1_800)}`;
}

export async function deliverDiscordNotification(
	record: AutomationRunRecord,
	env: NodeJS.ProcessEnv = process.env,
	fetchImplementation: typeof fetch = fetch,
	timeoutMs = 10_000,
): Promise<DiscordResult> {
	const key = option("automations", "discordWebhookEnv", "PI_AUTOMATIONS_DISCORD_WEBHOOK_URL");
	const webhookUrl = env[key]?.trim();
	if (!webhookUrl) return { ok: false, error: "Discord webhook is not configured" };
	try {
		const response = await fetchImplementation(webhookUrl, {
			method: "POST",
			signal: AbortSignal.timeout(timeoutMs),
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				content: formatDiscordMessage(record),
				username: option("automations", "discordUsername", "Pi Automations"),
				allowed_mentions: { parse: [] },
			}),
		});
		if (!response.ok) return { ok: false, error: `Discord returned HTTP ${response.status}` };
		return { ok: true };
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}
