/** HTML extraction runs in a cancellable, memory-bounded child, with per-request diagnostics. */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_HTML_BYTES, MAX_SOURCE_BYTES, temporaryFile, cleanupSource, runSourceCommand } from "../lib/content-io.js";

export interface ReadResult {
	title: string; byline: string | null; siteName: string | null; excerpt: string | null;
	content: string; raw: boolean; length: number; wordCount: number; extractorType?: string;
	variables?: Record<string, string>; warnings?: string[];
}
export function renderReadResultAsMarkdown(result: ReadResult): string {
	return `## ${result.title}\n\n${[result.byline, result.siteName].filter(Boolean).join(" · ")}${result.byline || result.siteName ? "\n\n" : ""}${result.content}`;
}
export async function readFromHtml(html: string, url: string, raw = false, signal?: AbortSignal): Promise<ReadResult> {
	signal?.throwIfAborted();
	if (Buffer.byteLength(html) > MAX_HTML_BYTES) throw new Error(`HTML exceeds the ${MAX_HTML_BYTES}-byte DOM input limit. Use read for raw inspection.`);
	if (raw) return { title: html.match(/<title[^>]*>(.*?)<\/title>/is)?.[1]?.trim() || url, byline: null, siteName: null, excerpt: null, content: html, raw: true, length: html.length, wordCount: html.split(/\s+/).length };
	const file = temporaryFile(".html");
	try {
		await writeFile(file, html, "utf8");
		const result = await runSourceCommand(process.execPath, ["--max-old-space-size=256", join(import.meta.dirname, "reader-worker.mjs"), file, url], { signal, timeoutMs: 30_000, maxBytes: MAX_SOURCE_BYTES });
		return JSON.parse(result.stdout);
	} finally { cleanupSource(file); }
}
