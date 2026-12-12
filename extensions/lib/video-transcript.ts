/**
 * Existing text caption extraction for parse's local and remote media paths.
 *
 * Sources, in order:
 *   1. Sidecar subtitle files (.srt, .vtt, .ass, .ssa) next to the video
 *   2. Embedded text-based subtitle tracks (ffprobe + ffmpeg extraction)
 *
 * Image-based subtitle codecs (PGS, VobSub) cannot be extracted as text.
 * Missing captions are distinct from inspection/decoding failures so parse can
 * delegate local speech to transcribe_file only when captions are absent.
 */

import { readBoundedFile, regularFile, runSourceCommand, withDeadline, MAX_SOURCE_BYTES, MAX_DOCUMENT_BYTES } from "./content-io.js";
import { basename, dirname, extname, join } from "node:path";
export { VIDEO_EXTENSIONS, isVideoExtension, isVideoContentType } from "./source-content.js";

// ── Public constants ────────────────────────────────────────────────────

const SIDECAR_SUB_EXTENSIONS = [".srt", ".vtt", ".ass", ".ssa"];

// ── Public API ──────────────────────────────────────────────────────────

export interface TranscriptResult {
	text: string;
	source: string;
}

export class MissingCaptionsError extends Error {
	constructor() {
		super("No sidecar or embedded text subtitles were found.");
		this.name = "MissingCaptionsError";
	}
}

/**
 * Extract existing sidecar or embedded text subtitles from a video.
 *
 * Fully async so callers can keep their progress UI responsive. For remote
 * files, pass skipSidecar=true because the downloaded temporary file cannot
 * have a meaningful neighboring sidecar.
 */
export async function getVideoTranscript(videoPath: string, opts?: { skipSidecar?: boolean; signal?: AbortSignal }): Promise<TranscriptResult> {
	opts?.signal?.throwIfAborted();
	await regularFile(videoPath, MAX_DOCUMENT_BYTES);
	// An empty sidecar must not hide another readable caption file.
	if (!opts?.skipSidecar) {
		for (const sidecar of sidecarCandidates(videoPath)) {
			let content: Buffer;
			try { content = await readBoundedFile(sidecar.path, MAX_SOURCE_BYTES, opts?.signal); }
			catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
				throw error;
			}
			const parsed = parseSubtitles(content.toString("utf8"), sidecar.ext);
			if (parsed.trim()) return { text: parsed, source: `sidecar subtitle (${basename(sidecar.path)})` };
		}
	}

	// 2. Embedded text-based subtitles
	const embedded = await extractEmbeddedSubs(videoPath, opts?.signal);
	if (embedded) {
		return { text: embedded, source: "embedded subtitle track" };
	}

	throw new MissingCaptionsError();
}

// ── Subtitle parsing ────────────────────────────────────────────────────

/** Format seconds as [HH:MM:SS] */
function fmtTime(seconds: number): string {
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = Math.floor(seconds % 60);
	return `[${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}]`;
}

/** Parse SRT timestamp "HH:MM:SS,mmm" → seconds */
function parseSrtTime(ts: string): number {
	const [h, m, rest] = ts.split(":");
	const [s, ms] = rest.split(",");
	return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
}

/** Parse VTT timestamp "HH:MM:SS.mmm" or "MM:SS.mmm" → seconds */
function parseVttTime(ts: string): number {
	const parts = ts.split(":");
	if (parts.length === 3) {
		const [h, m, rest] = parts;
		const s = rest.replace(",", ".");
		return Number(h) * 3600 + Number(m) * 60 + Number(s);
	}
	// MM:SS.mmm
	const [m, rest] = parts;
	const s = rest.replace(",", ".");
	return Number(m) * 60 + Number(s);
}

/** Parse SRT content → timestamped lines */
function parseSrt(content: string): string {
	const blocks = content.trim().split(/\n\s*\n/);
	const lines: string[] = [];
	for (const block of blocks) {
		const parts = block.trim().split("\n");
		if (parts.length < 3) continue;
		const timeMatch = parts[1].match(/^([\d:,]+)\s*-->\s*([\d:,]+)/);
		if (!timeMatch) continue;
		const startSec = parseSrtTime(timeMatch[1]);
		const text = parts.slice(2).join(" ").replace(/<[^>]+>/g, "").trim();
		if (text) lines.push(`${fmtTime(startSec)} ${text}`);
	}
	return lines.join("\n");
}

