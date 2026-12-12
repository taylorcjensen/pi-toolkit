import { readFileSync } from "node:fs";
import { getCurrentSystemMessage, getSystemMessageText, renderSystemMessageUpdate, resolveTranscriptTools } from "@earendil-works/pi-ai";
import { convertToLlm, estimateTokens, type ExtensionAPI, type ExtensionContext, type SessionProjection, type Theme, type ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

const outlineLabels = {
	system: "system",
	definitions: "tools",
	user: "user",
	assistant: "agent",
	output: "output",
	summaries: "summaries",
	other: "other",
};
type OutlinePart = keyof typeof outlineLabels;
type OutlineSizes = Partial<Record<OutlinePart, number>>;
type OutlineDetails = { outlineSizes?: OutlineSizes; contextTokens?: number | null };
const compactNumber = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const wholeNumber = new Intl.NumberFormat("en");
const ordinaryText = { disallowedSpecial: new Set<string>() };

type CountText = (text: string) => number;
const countByLength: CountText = text => estimateTokens({ role: "user", content: text, timestamp: 0 });

async function getTextCounter(model: ExtensionContext["model"]): Promise<CountText> {
	// o200k_base is a local proxy for modern OpenAI models, not provider accounting.
	if (model && ["openai", "openai-codex", "azure-openai-responses"].includes(model.provider)
		&& /^(gpt-(4o|4\.1|4\.5|[5-9]\b)|o[1-4]\b)/.test(model.id)) {
		try {
			const { countTokens } = await import("gpt-tokenizer/encoding/o200k_base");
			return text => countTokens(text, ordinaryText);
		} catch {
			// The outline still works on machines that have not installed the tokenizer.
		}
	}
	return countByLength;
}

function labeledTokens(theme: Theme, label: string, tokens: number, format = compactNumber): string {
	return `${theme.fg("toolOutput", label)} ${theme.fg("accent", format.format(tokens))}`;
}

function outlineSizes(messages: SessionProjection["messages"], model: ExtensionContext["model"], count: CountText): OutlineSizes {
	const sizes: OutlineSizes = {};
	const add = (part: OutlinePart, size: number) => {
		if (size > 0) sizes[part] = (sizes[part] ?? 0) + size;
	};
	const addTools = (tools: unknown[] | undefined) => {
		if (tools?.length) add("definitions", count(JSON.stringify(tools)));
	};
	const responses = model?.api === "openai-codex-responses" || model?.api === "openai-responses" || model?.api === "azure-openai-responses";
	// Pi's Responses transports read these model flags at runtime, even if the SDK types omit them.
	const compat = responses ? model.compat as {
		supportsMidConvoSystemMessages?: boolean;
		supportsAdditionalTools?: boolean;
		supportsToolSearch?: boolean;
	} | undefined : undefined;
	if (compat?.supportsMidConvoSystemMessages) {
		// Responses can send old declarations and prompt updates in place for cache reuse.
		const system = messages.filter(message => message.role === "system");
		const support = compat.supportsAdditionalTools ? "changes" : compat.supportsToolSearch ? "additions" : "none";
		const { requestTools, foldedSystemMessages } = resolveTranscriptTools(system, support);
		addTools(requestTools);
		for (const [index, message] of system.entries()) {
			add("system", count(index === 0 ? getSystemMessageText(message) : renderSystemMessageUpdate(message)));
			if (index >= foldedSystemMessages) addTools(message.toolsAdded);
		}
	} else {
		const system = getCurrentSystemMessage(messages);
		if (system) {
			add("system", count(getSystemMessageText(system)));
			addTools(system.toolsAdded);
		}
	}
	for (const message of messages) {
		if (message.role === "system") continue;
		if (message.role === "assistant" && (message.stopReason === "error" || message.stopReason === "aborted")) continue;
		const part = message.role === "assistant" ? "assistant" : message.role === "user" ? "user"
			: message.role === "toolResult" || message.role === "bashExecution" ? "output"
				: message.role === "compactionSummary" || message.role === "branchSummary" ? "summaries" : "other";
		// Include Pi's message wrappers, but not display-only outputs or image base64.
		const [llm] = convertToLlm([message]);
		if (!llm) continue;
		if (typeof llm.content === "string") {
			add(part, count(llm.content));
			continue;
		}
		for (const block of llm.content) {
			switch (block.type) {
				case "text": add(part, count(block.text)); break;
				case "thinking": add(part, count(block.thinking)); break;
				case "toolCall": add(part, count(block.name) + count(JSON.stringify(block.arguments))); break;
				case "image":
					if (model?.input.includes("image") ?? true) add(part, estimateTokens({ role: "user", content: [block], timestamp: 0 }));
					break;
			}
		}
	}
	return sizes;
}

const outlineRenderer: ToolRenderers = {
	renderShell: "default",
	renderCall(args, theme) {
		const { minTokens: _minTokens, ...visible } = (args ?? {}) as Record<string, unknown>;
		const title = theme.fg("toolTitle", theme.bold("context_outline"));
		const params = Object.keys(visible).length ? theme.fg("muted", ` ${JSON.stringify(visible)}`) : "";
		return new Text(title + params, 0, 0);
	},
	renderResult(result, { expanded }, theme, { isError }) {
		const { outlineSizes: sizes, contextTokens } = (result.details as OutlineDetails | undefined) ?? {};
		if (sizes && !isError) {
			const weight = Object.values(sizes).reduce((sum, size) => sum + size, 0);
			const total = contextTokens ?? weight;
			const headline = labeledTokens(theme, "total", total, wholeNumber) + theme.fg("muted", " tokens");
			if (!weight || !total) return new Text(headline, 0, 0);
			// Allocate Pi's total by the local token shares. Round cumulative shares so the displayed counts sum to it.
			let cumulative = 0;
			let allocated = 0;
			const parts = (Object.keys(outlineLabels) as OutlinePart[]).flatMap(part => {
				cumulative += sizes[part] ?? 0;
				const next = Math.round(total * cumulative / weight);
				const size = next - allocated;
				allocated = next;
				return size ? [labeledTokens(theme, outlineLabels[part], size, wholeNumber)] : [];
			});
			return new Text(`${headline}\n${parts.join(theme.fg("dim", " · "))}`, 0, 0);
		}
		// Errors, lists of removed entries, and older results without size metadata.
		const output = result.content.map(block => block.type === "text" ? block.text : "").join("\n");
		const preview = output.split("\n", 1)[0]?.split(". Context:", 1)[0];
		return new Text(theme.fg("toolOutput", expanded || isError ? output : preview ?? ""), 0, 0);
	},
};

type EditSizes = {
	before: number;
	after: number;
	changes: Record<string, number>;
	preview: boolean;
};

const editLabels: Record<string, string> = {
	"assistant.thinking": "thinking",
	"assistant.text": "agent text",
	"assistant.toolCall": "tool calls",
	toolResult: "output",
	bashExecution: "shell output",
	user: "user",
	custom: "notes",
	system: "system",
	branchSummary: "branch summaries",
	compactionSummary: "compaction summaries",
};

function editHeadline(theme: Theme, before: string, after: string, preview: boolean): string {
	return theme.fg("muted", `Estimated context${preview ? " (preview)" : ""}: `)
		+ theme.fg("accent", before) + theme.fg("dim", " → ") + theme.fg("accent", after)
		+ theme.fg("muted", " tokens");
}

const editRenderer: ToolRenderers = {
	renderShell: "default",
	renderCall: (_args, theme) => new Text(theme.fg("toolTitle", theme.bold("edit_context")), 0, 0),
	renderResult(result, { expanded }, theme, { isError }) {
		const sizes = (result.details as { contextEditSizes?: EditSizes } | undefined)?.contextEditSizes;
		if (sizes && !isError) {
			const { before, after, preview } = sizes;
			const changes = Object.entries(sizes.changes).sort((left, right) => Math.abs(right[1]) - Math.abs(left[1]));
			const describe = (removed: boolean) => changes
				.filter(([, tokens]) => removed ? tokens < 0 : tokens > 0)
				.map(([kind, tokens]) => labeledTokens(theme, editLabels[kind] ?? "other", Math.abs(tokens)))
				.join(theme.fg("dim", " · "));
			const lines = [editHeadline(theme, compactNumber.format(before), compactNumber.format(after), preview)];
			const removed = describe(true);
			const added = describe(false);
			if (removed) lines.push(theme.fg("muted", "Removed: ") + removed);
			if (added) lines.push(theme.fg("muted", "Added: ") + added);
			return new Text(lines.join("\n"), 0, 0);
		}

		const output = result.content.map(block => block.type === "text" ? block.text : "").join("\n");
		if (isError) return new Text(theme.fg("toolOutput", output), 0, 0);
		// Old receipts have estimates but no category data.
		const legacy = /^(Applied from your next request|Dry run, nothing applied)\..*? est\. tokens \(~([\d.]+k?) → ~([\d.]+k?)\)\./.exec(output);
		const label = legacy ? editHeadline(theme, legacy[2], legacy[3], legacy[1].startsWith("Dry run"))
			: theme.fg("toolOutput", expanded ? output : output.split("\n", 1)[0]);
		return new Text(label, 0, 0);
	},
};

export default function longSession(pi: ExtensionAPI) {
	const policy = readFileSync(new URL("./long-session.md", import.meta.url), "utf8").trim();

	// Record only counts for the UI. The model still receives the original outline with entry IDs.
	pi.on("tool_result", async (event, ctx) => {
		if (event.toolName !== "context_outline" || event.isError || event.input.removed === true) return;
		const contextTokens = ctx.getContextUsage()?.tokens ?? null;
		const messages = ctx.sessionManager.buildSessionProjection().messages;
		const count = await getTextCounter(ctx.model);
		return {
			details: {
				...event.details as object,
				outlineSizes: outlineSizes(messages, ctx.model, count),
				contextTokens,
			},
		};
	});

	pi.registerToolRenderer((name, next) => {
		if (name === "context_outline") return outlineRenderer;
		if (name === "edit_context") return editRenderer;
		return next();
	});

	pi.on("before_agent_start", ({ systemPromptOptions }) => {
		const { selectedTools = [], sections } = systemPromptOptions;
		if (selectedTools.includes("context_outline") && selectedTools.includes("edit_context")) {
			sections.long_session_context = policy;
		} else {
			delete sections.long_session_context;
		}
	});
}
