import { getPackageDir, type AgentToolResult, type ReadToolDetails } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { MAX_SOURCE_BYTES, regularFile, runSourceCommand } from "./content-io.js";

/** Preserve upstream's image result/resize contract while making its worker cancellable as a process group. */
export async function readSourceImage(file: string, signal?: AbortSignal): Promise<AgentToolResult<ReadToolDetails>> {
	signal?.throwIfAborted();
	await regularFile(file, MAX_SOURCE_BYTES);
	const { stdout } = await runSourceCommand(process.execPath, ["--max-old-space-size=256", join(import.meta.dirname, "source-image-worker.mjs"), getPackageDir(), file], { signal, timeoutMs: 30_000, maxBytes: 16 * 1024 * 1024 });
	const result = JSON.parse(stdout);
	if (!result.content?.some((part: { type: string }) => part.type === "image")) throw new Error(result.content?.find((part: { type: string }) => part.type === "text")?.text ?? "Image could not be processed");
	return result;
}
