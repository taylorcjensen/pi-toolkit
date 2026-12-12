import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container, Text, TruncatedText, replaceControlCharacters, stripTerminalSequences } from "@earendil-works/pi-tui";

const toolName = "mcp__wolfram__WolframAlpha";
const heading = /^#{1,6}\s+(.+?)\s*$/;
const answerHeadings = [
	/^results?$/i,
	/^(?:exact result|decimal approximation|definite integral|indefinite integral|derivative|solutions?)$/i,
];

function cleanLine(line: string): string {
	return replaceControlCharacters(stripTerminalSequences(line));
}

function resultBody(text: string): string {
	return text.replace(/\r\n?/g, "\n").split("\n").map(cleanLine).join("\n").trim()
		.replace(/^<result(?:\s+[^\n]*)?>\n*/, "")
		.replace(/\n*<\/result>$/, "").trim();
}

function preview(body: string): string {
	const sections = new Map<string, string[]>();
	let lines: string[] | undefined;
	for (const raw of body.split("\n")) {
		const line = raw.trim();
		const title = line.match(heading)?.[1];
		if (title) {
			lines = [];
			sections.set(title, lines);
		} else if (line && !line.startsWith("![") && !line.startsWith("<")) {
			lines?.push(line);
		}
	}
	for (const pattern of answerHeadings) {
		for (const [title, values] of sections) {
			if (pattern.test(title) && values.length) return values[0].replace(/\\([_|*])/g, "$1");
		}
	}
	if (!sections.size && body && !body.includes("\n") && !body.startsWith("![")) return body;
	if (/^#{1,6}\s+(?:plots?|graphics)\b/im.test(body) && /!\[[^\]]*\]\(https?:\/\//.test(body)) return "Plot links available";
	return body ? "Details available" : "No result";
}

interface RenderState {
	summary?: string;
	error?: boolean;
}

function updatePreview(context: { state: RenderState; invalidate(): void }, summary: string, error: boolean): void {
	if (context.state.summary === summary && context.state.error === error) return;
	context.state.summary = summary;
	context.state.error = error;
	// Pi renders the call before the result. Redraw once to put the answer on the call line.
	queueMicrotask(() => context.invalidate());
}

export default function (pi: ExtensionAPI) {
	pi.registerToolRenderer((name, next) => {
		if (name !== toolName) return next();
		return {
			renderCall(args, theme, context) {
				const raw = (args as { query?: unknown } | undefined)?.query;
				const query = typeof raw === "string" ? cleanLine(raw).trim() : "";
				const { summary, error } = context.state;
				const title = theme.fg("toolTitle", theme.bold("wolfram_alpha"));
				const input = query ? ` ${theme.fg("muted", `“${query}”`)}` : "";
				const answer = summary ? ` ${theme.fg(error ? "error" : "toolOutput", `→ ${summary}`)}` : "";
				return new TruncatedText(title + input + answer);
			},
			renderResult(result, { expanded, isPartial }, theme, context) {
				if (isPartial) return new Container();
				const body = resultBody(result.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n"));
				const summary = context.isError ? body.split("\n")[0] || "Request failed" : preview(body);
				updatePreview(context, summary, context.isError);
				if (!expanded) return new Container();
				const color = context.isError ? "error" : "toolOutput";
				const lines = body.split("\n").map(line => {
					const title = line.match(heading)?.[1];
					return title ? theme.fg("accent", theme.bold(title)) : theme.fg(color, line);
				});
				const path = result.details?.fullOutputPath;
				if (typeof path === "string" && path) lines.push(theme.fg("muted", `Full output: ${cleanLine(path)}`));
				return new Text(lines.join("\n"), 0, 0);
			},
		};
	});
}
