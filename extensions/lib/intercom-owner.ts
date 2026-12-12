// The public pi-intercom Extension Channels event-bus contract. There is no
// runtime import so extensions still load when Intercom is absent or disabled.
const REGISTER_EVENT = "intercom:extension-register";

type Owner = { sessionId: string; epoch: string };
type Channel = {
	publish(payload: unknown, options: { audience: "capable"; ownerOnly: true } | { audience: "owner" }): void;
};
type ChannelEvent =
	| { type: "connection"; connected: boolean; supported: boolean }
	| { type: "owner"; owner?: Owner }
	| { type: "message"; fromSessionId: string; owner?: Owner; payload: unknown };

/** Register once per session, then dispose on session shutdown. */
export function watchIntercomOwner(
	events: { emit(event: string, payload: unknown): void },
	options: {
		namespace: string;
		sessionId: string;
		ownerEligible?: boolean;
		startOwner(publish: (payload: unknown) => void): () => void;
		onPayload?(payload: unknown): void;
		onReset?(): void;
		onRequest?(payload: unknown): void;
		onRequester?(request: (payload: unknown) => void): void;
	},
): () => void {
	let channel: Channel | undefined;
	let owner: Owner | undefined;
	let stopOwner: (() => void) | undefined;
	let available = false;
	let stopped = false;

	function setOwner(next?: Owner) {
		if (next?.sessionId === owner?.sessionId && next?.epoch === owner?.epoch) return;
		owner = next;
		stopOwner?.();
		stopOwner = undefined;
		options.onReset?.();

		// Intercom exports the routing ID, which can differ from Pi's session ID.
		const id = process.env.PI_INTERCOM_SESSION_ID?.trim() || options.sessionId;
		if (next && next.sessionId === id) {
			stopOwner = options.startOwner((payload) => {
				if (stopped || !available || owner !== next) return;
				try {
					channel?.publish(payload, { audience: "capable", ownerOnly: true });
				} catch {
					// The broker may disconnect between the sample and the send.
				}
			});
		}
	}

	events.emit(REGISTER_EVENT, {
		namespace: options.namespace,
		ownerEligible: options.ownerEligible ?? true,
		onReady(value: Channel) {
			channel = value;
			options.onRequester?.((payload) => {
				if (!stopped && available && owner) channel?.publish(payload, { audience: "owner" });
			});
		},
		onEvent(event: ChannelEvent) {
			if (stopped) return;
			if (event.type === "connection") {
				available = event.connected && event.supported;
				if (!available) setOwner();
			} else if (available && event.type === "owner") {
				setOwner(event.owner);
			} else if (available && event.type === "message" && owner && event.owner?.epoch === owner.epoch) {
				if (stopOwner) options.onRequest?.(event.payload);
				if (event.fromSessionId === owner.sessionId) options.onPayload?.(event.payload);
			}
		},
	});

	return () => {
		stopped = true;
		available = false;
		setOwner();
		channel = undefined;
	};
}
