import { writeFile } from "node:fs/promises";
import { detectSupportedImageMimeTypeFromFile } from "@earendil-works/pi-coding-agent";
import { option } from "./settings.ts";
import { homedir } from "node:os";
import { extname, isAbsolute, resolve, join } from "node:path";
import { cleanupSource, MAX_DOCUMENT_BYTES, MAX_SOURCE_BYTES, readBoundedFile, readSample, regularFile, runSourceCommand, temporaryFile, withDeadline } from "./content-io.js";

const FETCHER_SCRIPT = join(import.meta.dirname, "..", "web-search", "run-fetcher.sh");
export type FetchMode = "direct" | "ladder" | "flaresolverr";
export interface FetchOptions { signal?: AbortSignal; mode?: FetchMode; allowHttpErrors?: boolean; maxBytes?: number }
export interface FetchResult {
	url: string; final_url?: string; content_type: string; file: string; word_count: number;
	status_code: number | null; fetcher: FetchMode; warning?: string; stealth?: boolean;
}
export interface YouTubeResult {
	url: string; video_id: string; file: string; word_count: number; language: string; is_generated: boolean; entry_count: number;
}
export const HTML_CONTENT_TYPES = ["text/html", "application/xhtml+xml"];
export const TEXT_CONTENT_TYPES = ["application/json", "application/xml", "application/javascript", "application/ecmascript", "application/yaml", "application/x-yaml", "application/toml", "application/sql"];
export const IMAGE_CONTENT_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/x-ms-bmp"];
export const DOCUMENT_EXTENSIONS = new Set([".pdf", ".doc", ".docx", ".odt", ".ppt", ".pptx", ".xlsx", ".xls", ".ods", ".epub", ".eml", ".msg", ".rtf", ".bib"]);
export const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".flv", ".wmv", ".m2ts", ".vob", ".ogv", ".3gp"]);
export const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".aiff", ".aif"]);
const HTML_EXTENSIONS = new Set([".html", ".htm", ".xhtml"]);
const IMAGE_EXTENSION_TO_MIME = new Map([[".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".png", "image/png"], [".gif", "image/gif"], [".webp", "image/webp"], [".bmp", "image/bmp"]]);
const DOCUMENT_TYPES = new Set(["application/pdf", "application/msword", "application/rtf", "text/rtf", "application/epub+zip", "message/rfc822", "application/vnd.ms-outlook"]);

export function normalizeSourceInput(source: string): string { return source.startsWith("@") ? source.slice(1) : source; }
export function isUrl(source: string): boolean { return /^https?:\/\//i.test(normalizeSourceInput(source)); }
export function resolveSourcePath(rawSource: string, cwd: string): string {
	let source = normalizeSourceInput(rawSource);
	if (source === "~") source = homedir();
	else if (source.startsWith("~/")) source = homedir() + source.slice(1);
	return isAbsolute(source) ? source : resolve(cwd, source);
}
export function mediaType(value: string): string { return value.split(";", 1)[0].trim().toLowerCase(); }
export function isHtmlContentType(value: string): boolean { return HTML_CONTENT_TYPES.includes(mediaType(value)); }
export function isTextContentType(value: string): boolean {
	const type = mediaType(value);
	return type.startsWith("text/") || TEXT_CONTENT_TYPES.includes(type) || /\+(?:json|xml)$/.test(type) || type === "image/svg+xml";
}
export function isImageContentType(value: string): boolean { return IMAGE_CONTENT_TYPES.includes(mediaType(value)); }
export function isVideoContentType(value: string): boolean { return mediaType(value).startsWith("video/"); }
export function isVideoExtension(extension: string): boolean { return VIDEO_EXTENSIONS.has(extension.toLowerCase()); }
export function isDocumentExtension(file: string): boolean { return DOCUMENT_EXTENSIONS.has(extname(file).toLowerCase()); }
export function isHtmlExtension(file: string): boolean { return HTML_EXTENSIONS.has(extname(file).toLowerCase()); }
export function isImageExtension(file: string): boolean { return IMAGE_EXTENSION_TO_MIME.has(extname(file).toLowerCase()); }
export function getImageMimeType(file: string): string | undefined { return IMAGE_EXTENSION_TO_MIME.get(extname(file).toLowerCase()); }
export function isProbablyBinary(buffer: Buffer): boolean {
	const sample = buffer.subarray(0, 4096);
	if (sample.includes(0)) return true;
	let controls = 0;
	for (const byte of sample) if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) controls++;
	return sample.length > 0 && controls / sample.length > 0.1;
}
export type SourceKind = "image" | "video" | "audio" | "document" | "html" | "text" | "binary";
export async function classifySource(file: string, contentType = "", name = file, signal?: AbortSignal): Promise<SourceKind> {
	const sample = await readSample(file, signal);
	const type = mediaType(contentType), extension = extname(name.split("?", 1)[0]).toLowerCase();
	const header = sample.toString("latin1");
	if (header.startsWith("%PDF-") || header.startsWith("{\\rtf")) return "document";
	if (await detectSupportedImageMimeTypeFromFile(file)) return "image";
	if (isVideoContentType(type)) return "video";
	if (type.startsWith("audio/") || AUDIO_EXTENSIONS.has(extension)) return "audio";
	if (isVideoExtension(extension)) return "video";
	// .mts and .ts are also TypeScript. MPEG-TS sync bytes distinguish transport streams.
	if ([".mts", ".ts"].includes(extension) && isProbablyBinary(sample) && ((sample[0] === 0x47 && sample[188] === 0x47) || (sample[4] === 0x47 && sample[196] === 0x47))) return "video";
	if (isDocumentExtension(name) || DOCUMENT_TYPES.has(type) || /^application\/vnd\.(?:openxmlformats|oasis\.opendocument|ms-(?:excel|powerpoint))/.test(type)) return "document";
	if (isProbablyBinary(sample)) return "binary";
	if (isHtmlContentType(type) || isHtmlExtension(name) || (!type || type === "application/octet-stream") && /^\s*(?:<!doctype html|<html[\s>])/i.test(sample.toString("utf8"))) return "html";
	if (isTextContentType(type) || !type || type === "application/octet-stream") return "text";
	return "binary";
}
export const safeUnlink = cleanupSource;

function validateUrl(raw: string): URL {
	const url = new URL(raw);
	if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error("Use an HTTP(S) URL without embedded credentials.");
	return url;
}
function assertPublicProxyTarget(raw: string): void {
	const url = validateUrl(raw), host = url.hostname.toLowerCase();
	if (url.search || host === "localhost" || !host.includes(".") || /(?:\.local|\.internal|\.localhost)$/.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) {
		throw new Error("Proxy retrieval requires a public hostname and a URL without query parameters. Use direct retrieval for local or signed URLs.");
	}
}
async function boundedBody(response: Response, maxBytes: number, signal: AbortSignal): Promise<Buffer> {
	if (Number(response.headers.get("content-length")) > maxBytes) { await response.body?.cancel(); throw new Error("HTTP response exceeds the input byte limit."); }
	const reader = response.body?.getReader();
	if (!reader) return Buffer.alloc(0);
	const chunks: Buffer[] = []; let size = 0;
	try {
		while (true) {
			signal.throwIfAborted();
			const { value, done } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > maxBytes) throw new Error("HTTP response exceeds the input byte limit.");
			chunks.push(Buffer.from(value));
		}
		return Buffer.concat(chunks, size);
	} finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
function checkStatus(status: number | null, allowHttpErrors?: boolean) {
	if (status !== null && (status < 200 || status >= 300) && !allowHttpErrors) throw new Error(`Source returned HTTP ${status}. Use read with allowHttpErrors=true to inspect the response body; do not automatically escalate retrieval.`);
}
export function isChallengePage(body: string): boolean {
	return /<title[^>]*>\s*(?:just a moment|attention required)|cf-mitigated|checking your browser|verifying you are human|enable javascript and cookies to continue|<title[^>]*>[^<]*(?:access denied|request blocked)/i.test(body);
}
async function persistFetch(body: Buffer, result: Omit<FetchResult, "file" | "word_count">, signal?: AbortSignal, maxBytes = MAX_SOURCE_BYTES): Promise<FetchResult> {
	if (body.length > maxBytes) throw new Error("Decoded response exceeds the input byte limit.");
	const file = temporaryFile(isHtmlContentType(result.content_type) ? ".html" : ".bin");
	try { await writeFile(file, body, { signal }); signal?.throwIfAborted(); return { ...result, file, word_count: 0 }; }
	catch (error) { cleanupSource(file); throw error; }
}
export async function fetchRemoteSource(url: string, options: FetchOptions = {}): Promise<FetchResult> {
	validateUrl(url);
	return withDeadline(options.signal, 60_000, async signal => {
		const response = await fetch(url, { signal, redirect: "follow" });
		try { checkStatus(response.status, options.allowHttpErrors); }
		catch (error) { await response.body?.cancel(); throw error; }
		const body = await boundedBody(response, options.maxBytes ?? MAX_SOURCE_BYTES, signal);
		return persistFetch(body, { url, final_url: response.url, content_type: mediaType(response.headers.get("content-type") ?? ""), status_code: response.status, fetcher: "direct" }, signal, options.maxBytes);
	});
}
export async function smartFetchRemoteSource(url: string, onStatus?: (label: string) => void, options: FetchOptions = {}): Promise<FetchResult> {
	// No implicit proxy/browser escalation: auth failures are not permission to bypass access controls.
	onStatus?.(`Fetching (${options.mode ?? "direct"})…`);
	const result = options.mode === "flaresolverr" ? await fetchRemoteSourceViaFlareSolverr(url, options)
		: options.mode === "ladder" ? await fetchViaLadder(url, options) : await fetchRemoteSource(url, options);
	try {
		if (isHtmlContentType(result.content_type)) {
			const body = await readBoundedFile(result.file, options.maxBytes ?? MAX_SOURCE_BYTES, options.signal);
			if (isChallengePage(body.toString("utf8"))) throw new Error("The source returned an access/challenge page, not usable content. No automatic bypass was attempted.");
		}
		return result;
	} catch (error) { cleanupSource(result.file); throw error; }
}
function proxyBase(env: string, key: string): string {
	const base = (process.env[env] || option("web-search", key, "")).trim().replace(/\/+$/, "");
	if (!base) throw new Error(`Retrieval service is not configured. Set ${env} or web-search.${key}.`);
	validateUrl(base);
	return base;
}
async function proxyJson(url: string, request: unknown, signal: AbortSignal, maxBytes: number): Promise<any> {
	validateUrl(url);
	const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal });
	if (!response.ok) { await response.body?.cancel(); throw new Error(`Retrieval service returned HTTP ${response.status}`); }
	return JSON.parse((await boundedBody(response, maxBytes, signal)).toString("utf8"));
}
function reportedStatus(value: unknown): number | null { return Number.isInteger(value) && Number(value) >= 100 && Number(value) <= 599 ? Number(value) : null; }
async function fetchViaLadder(url: string, options: FetchOptions): Promise<FetchResult> {
	assertPublicProxyTarget(url);
	return withDeadline(options.signal, 60_000, async signal => {
		const max = options.maxBytes ?? MAX_SOURCE_BYTES;
		const data = await proxyJson(`${proxyBase("LADDER_URL", "ladderUrl")}/api`, { url }, signal, max);
		if (typeof data.body !== "string") throw new Error("Ladder returned no body");
		const status = reportedStatus(data.response?.statusCode ?? data.response?.status_code ?? data.response?.status);
		checkStatus(status, options.allowHttpErrors);
		const headers = data.response?.headers;
		const type = Array.isArray(headers) ? headers.find((h: any) => h.key?.toLowerCase() === "content-type")?.value : undefined;
		if (type && !isTextContentType(type) && !isHtmlContentType(type)) throw new Error("Proxy retrieval supports text pages only. Use direct retrieval for binary documents/media.");
		const finalUrl = typeof data.response?.url === "string" ? validateUrl(data.response.url).href : undefined;
		return persistFetch(Buffer.from(data.body), { url, final_url: finalUrl, content_type: mediaType(type ?? "text/html"), status_code: status, fetcher: "ladder", warning: status === null || !finalUrl ? "Ladder did not report origin status and/or final URL; neither is verified. Relative links use the requested URL when final URL is unknown." : undefined }, signal, max);
	});
}
export async function fetchRemoteSourceViaFlareSolverr(url: string, options: FetchOptions = {}): Promise<FetchResult> {
	assertPublicProxyTarget(url);
	return withDeadline(options.signal, 60_000, async signal => {
		const data = await proxyJson(`${proxyBase("FLARESOLVERR_URL", "flareSolverrUrl")}/v1`, { cmd: "request.get", url, maxTimeout: 55_000 }, signal, options.maxBytes ?? MAX_SOURCE_BYTES);
		if (data.status !== "ok" || typeof data.solution?.response !== "string") throw new Error("FlareSolverr could not retrieve this source");
		const status = reportedStatus(data.solution.status); checkStatus(status, options.allowHttpErrors);
		const type = data.solution.headers?.["content-type"] ?? data.solution.headers?.["Content-Type"] ?? "text/html";
		if (!isTextContentType(type) && !isHtmlContentType(type)) throw new Error("Browser retrieval supports text pages only. Use direct retrieval for binary documents/media.");
		const finalUrl = typeof data.solution.url === "string" ? validateUrl(data.solution.url).href : undefined;
		return persistFetch(Buffer.from(data.solution.response), { url, final_url: finalUrl, content_type: mediaType(type), status_code: status, fetcher: "flaresolverr", warning: status === null || !finalUrl ? "FlareSolverr did not report origin status and/or final URL; neither is verified." : undefined }, signal, options.maxBytes);
	});
}
export async function fetchYouTubeTranscript(url: string, signal?: AbortSignal): Promise<YouTubeResult> {
	const file = temporaryFile(".txt");
	try {
		const { stdout } = await runSourceCommand("bash", [FETCHER_SCRIPT, "youtube", url, "--output", file], { signal, maxBytes: 1024 * 1024 });
		const result = JSON.parse(stdout.trim().split("\n").at(-1)!);
		if (result.file !== file) throw new Error("Transcript fetcher returned an unexpected output path");
		await regularFile(file, MAX_SOURCE_BYTES);
		return result;
	} catch (error) { cleanupSource(file); throw error; }
}
export interface DocumentOptions { signal?: AbortSignal; ocr?: "auto" | "force" | "off"; format?: "plain" | "markdown" | "html" }
export async function extractDocument(file: string, options: DocumentOptions = {}): Promise<{ text: string; diagnostic: string }> {
	await regularFile(file, MAX_DOCUMENT_BYTES);
	const extractor = option("web-search", "documentExtractor", "");
	const args = extractor ? [] : [join(import.meta.dirname, "..", "..", "bin", "kreuzberg-extract")];
	const { stdout, stderr } = await runSourceCommand(extractor || "python3", [...args, file, "--format", options.format ?? "markdown", "--ocr", options.ocr ?? "auto"], { signal: options.signal, maxBytes: MAX_SOURCE_BYTES });
	if (!stdout.trim()) throw new Error("Document extractor returned no text");
	return { text: stdout.trim(), diagnostic: stderr.trim().slice(-2000) };
}
export async function extractWithKreuzberg(file: string, signal?: AbortSignal): Promise<string> { return (await extractDocument(file, { signal })).text; }
