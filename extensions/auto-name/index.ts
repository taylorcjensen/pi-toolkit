import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { option } from "../lib/settings.ts";
import {
	AUTO_NAME_ENTRY,
	AUTO_NAME_INPUT_ENTRY,
	PERSONA_ENV,
	SUBAGENT_CHILD_ENV,
} from "./constants.ts";
import { collectNamingEvidence, extractTemplateArgument, generateWindowName, inputFingerprint, type NamingInput } from "./naming.ts";
import { type AutoNames, isInternalSessionName, normalizeAgentType, normalizeWindowTask, projectLabelFromCwd } from "./names.ts";
import { pendingTitle, redactNamingText, requestTopic, typedRequest } from "./request-topic.ts";
import { RexSessionNameMonitor, rexAction } from "./rex.ts";
import { SessionNameMonitor } from "./session-monitor.ts";
import { isSetupOnlyTopic } from "./topic-rules.mjs";
import {
	clearManualSessionNameIfOwned,
	disablePaneBorders,
	enablePaneBorders,
	isSolePiPane,
	recordManualSessionName,
	recordWindowMetadata,
	renameSession,
	renameGeneratedSession,
	renameWindow,
	restoreAutomaticWindowRename,
	watchPaneFocusOut,
} from "./tmux.ts";

function getPersistedAutoName(ctx: ExtensionContext, agentType?: string): AutoNames | undefined {
	const entries = ctx.sessionManager.getBranch();
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry.type !== "custom" || entry.customType !== AUTO_NAME_ENTRY) continue;
		const data = entry.data as { windowTask?: unknown; name?: unknown } | undefined;
		const task = data?.windowTask ?? data?.name;
		const windowTask = typeof task === "string" ? normalizeWindowTask(task, agentType) : undefined;
		return windowTask && !isSetupOnlyTopic(windowTask) ? { windowTask } : undefined;
	}
}

function getManualName(name: string | undefined): string | undefined {
	return name && !isInternalSessionName(name) ? name : undefined;
}

type NamingReview = {
	ctx: ExtensionContext;
	evidence: ReturnType<typeof collectNamingEvidence>;
};

