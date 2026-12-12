/**
 * notes-search: Semantic search over TiddlyWiki notebook
 *
 * Wraps a Python script that uses Model2Vec + SQLite FTS5
 * for hybrid search over TiddlyWiki .tid files.
 */

import { type ExtensionAPI, keyHint } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as path from "node:path";
import { mkdir, stat } from "node:fs/promises";
import { option } from "../lib/settings.ts";
import { startSpinner, renderSpinner, type SpinnerDetails } from "../lib/spinner.js";

const execFileAsync = promisify(execFile);

const SCRIPT = path.join(import.meta.dirname, "notes-search.py");
const DATA_DIR = option("notes-search", "dataDir", "");
const TIDDLERS_DIR = option("notes-search", "tiddlersDir", "");
const ALLOW_DOWNLOADS = option("notes-search", "allowDownloads", false);
const NOTEBOOK_LABEL = option("notes-search", "notebookLabel", "the configured TiddlyWiki notebook");
const VENV_DIR = path.join(DATA_DIR, "venv");
const PYTHON = path.join(VENV_DIR, "bin/python");
const REQS = path.join(import.meta.dirname, "requirements.txt");

function childEnv(): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { TOKENIZERS_PARALLELISM: "false" };
	for (const key of ["HOME", "PATH", "TMPDIR", "LANG", "LC_ALL", "PI_CODING_AGENT_DIR", "PI_TOOLKIT_CONFIG"]) {
		if (process.env[key] !== undefined) env[key] = process.env[key];
	}
	return env;
}

async function ensureVenv(): Promise<void> {
	if (!path.isAbsolute(DATA_DIR) || !path.isAbsolute(TIDDLERS_DIR)) {
		throw new Error("Set options.notes-search.dataDir and tiddlersDir to absolute paths.");
	}
	if (!(await stat(TIDDLERS_DIR)).isDirectory()) throw new Error("Configured tiddlersDir is not a directory.");
	const env = childEnv();
	try {
		await execFileAsync(PYTHON, [
			"-I", "-c",
			"from importlib.metadata import version; import model2vec, numpy; assert tuple(map(int, version('model2vec').split('.')[:2])) >= (0, 8)",
		], { env });
	} catch {
		if (!ALLOW_DOWNLOADS) throw new Error("Missing notes-search dependencies. Prepare the venv or enable options.notes-search.allowDownloads.");
		try {
			await mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
			if (!(await stat(VENV_DIR).catch(() => undefined))?.isDirectory()) {
				await execFileAsync("python3", ["-I", "-m", "venv", VENV_DIR], { env });
			}
			await execFileAsync(path.join(VENV_DIR, "bin/pip"), [
				"install", "-q", "--disable-pip-version-check", "-r", REQS,
			], { env });
		} catch {
			throw new Error("Cannot prepare notes-search dependencies. Check python3, venv and pip.");
		}
	}
}

interface NotesSearchDetails extends SpinnerDetails {
	action?: string;
	query?: string;
	tag?: string;
	tags?: string[];
	tag_match?: "all" | "any";
	results?: Array<{ title: string; tags?: string; similarity: number; hybrid_score?: number; preview?: string }>;
	added?: number;
	updated?: number;
	removed?: number;
	message?: string;
	total?: number;
	chunks?: number;
	indexed?: number;
	indexed_chunks?: number;
	indexable?: number;
	total_tid_files?: number;
	error?: string;
}

async function runScript(args: string[]): Promise<any> {
	await ensureVenv();
	const { stdout } = await execFileAsync(PYTHON, [SCRIPT, ...args], {
		timeout: 120_000,
		env: childEnv(),
	}).catch(() => {
		throw new Error("Notes search failed. Check the index, model and Python environment with the notes-search.py CLI.");
	});
	const result = JSON.parse(stdout.trim());
	if (result.status === "error") throw new Error(result.message ?? "Notes search failed");
	return result;
}

