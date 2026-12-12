import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { CompanionRateLimited, fetchCodexPlan, type CodexIdentity } from "./chatgpt-companion-meter.ts";
import { watchIntercomOwner } from "./intercom-owner.ts";

export const CHATGPT_USAGE_POLL_MS = 150_000;
const CLAIM_MS = 25_000;
const HISTORY_MS = 24 * 60 * 60_000;
export type ChatgptPlan = Awaited<ReturnType<typeof fetchCodexPlan>>;
export type PlanSample = { usage: ChatgptPlan; fetchedAt: number };
export type UsageReading = { sample: PlanSample | null; history: PlanSample[] };
export type UsageSource = { resolve: () => CodexIdentity | null; validate?: (pair: CodexIdentity) => Promise<boolean> };

type Row = { attempted: number; retry: number; claim: string | null; reading: string | null };
type Slot = {
	source: UsageSource;
	stop: () => void;
	wake?: () => void;
	request?: (payload: unknown) => void;
	requested: number;
	seen?: string | null;
	cache?: { at: number; row?: Row };
	decoded?: { json: string | null; value: UsageReading };
};
const EMPTY: UsageReading = { sample: null, history: [] };

/** Intercom elects the requester. SQLite atomically reserves each attempt across isolated pools. */
export function createChatgptUsage(options: {
	file: string;
	events: Parameters<typeof watchIntercomOwner>[0];
	onChange(): void;
}) {
	let sessionId: string | undefined;
	let db: DatabaseSync | undefined;
	let retryOpenAt = 0;
	let closed = false;
	const slots = new Map<string, Slot>();

	function database(): DatabaseSync | undefined {
		if (closed || Date.now() < retryOpenAt) return;
		if (db) return db;
		try {
			mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 });
			closeSync(openSync(options.file, "a", 0o600));
			db = new DatabaseSync(options.file);
			db.exec(`PRAGMA busy_timeout = 30;
				CREATE TABLE IF NOT EXISTS usage (
					key TEXT PRIMARY KEY, attempted INTEGER NOT NULL, retry INTEGER NOT NULL DEFAULT 0,
					claim TEXT, reading TEXT
				);`);
			return db;
		} catch {
			db?.close();
			db = undefined;
			retryOpenAt = Date.now() + 5_000;
		}
	}

	function get(key: string): Row | undefined {
		try { return database()?.prepare("SELECT attempted, retry, claim, reading FROM usage WHERE key = ?").get(key) as Row | undefined; }
		catch { return undefined; }
	}
	function reading(row?: Row): UsageReading {
		try { return row?.reading ? JSON.parse(row.reading) : EMPTY; } catch { return EMPTY; }
	}
	function due(row?: Row): number {
		return row ? Math.max(row.retry, row.attempted + (row.claim ? CLAIM_MS : CHATGPT_USAGE_POLL_MS)) : 0;
	}

	function subscribe(key: string, source: UsageSource): Slot | undefined {
		if (!sessionId || closed) return;
		const existing = slots.get(key);
		if (existing) {
			existing.source = source;
			return existing;
		}
		const slot: Slot = { source, requested: 0, stop: () => {} };
		slots.set(key, slot);
		slot.stop = watchIntercomOwner(options.events, {
			// A digest of the paired grants, never a token, account name, or raw ID.
			namespace: `chatgpt-usage/v1/${key.slice(0, 40)}`,
			sessionId,
			onRequester(request) { slot.request = request; },
			onRequest(payload) { if (payload === "refresh") slot.wake?.(); },
			onPayload(payload) { if (payload === "updated") changed(); },
			startOwner(publish) {
				const lifetime = new AbortController();
				let timer: ReturnType<typeof setTimeout> | undefined;
				let running = false;
				let reservation: string | undefined;

				function release() {
					if (!reservation) return;
					try { db?.prepare("UPDATE usage SET attempted = 0, claim = NULL WHERE key = ? AND claim = ?").run(key, reservation); }
					catch { /* A crashed or disconnected owner has a bounded reservation. */ }
				}

				function schedule(ms: number) {
					if (lifetime.signal.aborted) return;
					clearTimeout(timer);
					timer = setTimeout(() => void refresh(), Math.max(100, ms)).unref();
				}

				async function refresh() {
					if (running || lifetime.signal.aborted) return;
					const { resolve, validate } = slot.source;
					const pair = resolve();
					if (pair?.key !== key) return; // Opt-out, missing/expired auth, or grant change.
					const row = get(key);
					if (slot.seen !== row?.reading) {
						slot.seen = row?.reading;
						changed();
						publish("updated");
					}
					const now = Date.now();
					const wait = due(row) - now;
					if (wait > 0) {
						schedule(row?.claim ? Math.min(wait, 500) : wait);
						return;
					}
					const ticket = randomUUID();
					try {
						const claim = database()?.prepare(`INSERT INTO usage (key, attempted, claim) VALUES (?, ?, ?)
							ON CONFLICT(key) DO UPDATE SET attempted = excluded.attempted, claim = excluded.claim
							WHERE usage.retry <= excluded.attempted AND
								((usage.claim IS NULL AND usage.attempted <= ?) OR (usage.claim IS NOT NULL AND usage.attempted <= ?))`)
							.run(key, now, ticket, now - CHATGPT_USAGE_POLL_MS, now - CLAIM_MS);
						if (!claim?.changes) { schedule(500); return; }
					} catch { schedule(500); return; }
					reservation = ticket;
					running = true;
					let sample: PlanSample | null = null;
					let retryAt = 0;
					function stillMatches() {
						if (lifetime.signal.aborted || Date.now() >= now + CLAIM_MS) return false;
						const current = resolve();
						return current?.key === key && current.access === pair!.access;
					}
					try {
						const usage = await fetchCodexPlan(pair, async () =>
							stillMatches() && (!validate || await validate(pair)) && stillMatches(), fetch, lifetime.signal);
						sample = { usage, fetchedAt: Date.now() };
					} catch (error) {
						if (error instanceof CompanionRateLimited) retryAt = Date.now() + error.retryAfterMs;
					} finally {
						try {
							if (!stillMatches()) release();
							else {
								const history = reading(get(key)).history.filter(item => item.fetchedAt >= now - HISTORY_MS);
								if (sample) history.push(sample);
								const json = JSON.stringify({ sample, history });
								const change = db?.prepare("UPDATE usage SET retry = ?, claim = NULL, reading = ? WHERE key = ? AND claim = ?")
									.run(retryAt, json, key, ticket);
								if (change?.changes) {
									slot.seen = json;
									changed();
									publish("updated");
								}
							}
						} catch { /* A failed cache write must not bypass the reservation. */ }
						reservation = undefined;
						running = false;
						schedule(Math.max(500, due(get(key)) - Date.now()));
					}
				}
				slot.wake = () => schedule(0);
				slot.wake();
				return () => {
					lifetime.abort();
					clearTimeout(timer);
					slot.wake = undefined;
					release();
				};
			},
		});
		return slot;

		function changed() {
			slot.cache = undefined;
			options.onChange();
		}
	}

	function read(pair: CodexIdentity, source: UsageSource): UsageReading {
		const slot = subscribe(pair.key, source);
		if (!slot) return reading(get(pair.key));
		const now = Date.now();
		if (!slot.cache || now - slot.cache.at >= 500) slot.cache = { at: now, row: get(pair.key) };
		const row = slot.cache.row;
		if (now >= due(row) && now >= slot.requested + 750) {
			slot.requested = now;
			if (slot.wake) slot.wake();
			else try { slot.request?.("refresh"); } catch { /* Broker reconnect in progress. */ }
		}
		const json = row?.reading ?? null;
		if (slot.decoded?.json !== json) slot.decoded = { json, value: reading(row) };
		return slot.decoded.value;
	}

	return {
		start(id: string) { sessionId = id; },
		read,
		async lookup(pair: CodexIdentity, source: UsageSource, fresh: (sample: PlanSample | null) => boolean): Promise<UsageReading> {
			let value = read(pair, source);
			// Waiting is bounded; only a caller waiting for a missing observation polls the cache.
			const deadline = Date.now() + 2_000;
			while (!fresh(value.sample) && sessionId && !closed && Date.now() < deadline) {
				const row = get(pair.key);
				if (row && !row.claim && due(row) > Date.now()) return reading(row);
				await delay(100, undefined, { ref: false });
				value = read(pair, source);
			}
			return value;
		},
		close() {
			closed = true;
			for (const slot of slots.values()) slot.stop();
			slots.clear();
			db?.close();
			db = undefined;
		},
	};
}