export default function autoNameExtension(pi: ExtensionAPI) {
	if (process.env[SUBAGENT_CHILD_ENV] === "1") return;

	const shareConversation = option("auto-name", "shareConversation", false);
	const borders = option("auto-name", "paneBorders", false);
	const rexBlock = option("auto-name", "rex", false) && !process.env.TMUX && process.stdin.isTTY && process.env.REX_BLOCK;
	const cwd = process.cwd();
	const projectLabel = projectLabelFromCwd(cwd);
	const agentType = normalizeAgentType(process.env[PERSONA_ENV]);
	const initialTask = normalizeWindowTask(agentType ? `${agentType} ${projectLabel}` : projectLabel, agentType) ?? "shell";
	const sessionMonitor = rexBlock ? new RexSessionNameMonitor(rexBlock, cwd) : new SessionNameMonitor();
	let autoName: AutoNames | undefined;
	let provisional: string | undefined;
	let draft: string | undefined;
	let manual: string | undefined;
	let displayed: string | undefined;
	let submitted: { text: string; injected: boolean } | undefined;
	let persistedTask: string | undefined;
	let lastReviewedEvidence: string | undefined;
	let namingRun: symbol | undefined;
	let queuedReview: NamingReview | undefined;
	let stopWatching: (() => void) | undefined;
	let applyingRexTitle = false;
	let pendingRexTitle: { title: string; task?: string; manual: boolean; cwd: string } | undefined;

	// Publish to the originating block, never the frontmost app or active split.
	// Coalesce updates so a slow provisional rename can't replace the final title.
	const applyRexTitle = () => {
		if (!rexBlock || applyingRexTitle || !pendingRexTitle) return;
		const payload = pendingRexTitle;
		pendingRexTitle = undefined;
		applyingRexTitle = true;
		void rexAction(rexBlock, "pi_title", payload).then(() => sessionMonitor.requestTick(), () => {}).finally(() => {
			applyingRexTitle = false;
			applyRexTitle();
		});
	};

	const render = () => {
		const next = manual ?? draft ?? autoName?.windowTask ?? provisional ?? initialTask;
		if (rexBlock) {
			const clean = (label: string) => Array.from(label.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim()).slice(0, 100).join("");
			const task = manual ?? autoName?.windowTask ?? provisional;
			const title = clean(agentType ? `${agentType}: ${next}` : next);
			const payload = { title, cwd, task: task && clean(task), manual: Boolean(manual) };
			const key = JSON.stringify(payload);
			if (key === displayed) return;
			displayed = key;
			pendingRexTitle = payload;
			applyRexTitle();
		} else if (next !== displayed) {
			displayed = next;
			renameWindow(next, agentType);
		}
	};

	const clearDraft = () => {
		if (!draft) return;
		draft = undefined;
		render();
	};

	const stopDraftPreview = () => {
		stopWatching?.();
		stopWatching = undefined;
		clearDraft();
	};

	const publish = () => {
		if (rexBlock) return render();
		const task = autoName?.windowTask ?? provisional;
		recordWindowMetadata(manual ?? task ?? initialTask, projectLabel, agentType);
		if (task && !manual && option("auto-name", "renameSeedSession", false)) renameGeneratedSession(projectLabel, task);
		render();
		sessionMonitor.requestTick();
	};

	const persistName = (ctx: ExtensionContext) => {
		const task = autoName?.windowTask;
		if (!task || task === persistedTask || !ctx.sessionManager.getBranch().some((entry) => entry.type === "message" && entry.message.role === "user")) return;
		pi.appendEntry(AUTO_NAME_ENTRY, { version: 3, name: task, windowTask: task, agentType });
		persistedTask = task;
	};

	const generateName = async ({ ctx, evidence }: NamingReview) => {
		const run = namingRun = Symbol();
		try {
			const parsed = await generateWindowName(ctx, { cwd: ctx.cwd, agentType, current: autoName, projectLabel, evidence });
			if (namingRun !== run || queuedReview || getManualName(ctx.sessionManager.getSessionName())) return;
			if (parsed && parsed.windowTask !== autoName?.windowTask) {
				autoName = parsed;
				publish();
				persistName(ctx);
			}
		} catch {
			// Keep the current title and wait for the next completed exchange.
		} finally {
			if (namingRun === run) {
				const next = queuedReview;
				namingRun = queuedReview = undefined;
				if (next) void generateName(next);
			}
		}
	};

	const maybeNameFromWork = (ctx: ExtensionContext) => {
		if (!shareConversation || getManualName(ctx.sessionManager.getSessionName())) return;
		const evidence = collectNamingEvidence(ctx.sessionManager.getBranch());
		if (evidence.recentMessages.at(-1)?.role !== "assistant") return;
		const fingerprint = inputFingerprint(JSON.stringify([ctx.cwd, evidence]));
		if (fingerprint === lastReviewedEvidence) return;
		lastReviewedEvidence = fingerprint;
		// Keep one call in flight and review the newest completed work if another turn finishes meanwhile.
		if (namingRun) queuedReview = { ctx, evidence };
		else void generateName({ ctx, evidence });
	};

	const restoreTitle = (ctx: ExtensionContext) => {
		if (manual) {
			if (!rexBlock) {
				recordManualSessionName(manual);
				if (isSolePiPane()) renameSession(manual);
			}
		} else {
			if (!rexBlock) clearManualSessionNameIfOwned();
			autoName = getPersistedAutoName(ctx, agentType);
			persistedTask = autoName?.windowTask;
		}
		publish();
		if (!manual) maybeNameFromWork(ctx);
	};

	if (borders && !rexBlock) enablePaneBorders();

	pi.on("session_start", (_event, ctx) => {
		manual = getManualName(ctx.sessionManager.getSessionName());
		restoreTitle(ctx);
		if (option("auto-name", "draftPreview", false) && !rexBlock && ctx.mode === "tui" && !ctx.sessionManager.getBranch().some((entry) => entry.type === "message" && entry.message.role === "user")) {
			stopWatching = watchPaneFocusOut(() => {
				if (manual) return;
				draft = pendingTitle(ctx.ui.getEditorText());
				render();
			});
		}
		sessionMonitor.start(ctx);
	});

	pi.on("input", (event) => {
		if (!event.streamingBehavior) submitted = { text: event.text, injected: event.source === "extension" };
		if (event.source === "extension") return;
		clearDraft();
	});

	pi.on("before_agent_start", (event) => {
		const raw = submitted;
		submitted = undefined;
		if (event.messageType !== "user") return;
		stopDraftPreview();
		// The session stores expanded prompts. Record the original only when Pi changed it.
		if (shareConversation && raw && (raw.injected || raw.text !== event.prompt)) {
			pi.appendEntry(AUTO_NAME_INPUT_ENTRY, {
				expandedHash: inputFingerprint(event.prompt),
				original: raw.injected ? null : redactNamingText(raw.text),
			} satisfies NamingInput);
		}
		if (manual || autoName || provisional || raw?.injected) return;
		const request = extractTemplateArgument(event.prompt.trim()) ?? (raw && typedRequest(raw.text));
		if (!request) return;
		const task = requestTopic(request);
		if (!task) return;
		provisional = task;
		publish();
	});

	pi.on("message_start", ({ message }) => {
		// A queued user message can also arrive in a run started by an extension.
		if (message.role === "user" && stopWatching) stopDraftPreview();
	});

	pi.on("agent_settled", (event, ctx) => {
		if (getManualName(ctx.sessionManager.getSessionName())) return;
		// Keep the local title as a fallback until a review of the completed work succeeds.
		if (provisional) {
			autoName = { windowTask: provisional };
			provisional = undefined;
		}
		persistName(ctx);
		if (!event.aborted) maybeNameFromWork(ctx);
		sessionMonitor.requestTick();
	});

	pi.on("session_info_changed", ({ name }, ctx) => {
		const next = getManualName(name);
		if (next === manual) return;
		manual = next;
		autoName = undefined;
		draft = provisional = undefined;
		namingRun = queuedReview = lastReviewedEvidence = undefined;
		restoreTitle(ctx);
	});

	pi.on("session_shutdown", () => {
		namingRun = queuedReview = lastReviewedEvidence = undefined;
		stopDraftPreview();
		pendingRexTitle = undefined;
		autoName = undefined;
		manual = provisional = displayed = persistedTask = submitted = undefined;
		sessionMonitor.stop();
		if (process.env.TMUX) {
			clearManualSessionNameIfOwned();
			restoreAutomaticWindowRename();
			if (borders) disablePaneBorders();
		}
	});
}
