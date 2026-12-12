import { watchIntercomOwner } from "./intercom-owner.ts";
import { option } from "./settings.ts";

// oMLX's local dashboard reports live decode rates separately from prefill.
const port = option<number>("status-bar", "omlxPort", 0);
const ACTIVITY_URL = `http://127.0.0.1:${port}/admin/api/activity`;
const SAMPLE_TTL_MS = 3_000;

type Activity = {
	active_models?: {
		models?: { generating?: { tokens_per_second?: number }[] }[];
	};
};

function pollOmlxOutputSpeed(publish: (payload: unknown) => void): () => void {
	const stop = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let wasGenerating = false;

	async function poll() {
		let speed: number | undefined;
		let delay = 5_000;
		try {
			const response = await fetch(ACTIVITY_URL, {
				redirect: "error",
				signal: AbortSignal.any([stop.signal, AbortSignal.timeout(1_000)]),
			});
			if (response.ok) {
				const activity: Activity | null = await response.json();
				const models = activity?.active_models?.models;
				if (Array.isArray(models)) {
					let total = 0;
					for (const model of models) {
						if (!Array.isArray(model?.generating)) continue;
						for (const request of model.generating) {
							const rate = request?.tokens_per_second;
							if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) total += rate;
						}
					}
					if (total > 0 && Number.isFinite(total)) speed = total;
					delay = 1_000;
				}
			} else {
				await response.body?.cancel();
			}
		} catch {
			// The server can be stopped or unavailable. Do not keep a stale rate.
		}
		if (stop.signal.aborted) return;
		timer = setTimeout(() => void poll(), delay).unref();
		// Active heartbeats reach newly joined panes, even at a steady rate.
		// Live samples use publish, not the broker's disk-backed state commits.
		if (speed !== undefined) publish({ speed, sampledAt: Date.now() });
		else if (wasGenerating) publish(null);
		wasGenerating = speed !== undefined;
	}

	void poll();
	return () => {
		stop.abort();
		clearTimeout(timer);
	};
}

export function watchOmlxOutputSpeed(
	events: Parameters<typeof watchIntercomOwner>[0],
	sessionId: string,
	onChange: (speed: string | undefined) => void,
): () => void {
	if (!Number.isInteger(port) || port < 1 || port > 65535) return () => {};
	let expiry: ReturnType<typeof setTimeout> | undefined;
	let previous: string | undefined;

	function show(speed?: string) {
		if (previous === speed) return;
		previous = speed;
		onChange(speed);
	}
	function clear() {
		clearTimeout(expiry);
		show();
	}

	return watchIntercomOwner(events, {
		namespace: "status-bar/omlx-speed/v1",
		sessionId,
		startOwner: pollOmlxOutputSpeed,
		onReset: clear,
		onPayload(payload) {
			if (payload === null) return clear();
			if (!payload || typeof payload !== "object") return;
			const { speed, sampledAt } = payload as Record<string, unknown>;
			if (typeof speed !== "number" || !Number.isFinite(speed) || speed <= 0 ||
				typeof sampledAt !== "number" || !Number.isFinite(sampledAt)) return;
			const age = Date.now() - sampledAt;
			if (age < 0 || age >= SAMPLE_TTL_MS) return;
			clearTimeout(expiry);
			expiry = setTimeout(clear, SAMPLE_TTL_MS - age).unref();
			show(speed.toFixed(1));
		},
	});
}
