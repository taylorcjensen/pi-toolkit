import { constants, mkdtempSync, mkdirSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

export const MAX_SOURCE_BYTES = 32 * 1024 * 1024;
export const MAX_HTML_BYTES = 4 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 128 * 1024 * 1024;

export async function withDeadline<T>(signal: AbortSignal | undefined, milliseconds: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
	signal?.throwIfAborted();
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(new Error("Source operation timed out")), milliseconds);
	timer.unref();
	const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
	try { const result = await work(combined); combined.throwIfAborted(); return result; } finally { clearTimeout(timer); }
}

export async function regularFile(path: string, maxBytes = Infinity) {
	const info = await stat(path);
	if (!info.isFile()) throw new Error("Only regular files are supported (not devices, sockets, or FIFOs).");
	if (info.size > maxBytes) throw new Error(`Source exceeds the ${maxBytes}-byte input limit. Select a smaller source or extract a bounded section with a dedicated tool.`);
	return info;
}

/** O_NONBLOCK prevents a swapped-in FIFO blocking open; fstat validates the opened object. */
export async function readBoundedFile(path: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer> {
	signal?.throwIfAborted();
	const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
	try {
		const info = await handle.stat();
		if (!info.isFile()) throw new Error("Only regular files are supported.");
		if (info.size > maxBytes) throw new Error(`Source exceeds the ${maxBytes}-byte input limit.`);
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const chunk of handle.createReadStream({ autoClose: false, highWaterMark: 64 * 1024 })) {
			signal?.throwIfAborted();
			size += chunk.length;
			if (size > maxBytes) throw new Error(`Source exceeds the ${maxBytes}-byte input limit.`);
			chunks.push(chunk);
		}
		return Buffer.concat(chunks, size);
	} finally { await handle.close(); }
}

export async function readSample(path: string, signal?: AbortSignal): Promise<Buffer> {
	signal?.throwIfAborted();
	const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
	try {
		if (!(await handle.stat()).isFile()) throw new Error("Only regular files are supported.");
		const buffer = Buffer.alloc(4096);
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		return buffer.subarray(0, bytesRead);
	} finally { await handle.close(); }
}

const ownedFiles = new Map<string, string>();
export function temporaryFile(suffix = ".bin"): string {
	if (!/^\.[a-z0-9]+$/i.test(suffix)) throw new Error("Invalid temporary file suffix");
	const directory = mkdtempSync(join(tmpdir(), "pi-source-"));
	const file = join(directory, `source${suffix}`);
	writeFileSync(file, "", { flag: "wx", mode: 0o600 });
	ownedFiles.set(file, directory);
	return file;
}

/** Cleanup only files allocated by this module, never paths supplied by a service. */
export function cleanupSource(file: string | undefined): void {
	if (!file) return;
	const directory = ownedFiles.get(file);
	if (!directory) return;
	rmSync(directory, { recursive: true, force: true });
	ownedFiles.delete(file);
}

export function saveFullText(text: string, cwd: string): { savedFile: string; resultId: string } {
	const base = resolve(cwd, "artifacts", "parsed-content");
	mkdirSync(base, { recursive: true, mode: 0o700 });
	const directory = mkdtempSync(join(base, "result-"));
	const staging = join(directory, "content.partial");
	const savedFile = join(directory, "content.txt");
	try {
		writeFileSync(staging, text, { encoding: "utf8", flag: "wx", mode: 0o600 });
		renameSync(staging, savedFile);
		return { savedFile, resultId: directory.slice(base.length + 1) };
	} catch (error) {
		rmSync(directory, { recursive: true, force: true });
		throw error;
	}
}

/** Kill the complete subprocess group, including wrapper-shell children, on abort/timeout/overflow. */
export async function runSourceCommand(command: string, args: string[], options: {
	signal?: AbortSignal; timeoutMs?: number; maxBytes?: number; cwd?: string; env?: NodeJS.ProcessEnv;
} = {}): Promise<{ stdout: string; stderr: string }> {
	return withDeadline(options.signal, options.timeoutMs ?? 120_000, signal => new Promise((resolve, reject) => {
		signal.throwIfAborted();
		const child = spawn(command, args, { cwd: options.cwd, env: options.env, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
		const stdout: Buffer[] = [], stderr: Buffer[] = [];
		let size = 0;
		let failure: Error | undefined;
		const stop = (error: Error) => {
			failure ??= error;
			try {
				if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
				else child.kill("SIGKILL");
			} catch { /* Already exited. */ }
		};
		const abort = () => stop(signal.reason instanceof Error ? signal.reason : new Error("Operation aborted"));
		signal.addEventListener("abort", abort, { once: true });
		if (signal.aborted) abort();
		const collect = (target: Buffer[], chunk: Buffer) => {
			size += chunk.length;
			if (size > (options.maxBytes ?? MAX_SOURCE_BYTES)) stop(new Error("Source command output exceeds its byte limit"));
			else target.push(chunk);
		};
		child.stdout.on("data", chunk => collect(stdout, chunk));
		child.stderr.on("data", chunk => collect(stderr, chunk));
		child.on("error", error => { failure ??= error; });
		child.on("close", code => {
			signal.removeEventListener("abort", abort);
			const out = Buffer.concat(stdout).toString("utf8"), err = Buffer.concat(stderr).toString("utf8");
			if (failure) reject(failure);
			else if (code !== 0) reject(new Error(`${command} failed (${code}): ${err.slice(-2000) || "no diagnostic"}`));
			else resolve({ stdout: out, stderr: err });
		});
	}));
}
