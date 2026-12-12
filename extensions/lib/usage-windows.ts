export interface UsageWindow {
	pct: number;
	resets_at: string;
	limit_window_seconds?: number;
}

export type UsageWindowBucket = "5h" | "7d";

const DAY_SECONDS = 86_400;
const DAY_MS = 86_400_000;

/**
 * Prefer API duration metadata, while preserving compatibility with cached
 * responses from before OpenAI exposed limit_window_seconds.
 */
export function resolveUsageWindowBucket(
	window: UsageWindow,
	legacyBucket: UsageWindowBucket,
): UsageWindowBucket {
	const durationSeconds = window.limit_window_seconds;
	if (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
		return legacyBucket;
	}

	return durationSeconds >= DAY_SECONDS ? "7d" : "5h";
}

export function formatShortReset(iso: string, now = Date.now()): string {
	const resetTime = new Date(iso).getTime();
	if (!Number.isFinite(resetTime)) return "?";

	const remainingMs = resetTime - now;
	if (remainingMs <= 0) return "now";

	const remainingMinutes = Math.round(remainingMs / 60_000);
	const hours = Math.floor(remainingMinutes / 60);
	const minutes = remainingMinutes % 60;
	if (hours > 0) {
		return `${hours}h${minutes > 0 ? `${minutes.toString().padStart(2, "0")}m` : ""}`;
	}

	return `${minutes}m`;
}

export function formatWeeklyReset(iso: string, now = Date.now()): string {
	const resetTime = new Date(iso).getTime();
	if (!Number.isFinite(resetTime)) return "?";

	const remainingMs = resetTime - now;
	if (remainingMs <= 0) return "now";

	const remainingDays = remainingMs / DAY_MS;
	if (remainingDays >= 1) {
		return `${Math.ceil(remainingDays)}d`;
	}

	const roundedDays = Math.max(0.1, Math.round(remainingDays * 10) / 10);
	return `${roundedDays.toFixed(1)}d`;
}

export function formatUsageWindowReset(
	window: UsageWindow,
	legacyBucket: UsageWindowBucket,
	now = Date.now(),
): string {
	const bucket = resolveUsageWindowBucket(window, legacyBucket);
	return bucket === "7d"
		? formatWeeklyReset(window.resets_at, now)
		: formatShortReset(window.resets_at, now);
}