/** Parse VTT content → timestamped lines */
function parseVtt(content: string): string {
	const body = content.replace(/^WEBVTT[^\n]*\n/, "").replace(/STYLE\s*\n[\s\S]*?\n\s*\n/, "");
	const blocks = body.trim().split(/\n\s*\n/);
	const lines: string[] = [];
	for (const block of blocks) {
		const parts = block.trim().split("\n");
		const timeIdx = parts.findIndex(l => /-->/.test(l));
		if (timeIdx < 0) continue;
		const timeMatch = parts[timeIdx].match(/^([\d:.]+)\s*-->\s*([\d:.]+)/);
		if (!timeMatch) continue;
		const startSec = parseVttTime(timeMatch[1]);
		const text = parts.slice(timeIdx + 1).join(" ").replace(/<[^>]+>/g, "").trim();
		if (text) lines.push(`${fmtTime(startSec)} ${text}`);
	}
	return lines.join("\n");
}

/** Parse ASS/SSA content → timestamped lines */
function parseAss(content: string): string {
	const lines: string[] = [];
	for (const line of content.split("\n")) {
		const match = line.match(/^Dialogue:\s*\d+,([\d:.]+),([\d:.]+),[^,]*,[^,]*,\d+,\d+,\d+,[^,]*,(.*)/);
		if (!match) continue;
		const [, startTs, , rawText] = match;
		const [h, m, s] = startTs.split(":");
		const startSec = Number(h) * 3600 + Number(m) * 60 + Number(s);
		const text = rawText.replace(/\{[^}]*\}/g, "").replace(/\\N/g, " ").replace(/\\n/g, " ").trim();
		if (text) lines.push(`${fmtTime(startSec)} ${text}`);
	}
	return lines.join("\n");
}

/** Parse subtitle content based on format */
function parseSubtitles(content: string, ext: string): string {
	switch (ext.toLowerCase()) {
		case ".srt": return parseSrt(content);
		case ".vtt": return parseVtt(content);
		case ".ass":
		case ".ssa": return parseAss(content);
		default: return content;
	}
}

// ── Extraction helpers ──────────────────────────────────────────────────

/** Try sidecars in preference order. */
function* sidecarCandidates(videoPath: string): Iterable<{ path: string; ext: string }> {
	const dir = dirname(videoPath);
	const base = basename(videoPath, extname(videoPath));
	for (const ext of SIDECAR_SUB_EXTENSIONS) {
		for (const tag of ["", ".en", ".eng", ".English"]) yield { path: join(dir, base + tag + ext), ext };
	}
}

/** Run an ffprobe/ffmpeg command asynchronously with quiet stderr. */
async function run(cmd: string, args: string[], opts?: { timeout?: number; signal?: AbortSignal }): Promise<string> {
	return (await runSourceCommand(cmd, args, { signal: opts?.signal, timeoutMs: opts?.timeout, maxBytes: MAX_SOURCE_BYTES })).stdout;
}

/** Extract embedded text-based subtitles via ffmpeg */
async function extractEmbeddedSubs(videoPath: string, signal?: AbortSignal): Promise<string | null> {
	try {
		return await withDeadline(signal, 45_000, async signal => {
			const probeOut = await run("ffprobe", [
				"-v", "error",
				"-protocol_whitelist", "file,pipe",
				"-select_streams", "s",
				"-show_entries", "stream=index,codec_name,codec_type",
				"-of", "json",
				videoPath,
			], { timeout: 15_000, signal });
			const streams: Array<{ index: number; codec_name: string }> = JSON.parse(probeOut).streams ?? [];
			const textCodecs = new Set([
				"subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text",
				"subviewer", "subviewer1", "microdvd", "mpl2", "jacosub", "sami",
			]);
			for (const stream of streams) {
				if (!textCodecs.has(stream.codec_name)) continue;
				const extracted = await run("ffmpeg", [
					"-v", "error",
					"-nostdin",
					"-protocol_whitelist", "file,pipe",
					"-i", videoPath,
					"-map", `0:${stream.index}`,
					"-f", "srt",
					"-",
				], { timeout: 30_000, signal });
				const parsed = parseSrt(extracted);
				if (parsed.trim()) return parsed;
			}
			return null;
		});
	} catch (error) {
		signal?.throwIfAborted();
		throw new Error(`Subtitle inspection failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
	}
}
