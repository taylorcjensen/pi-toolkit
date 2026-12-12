/**
 * namecheck — domain availability checker for project names
 *
 * Tool:
 *   namecheck — checks each name against RDAP for <name>.com availability.
 *               Accepts "name" or "name: description" entries.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { startSpinner, renderSpinner, type SpinnerDetails } from "../lib/spinner.js";

interface NameEntry {
	name: string;
	desc: string;
}

interface CheckResult extends NameEntry {
	available: boolean;
	error?: string;
}

interface NamecheckDetails extends SpinnerDetails {
	results?: CheckResult[];
	available?: number;
	taken?: number;
	errors?: number;
}

const COM_RDAP_BASE_URL = "https://rdap.verisign.com/com/v1/domain/";

const namecheckParams = Type.Object({
	names: Type.Array(
		Type.String({ description: "A project name, optionally with description: \"name\" or \"name: a cool thing\"" }),
		{ description: "List of names to check" },
	),
});

function parseEntry(raw: string): NameEntry {
	const colon = raw.indexOf(":");
	if (colon !== -1) {
		return {
			name: raw.slice(0, colon).trim(),
			desc: raw.slice(colon + 1).trim(),
		};
	}
	return { name: raw.trim(), desc: "" };
}

async function checkDomain(entry: NameEntry, signal: AbortSignal): Promise<CheckResult> {
	try {
		const domain = `${entry.name}.com`;
		const res = await fetch(`${COM_RDAP_BASE_URL}${encodeURIComponent(domain)}`, { signal });
		if (res.status === 404) return { ...entry, available: true };
		if (res.status === 200) return { ...entry, available: false };
		return { ...entry, available: false, error: `RDAP returned HTTP ${res.status}` };
	} catch (e: any) {
		if (e.name === "AbortError") throw e;
		return { ...entry, available: false, error: e.message };
	}
}

export default function (pi: ExtensionAPI) {
	pi.registerTool<typeof namecheckParams, NamecheckDetails>({
		name: "name_check",
		label: "Name Check",
		exposure: "deferred",
		description:
			"Check if project names are available as .com domains via RDAP. " +
			"Pass a list of names — each can be \"name\" or \"name: description\". " +
			"Returns availability (✓/✗) for each with .com checked.",
		parameters: namecheckParams,

		async execute(_id, params, signal, onUpdate) {
			const entries = params.names.map(parseEntry).filter(e => e.name.length > 0);
			const label = `Checking ${entries.length} domain${entries.length === 1 ? "" : "s"}…`;
			const stopSpinner = startSpinner(onUpdate, label);

			const results = await Promise.all(entries.map(e => checkDomain(e, signal)));
			stopSpinner();

			const available = results.filter(r => r.available).length;
			const taken = results.filter(r => !r.available && !r.error).length;
			const errors = results.filter(r => r.error).length;

			const lines = results.map(r => {
				const glyph = r.error ? "?" : r.available ? "✓" : "✗";
				const description = r.error ? r.error : r.desc;
				return description ? `${glyph} ${r.name}.com — ${description}` : `${glyph} ${r.name}.com`;
			});

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: { results, available, taken, errors },
			};
		},

		renderCall(args, theme) {
			let text = theme.fg("toolTitle", theme.bold("namecheck "));
			const names = (args.names as string[]).map(n => n.split(":")[0].trim());
			text += theme.fg("muted", names.join(", "));
			return new Text(text, 0, 0);
		},

		renderResult(result, { isPartial }, theme) {
			if (isPartial) return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Checking…", theme);

			const d = result.details;
			if (!d?.results) return new Text(theme.fg("error", "✗ no results"), 0, 0);

			const results = d.results as CheckResult[];
			const lines = results.map(r => {
				const glyph = r.error
					? theme.fg("warning", "?")
					: r.available
						? theme.fg("success", "✓")
						: theme.fg("error", "✗");
				let line = `${glyph}  ${theme.fg("accent", r.name)}`;
				if (r.error) line += `  ${theme.fg("warning", r.error)}`;
				else if (r.desc) line += `  ${theme.fg("dim", r.desc)}`;
				return line;
			});

			return new Text(lines.join("\n"), 0, 0);
		},
	});
}
