import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import type { ProcessResult } from "./types.ts";

export const MAX_CAPTURE_BYTES = 256 * 1024;
const FORCE_KILL_DELAY_MS = 2_000;

export type ProcessRequest = {
	command: string;
	args: string[];
	cwd: string;
	env?: NodeJS.ProcessEnv;
	timeoutSeconds: number;
	signal?: AbortSignal;
};

type CapturedStream = {
	text: string;
	bytes: number;
	truncated: boolean;
};

type TerminationReason = "timeout" | "abort";

function captureTail(stream: NodeJS.ReadableStream): () => CapturedStream {
	let tail: Buffer<ArrayBufferLike> = Buffer.alloc(0);
	let bytes = 0;
	stream.on("data", (value: Buffer | string) => {
		const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
		bytes += chunk.length;
		if (chunk.length >= MAX_CAPTURE_BYTES) {
			tail = chunk.subarray(chunk.length - MAX_CAPTURE_BYTES);
			return;
		}
		tail = Buffer.concat([tail, chunk]);
		if (tail.length > MAX_CAPTURE_BYTES) tail = tail.subarray(tail.length - MAX_CAPTURE_BYTES);
	});
	return () => ({ text: tail.toString("utf8"), bytes, truncated: bytes > tail.length });
}

function abortReason(signal: AbortSignal): unknown {
	return signal.reason ?? new DOMException("The operation was aborted", "AbortError");
}

export async function runProcess(request: ProcessRequest): Promise<ProcessResult> {
	request.signal?.throwIfAborted();
	const started = performance.now();
	return await new Promise((resolve, reject) => {
		const child = spawn(request.command, request.args, {
			cwd: request.cwd,
			env: request.env ?? process.env,
			stdio: ["ignore", "pipe", "pipe"],
			detached: process.platform !== "win32",
		});
		const stdout = captureTail(child.stdout);
		const stderr = captureTail(child.stderr);
		let settled = false;
		let terminationReason: TerminationReason | undefined;
		let escalationComplete = false;
		let closeResult: { code: number | null; signal: NodeJS.Signals | null } | undefined;
		let forceKillTimer: NodeJS.Timeout | undefined;

		const cleanup = () => {
			clearTimeout(timeoutTimer);
			if (forceKillTimer) clearTimeout(forceKillTimer);
			request.signal?.removeEventListener("abort", onAbort);
		};
		const rejectOnce = (error: unknown) => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(error);
		};
		const resolveOnce = (result: ProcessResult) => {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(result);
		};
		const settleIfComplete = () => {
			if (!closeResult || (terminationReason && !escalationComplete)) return;
			if (terminationReason === "abort") {
				rejectOnce(abortReason(request.signal!));
				return;
			}
			const capturedStdout = stdout();
			const capturedStderr = stderr();
			resolveOnce({
				exitCode: terminationReason === "timeout" ? 124 : (closeResult.code ?? (closeResult.signal ? 1 : 0)),
				stdout: capturedStdout.text,
				stderr: capturedStderr.text,
				timedOut: terminationReason === "timeout",
				durationMs: Math.round(performance.now() - started),
				stdoutBytes: capturedStdout.bytes,
				stderrBytes: capturedStderr.bytes,
				stdoutTruncated: capturedStdout.truncated,
				stderrTruncated: capturedStderr.truncated,
			});
		};
		const requestTermination = (reason: TerminationReason) => {
			if (settled) return;
			if (reason === "abort" && terminationReason === "timeout") {
				terminationReason = "abort";
				return;
			}
			if (terminationReason) return;
			terminationReason = reason;
			clearTimeout(timeoutTimer);
			try {
				terminateProcessGroup(child.pid, "SIGTERM");
			} catch (error) {
				rejectOnce(error);
				return;
			}
			forceKillTimer = setTimeout(() => {
				try {
					terminateProcessGroup(child.pid, "SIGKILL");
					escalationComplete = true;
					settleIfComplete();
				} catch (error) {
					rejectOnce(error);
				}
			}, FORCE_KILL_DELAY_MS);
		};
		const onAbort = () => requestTermination("abort");
		const timeoutTimer = setTimeout(() => requestTermination("timeout"), request.timeoutSeconds * 1_000);

		request.signal?.addEventListener("abort", onAbort, { once: true });
		if (request.signal?.aborted) onAbort();
		child.once("error", rejectOnce);
		child.once("close", (code, signal) => {
			closeResult = { code, signal };
			settleIfComplete();
		});
	});
}

function terminateProcessGroup(pid: number | undefined, signal: NodeJS.Signals): void {
	if (!pid) return;
	try {
		process.kill(process.platform === "win32" ? pid : -pid, signal);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
}

export function classifyProcessResult(result: ProcessResult): "success" | "error" | "timeout" {
	if (result.timedOut) return "timeout";
	return result.exitCode === 0 ? "success" : "error";
}

export function combinedProcessOutput(result: ProcessResult): string {
	if (!result.stderr) return result.stdout;
	if (!result.stdout) return result.stderr;
	return `${result.stdout}${result.stdout.endsWith("\n") ? "" : "\n"}${result.stderr}`;
}

export function processOutputMetadata(result: ProcessResult): { outputBytes: number; outputTruncated: boolean } {
	return {
		outputBytes: (result.stdoutBytes ?? Buffer.byteLength(result.stdout)) + (result.stderrBytes ?? Buffer.byteLength(result.stderr)),
		outputTruncated: result.stdoutTruncated === true || result.stderrTruncated === true,
	};
}
