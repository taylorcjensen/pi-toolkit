import { createHash } from "node:crypto";
import type { UsageWindow } from "./usage-windows.ts";

const BASE = "https://chatgpt.com/backend-api/wham/usage";
const MAX_BYTES = 64 * 1024;
const TIMEOUT_MS = 8_000;

export class CompanionRateLimited extends Error {
	constructor(readonly retryAfterMs: number) { super("Usage endpoint rate limited"); }
}

export interface CodexIdentity {
	key: string;
	accountId: string;
	access: string;
}

/** Usage follows the OAuth subject and workspace, not an app ID or a rotating token. */
export function codexIdentity(value: unknown, now = Date.now()): CodexIdentity | null {
	const c = object(value);
	if (c?.type !== "oauth" || c.keyrouterNeedsReconnect === true ||
		typeof c.access !== "string" || typeof c.accountId !== "string" || !c.accountId ||
		typeof c.expires !== "number" || !Number.isFinite(c.expires) || c.expires <= now) return null;
	try {
		const jwt = object(JSON.parse(Buffer.from(c.access.split(".")[1], "base64url").toString("utf8")));
		const account = object(jwt?.["https://api.openai.com/auth"]);
		if (account?.chatgpt_account_id !== c.accountId || typeof jwt?.sub !== "string" || !jwt.sub) return null;
		return {
			key: createHash("sha256").update(JSON.stringify([jwt.sub, c.accountId])).digest("hex"),
			accountId: c.accountId, access: c.access,
		};
	} catch { return null; }
}

function object(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? value as Record<string, unknown> : null;
}
function percent(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function window(raw: unknown, now: number): UsageWindow {
	const value = object(raw);
	const used = value?.used_percent;
	const remaining = value?.remaining_percent;
	const duration = value?.limit_window_seconds;
	const reset = value?.reset_at;
	const after = value?.reset_after_seconds;
	if (!percent(used) || (remaining !== undefined && (!percent(remaining) || Math.abs(used + remaining - 100) > 1)) ||
		typeof duration !== "number" || !Number.isSafeInteger(duration) || duration <= 0 || duration > 365 * 86400 ||
		typeof reset !== "number" || !Number.isSafeInteger(reset) || reset * 1000 <= now ||
		reset * 1000 > now + duration * 1000 + 60_000 ||
		(after !== undefined && (typeof after !== "number" || !Number.isFinite(after) || after < 0 || after > duration))) {
		throw new Error("Invalid usage window");
	}
	return { pct: Math.round(used), resets_at: new Date(reset * 1000).toISOString(), limit_window_seconds: duration };
}

export function freshPlanUsage(
	usage: { primary?: UsageWindow; secondary?: UsageWindow } | null,
	fetchedAt: number,
	maxAgeMs: number,
	now = Date.now(),
): boolean {
	const windows = [usage?.primary, usage?.secondary].filter(Boolean) as UsageWindow[];
	return fetchedAt > 0 && now >= fetchedAt && now - fetchedAt < maxAgeMs && windows.length > 0 &&
		windows.every(item => percent(item.pct) && Number.isSafeInteger(item.limit_window_seconds) &&
			item.limit_window_seconds! > 0 && Number.isFinite(Date.parse(item.resets_at)) &&
			Date.parse(item.resets_at) > now);
}

export function planUsage(payload: unknown, now = Date.now()): { primary?: UsageWindow; secondary?: UsageWindow } {
	const rate = object(object(payload)?.rate_limit);
	if (!rate || typeof rate.allowed !== "boolean" || typeof rate.limit_reached !== "boolean") throw new Error("Invalid plan usage");
	const primary = rate.primary_window == null ? undefined : window(rate.primary_window, now);
	const secondary = rate.secondary_window == null ? undefined : window(rate.secondary_window, now);
	if (!primary && !secondary) throw new Error("No plan windows");
	return { primary, secondary };
}

async function boundedJson(url: string, identity: CodexIdentity, transport: typeof fetch, lifetime?: AbortSignal): Promise<unknown> {
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const response = await transport(url, {
		method: "GET", redirect: "error", signal: lifetime ? AbortSignal.any([lifetime, timeout]) : timeout,
		headers: { Authorization: `Bearer ${identity.access}`, "ChatGPT-Account-Id": identity.accountId, Accept: "application/json" },
	});
	if (response.status === 429) {
		const seconds = Number(response.headers.get("retry-after"));
		throw new CompanionRateLimited(Number.isFinite(seconds) && seconds > 0
			? Math.min(3_600_000, Math.max(150_000, seconds * 1000)) : 300_000);
	}
	if (!response.ok || response.redirected || response.status >= 300) throw new Error("Usage endpoint unavailable");
	const size = Number(response.headers.get("content-length"));
	if (Number.isFinite(size) && size > MAX_BYTES) throw new Error("Usage response too large");
	const reader = response.body?.getReader();
	if (!reader) throw new Error("Empty usage response");
	const chunks: Uint8Array[] = [];
	let count = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			count += value.byteLength;
			if (count > MAX_BYTES) throw new Error("Usage response too large");
			chunks.push(value);
		}
	} finally {
		await reader.cancel().catch(() => {});
	}
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function fetchCodexPlan(
	identity: CodexIdentity,
	guard: () => Promise<boolean>,
	transport: typeof fetch = fetch,
	lifetime?: AbortSignal,
): Promise<{ primary?: UsageWindow; secondary?: UsageWindow }> {
	if (!await guard()) throw new Error("Codex identity changed");
	const plan = await boundedJson(BASE, identity, transport, lifetime);
	if (!await guard()) throw new Error("Codex identity changed");
	return planUsage(plan);
}
