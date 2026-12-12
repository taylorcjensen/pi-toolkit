/** Raw local/remote reads; local streaming, image processing and structured output are upstream's. */
import { createReadToolDefinition, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { opendir, stat } from "node:fs/promises";
import { classifySource, fetchRemoteSource, fetchRemoteSourceViaFlareSolverr, isUrl, normalizeSourceInput, resolveSourcePath, safeUnlink } from "./lib/source-content.js";
import { MAX_SOURCE_BYTES, readBoundedFile, regularFile } from "./lib/content-io.js";
import { boundedTextResult, validateWindow } from "./lib/content-result.js";
import { readSourceImage } from "./lib/source-image.js";
import { parseGitHubUrl } from "./web-search/github.js";

const VIDEO_HINT = "read cannot process video files. Use parse for existing captions or local speech transcription; transcribe_file remains available for local speech directly.";
function requireRaw(kind: string) {
	if (kind === "video") throw new Error(VIDEO_HINT);
	if (kind === "audio") throw new Error("read cannot process audio files. Use parse for existing captions or local speech transcription; transcribe_file remains available directly.");
	if (!["text", "html", "image"].includes(kind)) throw new Error("Raw read is not useful for this content type. Use parse instead.");
}
export default function (pi: ExtensionAPI) {
	const upstream = createReadToolDefinition(process.cwd());
	pi.registerTool({
		...upstream,
		description: "Read raw local or URL text, HTML, JSON/XML, source code and images (jpg, png, gif, webp, bmp); it cannot process video files. Local text is streamed; images use Pi image processing. Text is bounded to 2000 lines or 50KB. Use offset/limit to continue; limit=0 returns no source lines. Truncated URL/directory results are saved privately under cwd/artifacts/parsed-content. Direct URL reads do not render JavaScript or escalate to proxies. Set flaresolverr=true only for explicitly authorized browser retrieval; allowHttpErrors=true inspects error bodies with their HTTP status. Downloads/images are limited to 32MiB; image decoding is limited to 40 megapixels and 32768 pixels per axis. Directories return bounded name listings. For GitHub repo/tree/blob URLs or documents use parse. parse uses existing captions first, then local speech transcription for audio/video when needed; remote media remains captions-only.",
		promptSnippet: "Read raw text, HTML, images, URLs, or directory listings; not video files",
		promptGuidelines: ["Do not use read for audio/video files. Use parse for captions-first local media transcription or transcribe_file for direct local speech transcription."],
		parameters: Type.Object({
			path: Type.String({ minLength: 1, description: "Local path or HTTP(S) URL" }),
			offset: Type.Optional(Type.Integer({ minimum: 1, description: "First line (1-indexed)" })),
			limit: Type.Optional(Type.Integer({ minimum: 0, description: "Maximum source lines; 0 returns none" })),
			flaresolverr: Type.Optional(Type.Boolean({ description: "Explicitly use browser retrieval through FlareSolverr" })),
			allowHttpErrors: Type.Optional(Type.Boolean({ description: "Return HTTP error bodies with a status warning instead of failing" })),
		}),
		async execute(id, params, signal, onUpdate, ctx) {
			signal?.throwIfAborted();
			validateWindow(params.offset, params.limit);
			const source = normalizeSourceInput(params.path);
			const local = createReadToolDefinition(ctx.cwd);
			if (isUrl(source)) {
				if (parseGitHubUrl(source)) throw new Error("Use parse for GitHub repository URLs; it returns a private local checkout for inspection.");
				const options = { signal, allowHttpErrors: params.allowHttpErrors };
				const fetched = params.flaresolverr ? await fetchRemoteSourceViaFlareSolverr(source, options) : await fetchRemoteSource(source, options);
				try {
					const kind = await classifySource(fetched.file, fetched.content_type, new URL(fetched.final_url ?? source).pathname, signal);
					requireRaw(kind);
					const provenance = `HTTP: ${fetched.status_code ?? "unknown"}; MIME: ${fetched.content_type || "not reported"}; fetcher: ${fetched.fetcher}${fetched.warning ? `\nWarning: ${fetched.warning}` : ""}\nSource: ${source}\nFinal URL: ${fetched.final_url ?? "not reported"}`;
					if (kind === "image") {
						const result = await readSourceImage(fetched.file, signal);
						const content = [{ type: "text" as const, text: provenance }, ...result.content];
						const image = content.find(c => c.type === "image");
						return { ...result, content, structuredContent: image ? { ...image, note: content.filter(c => c.type === "text").map(c => c.text).join("\n") } : provenance, details: { ...result.details, ...fetched, file: undefined } };
					}
					const text = (await readBoundedFile(fetched.file, MAX_SOURCE_BYTES, signal)).toString("utf8");
					const result = boundedTextResult(text, ctx.cwd, { ...params, footer: provenance });
					return { ...result, details: { ...result.details, httpStatus: fetched.status_code, contentType: fetched.content_type, requestedUrl: source, finalUrl: fetched.final_url, fetcher: fetched.fetcher } };
				} finally { safeUnlink(fetched.file); }
			}
			if (params.flaresolverr || params.allowHttpErrors) throw new Error("HTTP options apply only to URLs.");
			const path = resolveSourcePath(source, ctx.cwd), info = await stat(path);
			if (info.isDirectory()) {
				const entries: string[] = [];
				for await (const entry of await opendir(path)) {
					signal?.throwIfAborted();
					if (entries.length >= 10_000) throw new Error("Directory exceeds 10000 entries. Use Bash for a filtered listing.");
					entries.push(`${entry.name}${entry.isSymbolicLink() ? " [symlink]" : entry.isDirectory() ? "/" : ""}`);
				}
				return boundedTextResult(entries.sort().join("\n") || "(empty directory)", ctx.cwd, params);
			}
			await regularFile(path);
			const kind = await classifySource(path, "", path, signal); requireRaw(kind);
			if (kind === "image") return readSourceImage(path, signal);
			return local.execute(id, { path, offset: params.offset, limit: params.limit }, signal, onUpdate, ctx);
		},
	});
}
