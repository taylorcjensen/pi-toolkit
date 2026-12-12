import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, truncateHead } from "@earendil-works/pi-coding-agent";
import { saveFullText } from "./content-io.js";

export function validateWindow(offset = 1, limit?: number): void {
	if (!Number.isSafeInteger(offset) || offset < 1) throw new Error("offset must be a positive integer");
	if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) throw new Error("limit must be a non-negative integer (0 returns no source lines)");
}
export function utf8Prefix(text: string, maxBytes: number): string {
	return new TextDecoder().decode(Buffer.from(text).subarray(0, maxBytes), { stream: true });
}
type WindowOptions = { offset?: number; limit?: number; footer?: string };
export function boundedTextResult(text: string, cwd: string, options: WindowOptions = {}) {
	return boundedTextWindow(text, cwd, options).result;
}
export function boundedTextWindow(text: string, cwd: string, options: WindowOptions = {}) {
	validateWindow(options.offset, options.limit);
	const lines = text.split("\n"), start = (options.offset ?? 1) - 1;
	if (start >= lines.length && start !== 0) throw new Error(`offset is beyond the source (${lines.length} lines)`);
	const selected = lines.slice(start, options.limit === undefined ? undefined : start + options.limit).join("\n");
	// Reserve space for continuation, provenance and warnings outside the source window.
	const truncation = truncateHead(selected, { maxLines: DEFAULT_MAX_LINES - 32, maxBytes: DEFAULT_MAX_BYTES - 4096 });
	// Keep the scanner input separate from local continuation paths and footers.
	const sourceText = truncation.firstLineExceedsLimit ? utf8Prefix(selected, DEFAULT_MAX_BYTES - 4096) : truncation.content;
	let output = sourceText;
	let saved: ReturnType<typeof saveFullText> | undefined;
	let nextOffset: number | undefined;
	if (truncation.truncated) {
		saved = saveFullText(text, cwd);
		if (truncation.firstLineExceedsLimit) {
			output += `\n\n[First line exceeds the byte limit; showing a UTF-8-safe prefix. Full source: ${saved.savedFile}. Use Bash to select byte/character ranges from that file; line offsets cannot continue within this line.]`;
		} else {
			nextOffset = start + truncation.outputLines + 1;
			output += `\n\n[Showing lines ${start + 1}–${nextOffset - 1} of ${lines.length}. Continue with read path=${saved.savedFile} offset=${nextOffset}.]`;
		}
	} else if (options.limit !== undefined && start + options.limit < lines.length) {
		nextOffset = start + options.limit + 1;
		output += `\n\n[Source has ${lines.length} lines; next offset=${nextOffset}.]`;
	}
	if (options.footer) output += `\n\n${utf8Prefix(options.footer, 2500).split("\n").slice(0, 20).join("\n")}`;
	const result = {
		content: [{ type: "text" as const, text: output }],
		structuredContent: output,
		details: { truncation, truncated: truncation.truncated, ...saved, nextOffset, totalLines: lines.length },
	};
	return { sourceText, result };
}