const notesSearchParams = Type.Object({
	action: Type.Optional(
		Type.Union(
			[Type.Literal("search"), Type.Literal("index"), Type.Literal("stats")],
			{ description: "Action to perform. Default: search", default: "search" },
		),
	),
	query: Type.Optional(Type.String({ description: "Search query (required for search)" })),
	tag: Type.Optional(Type.String({ description: "Legacy single-tag filter" })),
	tags: Type.Optional(Type.Array(Type.String(), { description: "Filter results by one or more exact tags" })),
	tag_match: Type.Optional(
		Type.Union([Type.Literal("all"), Type.Literal("any")], {
			description: "Require all tags or any tag. Default: all",
			default: "all",
		}),
	),
	n: Type.Optional(
		Type.Number({ description: "Number of results to return (default: 5)", default: 5 }),
	),
});

export default function (pi: ExtensionAPI) {
	pi.registerTool<typeof notesSearchParams, NotesSearchDetails>({
		name: "notes_search",
		label: "Notes Search",
		description:
			`Hybrid semantic and keyword search over ${NOTEBOOK_LABEL}. ` +
			"Finds tiddlers by meaning and exact language. Use when needed prior context is missing " +
			"from the conversation, loaded skills, or current tool results; not as an automatic startup step. " +
			"Returns titles, tags, similarity scores, and previews.",
		promptSnippet: option("notes-search", "promptSnippet", `Semantic search over ${NOTEBOOK_LABEL}`),
		promptGuidelines: [
			"Use notes_search only when a concrete prior-context fact needed for the task is missing from the conversation, loaded skills, and current tool results. Do not search automatically at session startup.",
			option("notes-search", "routineGuidance", "Skip notebook searches for routine commands already covered by a loaded skill. A new session alone is not a reason to search."),
			"Search with natural language; BM25 also handles exact terms and identifiers.",
			"Use tags and tag_match for hard tag constraints. Read the full tiddler file if a preview looks useful.",
		],
		parameters: notesSearchParams,

		renderCall(args: any, theme: any) {
			const action = args.action ?? "search";
			let text = theme.fg("toolTitle", theme.bold("notes_search "));
			if (action === "search" && args.query) {
				text += theme.fg("muted", `"${args.query}"`);
				const requestedTags = [args.tag, ...(args.tags ?? [])].filter(Boolean);
				if (requestedTags.length) text += theme.fg("dim", ` tags:${requestedTags.join(",")} (${args.tag_match ?? "all"})`);
			} else if (action === "search") {
				text += theme.fg("muted", "query pending…");
			} else {
				text += theme.fg("muted", action);
			}
			return new Text(text, 0, 0);
		},

		renderResult(result: any, { expanded, isPartial }: { expanded: boolean; isPartial: boolean }, theme: any) {
			if (isPartial) {
				return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Searching notes…", theme);
			}

			const d = result.details;
			if (!d) return new Text(theme.fg("dim", "Searching notes…"), 0, 0);
			if (d.error) return new Text(theme.fg("error", `✗ ${d.error}`), 0, 0);

			if (d.action === "index") {
				const parts = [];
				if (d.added) parts.push(`+${d.added} added`);
				if (d.updated) parts.push(`~${d.updated} updated`);
				if (d.removed) parts.push(`-${d.removed} removed`);
				if (d.message) parts.push(d.message);
				let text = theme.fg("success", "indexed ") + theme.fg("muted", parts.join(", "));
				if (d.total) {
					const totalLabel = d.chunks === undefined ? `${d.total} total` : `${d.total} notes, ${d.chunks} chunks`;
					text += theme.fg("dim", ` (${totalLabel})`);
				}
				return new Text(text, 0, 0);
			}

			if (d.action === "stats") {
				let text = theme.fg("accent", `${d.indexed}`) + theme.fg("muted", " notes indexed");
				if (d.indexed_chunks !== undefined) text += theme.fg("dim", ` in ${d.indexed_chunks} chunks`);
				text += theme.fg("dim", ` / ${d.indexable} indexable / ${d.total_tid_files} total .tid files`);
				return new Text(text, 0, 0);
			}

			// Search results
			const results = d.results || [];
			if (results.length === 0) {
				return new Text(theme.fg("dim", "No matches found"), 0, 0);
			}

			const lines: string[] = [];
			for (const r of results) {
				const pct = Math.round(r.similarity * 100);
				const pctStr = `${pct}%`.padStart(3);
				const sim = pct >= 70 ? theme.fg("accent", pctStr)
					: pct >= 50 ? theme.fg("success", pctStr)
					: pct >= 40 ? theme.fg("muted", pctStr)
					: pct >= 30 ? theme.fg("warning", pctStr)
					: theme.fg("error", pctStr);
				const title = theme.fg("accent", theme.bold(r.title));
				const tags = r.tags ? theme.fg("dim", ` [${r.tags}]`) : "";
				lines.push(`${sim} ${title}${tags}`);

				if (expanded && r.preview) {
					const preview = r.preview.slice(0, 200).replace(/\n/g, " ").trim();
					lines.push(`    ${theme.fg("muted", preview)}`);
				}
			}

			let header = theme.fg("success", `✓ ${results.length} results`);
			header += theme.fg("dim", ` for "${d.query}"`);
			if (d.tags?.length) header += theme.fg("dim", ` tags:${d.tags.join(",")} (${d.tag_match ?? "all"})`);
			if (!expanded) header += ` ${theme.fg("dim", `(${keyHint("app.tools.expand", "to expand")})`)}`;

			return new Text(header + "\n" + lines.join("\n"), 0, 0);
		},

		async execute(_toolCallId, params, _signal, onUpdate) {
			const { action = "search", query, tag, tags = [], tag_match = "all", n = 5 } = params as {
				action?: string;
				query?: string;
				tag?: string;
				tags?: string[];
				tag_match?: "all" | "any";
				n?: number;
			};

			if (action === "search") {
				if (!query) {
					return {
						content: [{ type: "text", text: JSON.stringify({ status: "error", message: "query is required for search" }) }],
						isError: true,
						details: { error: "query is required for search" },
					};
				}
				const args = ["search", query, "-n", String(n), "--tag-match", tag_match];
				if (tag) args.push("-t", tag);
				for (const requestedTag of tags) args.push("--tags", requestedTag);

				const stopSpinner = startSpinner(onUpdate, "Searching notes…");
				try {
					const result = await runScript(args);
					return {
						content: [{ type: "text", text: JSON.stringify(result) }],
						details: { action: "search", query, tag, tags, tag_match, ...result },
					};
				} catch (error: any) {
					return {
						content: [{ type: "text", text: `Error: ${error.message}` }],
						isError: true,
						details: { action: "search", query, tag, tags, tag_match, error: error.message },
					};
				} finally {
					stopSpinner();
				}
			}

			if (action === "index") {
				const stopSpinner = startSpinner(onUpdate, "Indexing notes…");
				try {
					const result = await runScript(["index"]);
					return {
						content: [{ type: "text", text: JSON.stringify(result) }],
						details: { action: "index", ...result },
					};
				} catch (error: any) {
					return {
						content: [{ type: "text", text: `Error: ${error.message}` }],
						isError: true,
						details: { action: "index", error: error.message },
					};
				} finally {
					stopSpinner();
				}
			}

			if (action === "stats") {
				const result = await runScript(["stats"]);
				return {
					content: [{ type: "text", text: JSON.stringify(result) }],
					details: { action: "stats", ...result },
				};
			}

			return {
				content: [{ type: "text", text: JSON.stringify({ status: "error", message: `Unknown action: ${action}` }) }],
				isError: true,
				details: {},
			};
		},
	});
}
