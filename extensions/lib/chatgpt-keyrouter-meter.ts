import { readFileSync, statSync } from "node:fs";
import { codexIdentity, freshPlanUsage } from "./chatgpt-companion-meter.ts";
import { CHATGPT_USAGE_POLL_MS, type PlanSample, type createChatgptUsage } from "./chatgpt-usage.ts";
import { resolveUsageWindowBucket, type UsageWindow } from "./usage-windows.ts";

type SavedAccount = { name: string; credential?: Record<string, unknown> };
export type KeyrouterPlanRow = { label: string; active: boolean; weekly?: UsageWindow };
const LABEL = /^[a-zA-Z0-9._@+-]{1,40}$/;

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function createKeyrouterUsageMeter(options: {
	configPath: string;
	usage: ReturnType<typeof createChatgptUsage>;
	enabled: () => boolean;
}) {
	let configStamp: string | undefined;
	let accounts: SavedAccount[] = [];

	function readPool() {
		try {
			const st = statSync(options.configPath);
			if (!st.isFile() || (st.mode & 0o077) !== 0) throw new Error("Private Keyrouter config required");
			const stamp = `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
			if (stamp === configStamp) return;
			const providers = record(JSON.parse(readFileSync(options.configPath, "utf8")))?.providers;
			const pools = Array.isArray(providers) ? providers.filter(p => record(p)?.name?.toString().toLowerCase() === "openai-codex") : [];
			const raw = pools.length === 1 ? record(pools[0])?.accounts : undefined;
			const entries: SavedAccount[] = Array.isArray(raw) ? raw.flatMap((value: unknown) => {
				const entry = record(value);
				return typeof entry?.name === "string" && LABEL.test(entry.name)
					? [{ name: entry.name, credential: record(entry.credential) }] : [];
			}) : [];
			accounts = entries.filter(entry => entries.filter(e => e.name.toLowerCase() === entry.name.toLowerCase()).length === 1);
			configStamp = stamp;
		} catch {
			configStamp = undefined;
			accounts = [];
		}
	}

	function source(accountId: unknown) {
		return { resolve: () => {
			if (!options.enabled() || typeof accountId !== "string" || !accountId) return null;
			readPool();
			const found = accounts.filter(e => e.credential?.accountId === accountId);
			return found.length === 1 ? codexIdentity(found[0]!.credential) : null;
		} };
	}

	function freshWeek(sample: PlanSample | null, now: number) {
		if (!sample) return undefined;
		const { primary, secondary } = sample.usage;
		const weekly = secondary && resolveUsageWindowBucket(secondary, "7d") === "7d" ? secondary :
			primary && resolveUsageWindowBucket(primary, "5h") === "7d" ? primary : undefined;
		return weekly && freshPlanUsage({ primary: weekly }, sample.fetchedAt, CHATGPT_USAGE_POLL_MS * 2, now)
			? weekly : undefined;
	}

	return {
		async lookup(accountId: string) {
			const account = source(accountId);
			const identity = account.resolve();
			if (!identity) return undefined;
			const { sample } = await options.usage.lookup(identity, account, value => Boolean(freshWeek(value, Date.now())));
			const current = account.resolve();
			const week = freshWeek(sample, Date.now());
			return week && sample && current?.key === identity.key && current.access === identity.access ? {
				observedAt: sample.fetchedAt,
				weekly: { usedPct: week.pct, resetAt: week.resets_at },
			} : undefined;
		},
		read(labels: unknown, activeAccount?: string): KeyrouterPlanRow[] {
			readPool();
			const aliases = record(labels);
			const now = Date.now();
			return accounts.map((entry) => {
				const alias = aliases && Object.hasOwn(aliases, entry.name) ? aliases[entry.name] : undefined;
				const label = typeof alias === "string" && LABEL.test(alias) ? alias : entry.name;
				const id = entry.credential?.accountId;
				const active = typeof id === "string" && activeAccount === id && accounts.filter(e => e.credential?.accountId === id).length === 1;
				const account = source(id);
				const identity = account.resolve();
				if (!identity) return { label, active };
				const { sample } = options.usage.read(identity, account);
				return { label, active, weekly: freshWeek(sample, now) };
			});
		},
	};
}
