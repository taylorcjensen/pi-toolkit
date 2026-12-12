import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { summarizeUrls, type ExaContentsResponse } from "./exa.js";
import { scan, formatWarning } from "./scanner.js";
import { startSpinner, renderSpinner, type SpinnerDetails } from "../lib/spinner.js";

const params = Type.Object({
	urls: Type.Array(Type.String(), { minItems: 1, maxItems: 10, description: "1–10 exact public HTTP(S) page URLs. No credentials, private URLs, or media URLs." }),
	query: Type.Optional(Type.String({ maxLength: 500, description: "Optional focus query applied to each page summary" })),
	schema: Type.Optional(Type.Any({ description: "Optional JSON Schema object for each page's structured summary" })),
});

interface SummaryDetails extends SpinnerDetails {
	succeeded?: number;
	failed?: number;
	costDollars?: number;
	injection?: { risk: string };
	error?: string;
}

function sameUrl(a: string | undefined, b: string): boolean {
	if (a === b) return true;
	try { return !!a && new URL(a).href === new URL(b).href; } catch { return false; }
}

function bounded(value: string, max = 4000): string {
	return value.length > max ? `${value.slice(0, max)}\n[Summary truncated at ${max} characters]` : value;
}

function formatSummaries(urls: string[], response: ExaContentsResponse): { markdown: string; succeeded: number; failed: number } {
	let markdown = "## Exa summaries of requested URLs\n\n";
	let succeeded = 0;
	let failed = 0;
	for (const [index, url] of urls.entries()) {
		const status = response.statuses?.find(item => sameUrl(item.id, url));
		const result = response.results?.find(item => sameUrl(item.id, url) || sameUrl(item.url, url));
		markdown += `${index + 1}. ${url}\n\n`;
		if (status && status.status !== "success") {
			const reason = [status.status ?? "failed", status.error?.tag, status.error?.httpStatusCode].filter(value => value !== undefined).join(" · ");
			markdown += `   Failed: ${bounded(reason, 500)}\n\n`;
			failed++;
			continue;
		}
		if (result?.summary === undefined || result.summary === null || result.summary === "") {
			markdown += "   Failed: Exa returned no summary for this URL.\n\n";
			failed++;
			continue;
		}
		const summary = typeof result.summary === "string" ? result.summary : JSON.stringify(result.summary, null, 2);
		markdown += `${bounded(summary)}\n\n`;
		succeeded++;
	}
	return { markdown, succeeded, failed };
}

export function registerExaSummarize(pi: ExtensionAPI): void {
	pi.registerTool<typeof params, SummaryDetails>({
		name: "web_summarize",
		label: "Web Summarize",
		description: "Summarize 1–10 exact public HTTP(S) URLs with Exa Contents. Optional focus query and JSON Schema apply to each page. No search, text/highlights, or subpage crawl. Results may be cached; use parse when source text is needed. Do not send private URLs or credentials.",
		parameters: params,
		async execute(_id, args, signal, onUpdate, ctx) {
			const stopSpinner = startSpinner(onUpdate, "Summarizing Exa URLs…");
			try {
				const response = await summarizeUrls({ urls: args.urls, query: args.query, schema: args.schema, signal });
				const output = formatSummaries(args.urls, response);
				const verdict = await scan(output.markdown, ctx, signal);
				stopSpinner();
				return {
					content: [{ type: "text", text: output.markdown + formatWarning(verdict) }],
					usage: verdict.usage,
					details: {
						succeeded: output.succeeded,
						failed: output.failed,
						costDollars: response.costDollars?.total,
						injection: verdict.status !== "skipped" && verdict.risk !== "clean" ? verdict : undefined,
					},
				};
			} catch (error) {
				stopSpinner();
				const message = error instanceof Error ? error.message : String(error);
				return { content: [{ type: "text", text: `Error: ${message}` }], details: { error: message }, isError: true };
			}
		},
		renderCall(args, theme) {
			const count = args.urls?.length ?? 0;
			const hint = args.schema ? " · schema" : "";
			return new Text(theme.fg("toolTitle", theme.bold("web_summarize ")) + theme.fg("muted", `${count} URL(s)${args.query ? " · focus" : ""}${hint}`), 0, 0);
		},
		renderResult(result, { isPartial }, theme) {
			if (isPartial) return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Summarizing Exa URLs…", theme);
			const details = result.details;
			if (details?.error) return new Text(theme.fg("error", truncateToWidth(`✗ ${details.error}`, process.stdout.columns || 80)), 0, 0);
			let text = theme.fg("success", `✓ ${details?.succeeded ?? 0} summarized`);
			if (details?.failed) text += theme.fg("warning", ` · ${details.failed} failed`);
			if (details?.costDollars !== undefined) text += theme.fg("dim", ` · $${details.costDollars}`);
			if (details?.injection) text += theme.fg(details.injection.risk === "malicious" ? "error" : "warning", ` · [${details.injection.risk === "malicious" ? "ALERT" : "WARNING"}] ${details.injection.risk}`);
			return new Text(truncateToWidth(text, process.stdout.columns || 80), 0, 0);
		},
	});
}
