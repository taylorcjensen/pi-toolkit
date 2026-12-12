import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, realpath } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { option } from "../lib/settings.ts";
import {
	APPLE_MAPS_PROTOCOL_VERSION,
	parseHelperEnvelope,
	sanitizeText,
	type AppleMapsParams,
	type HelperEnvelope,
} from "./protocol.js";

const XCRUN = "/usr/bin/xcrun";
const DEPLOYMENT_TARGET = "26.0";
const BUILD_FLAGS = ["-parse-as-library", "-O", "-framework", "MapKit"] as const;
const PROCESS_STDOUT_LIMIT = 256 * 1024;
const PROCESS_STDERR_LIMIT = 64 * 1024;
const HELPER_TIMEOUT_MS = 30_000;
const BUILD_TIMEOUT_MS = 120_000;
const LOCK_WAIT_SECONDS = 240;
const sourcePath = fileURLToPath(new URL("./mapkit-helper.swift", import.meta.url));
const buildScriptPath = fileURLToPath(new URL("./build-helper.sh", import.meta.url));

function minimalEnvironment(): NodeJS.ProcessEnv {
	const environment: NodeJS.ProcessEnv = {
		HOME: process.env.HOME ?? "/tmp",
		PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
		LANG: process.env.LANG ?? "en_US.UTF-8",
	};
	if (process.env.LC_ALL) environment.LC_ALL = process.env.LC_ALL;
	if (process.env.TMPDIR) environment.TMPDIR = process.env.TMPDIR;
	return environment;
}

export interface ProcessResult {
	stdout: string;
	stderr: string;
	exitCode: number;
}

export interface ProcessOptions {
	args?: string[];
	input?: string;
	timeoutMs?: number;
	signal?: AbortSignal;
	stdoutLimit?: number;
	stderrLimit?: number;
	env?: NodeJS.ProcessEnv;
}

export function runCappedProcess(executable: string, options: ProcessOptions = {}): Promise<ProcessResult> {
	if (options.signal?.aborted) return Promise.reject(new Error("Apple Maps request was cancelled"));
	return new Promise((resolve, reject) => {
		const child = spawn(executable, options.args ?? [], {
			env: options.env ?? minimalEnvironment(),
			stdio: ["pipe", "pipe", "pipe"],
		});
		const stdoutChunks: Buffer[] = [];
		const stderrChunks: Buffer[] = [];
		let stdoutBytes = 0;
		let stderrBytes = 0;
		let terminalError: Error | undefined;
		let settled = false;
		const timeoutMs = options.timeoutMs ?? HELPER_TIMEOUT_MS;

		const terminate = (error: Error) => {
			terminalError ??= error;
			child.kill("SIGTERM");
			setTimeout(() => child.kill("SIGKILL"), 250).unref();
		};
		const collect = (chunks: Buffer[], limit: number, chunk: Buffer, streamName: string): number => {
			const total = chunks.reduce((sum, current) => sum + current.length, 0) + chunk.length;
			if (total > limit) {
				terminate(new Error(`Apple Maps process exceeded the ${streamName} output limit`));
				return total;
			}
			chunks.push(chunk);
			return total;
		};

		child.stdout.on("data", (chunk: Buffer) => {
			stdoutBytes = collect(stdoutChunks, options.stdoutLimit ?? PROCESS_STDOUT_LIMIT, chunk, "stdout");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			stderrBytes = collect(stderrChunks, options.stderrLimit ?? PROCESS_STDERR_LIMIT, chunk, "stderr");
		});
		child.on("error", error => {
			terminalError ??= error;
		});

		const timeout = setTimeout(() => terminate(new Error(`Apple Maps process timed out after ${timeoutMs} ms`)), timeoutMs);
		const abort = () => terminate(new Error("Apple Maps request was cancelled"));
		if (options.signal?.aborted) abort();
		else options.signal?.addEventListener("abort", abort, { once: true });

		child.on("close", code => {
			if (settled) return;
			settled = true;
			clearTimeout(timeout);
			options.signal?.removeEventListener("abort", abort);
			if (terminalError) {
				reject(terminalError);
				return;
			}
			resolve({
				stdout: Buffer.concat(stdoutChunks, stdoutBytes).toString("utf8"),
				stderr: Buffer.concat(stderrChunks, stderrBytes).toString("utf8"),
				exitCode: code ?? -1,
			});
		});

		child.stdin.on("error", error => {
			if ((error as NodeJS.ErrnoException).code !== "EPIPE") terminalError ??= error;
		});
		child.stdin.end(options.input ?? "");
	});
}

async function xcrun(args: string[], signal?: AbortSignal): Promise<string> {
	let result: ProcessResult;
	try {
		result = await runCappedProcess(XCRUN, { args, signal, timeoutMs: 15_000 });
	} catch (error) {
		throw new Error(`Apple Maps requires Xcode Command Line Tools: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (result.exitCode !== 0) {
		throw new Error(`Apple Maps could not run xcrun ${args.join(" ")}: ${sanitizeText(result.stderr, 2_000)}`);
	}
	return result.stdout.trim();
}

export interface ToolchainMetadata {
	swiftcPath: string;
	swiftcVersion: string;
	sdkPath: string;
	sdkVersion: string;
	sdkSettingsHash: string;
	platform: NodeJS.Platform;
	operatingSystemVersion: string;
	architecture: string;
	deploymentTarget: string;
	flags: readonly string[];
}

export async function discoverToolchain(signal?: AbortSignal): Promise<ToolchainMetadata> {
	const swiftcPath = await xcrun(["--find", "swiftc"], signal);
	const sdkPath = await realpath(await xcrun(["--sdk", "macosx", "--show-sdk-path"], signal));
	const [swiftcVersion, sdkVersion, systemVersionResult] = await Promise.all([
		xcrun(["swiftc", "--version"], signal),
		xcrun(["--sdk", "macosx", "--show-sdk-version"], signal),
		runCappedProcess("/usr/bin/sw_vers", { args: ["-productVersion"], signal, timeoutMs: 5_000 }),
	]);
	const operatingSystemVersion = systemVersionResult.stdout.trim();
	if (systemVersionResult.exitCode !== 0 || Number.parseInt(operatingSystemVersion.split(".")[0] ?? "0", 10) < 26) {
		throw new Error(`Apple Maps requires macOS 26 or newer; this Mac reports ${operatingSystemVersion || "an unknown version"}.`);
	}
	if (Number.parseInt(sdkVersion.split(".")[0] ?? "0", 10) < 26) {
		throw new Error(`Apple Maps requires the macOS 26 SDK; xcrun selected ${sdkVersion}. Update Xcode Command Line Tools.`);
	}
	let sdkSettings = "";
	try {
		sdkSettings = await readFile(path.join(sdkPath, "SDKSettings.json"), "utf8");
	} catch {
		throw new Error(`Apple Maps could not read ${path.join(sdkPath, "SDKSettings.json")}; reinstall Xcode Command Line Tools.`);
	}
	return {
		swiftcPath,
		swiftcVersion,
		sdkPath,
		sdkVersion,
		sdkSettingsHash: createHash("sha256").update(sdkSettings).digest("hex"),
		platform: process.platform,
		operatingSystemVersion,
		architecture: process.arch,
		deploymentTarget: DEPLOYMENT_TARGET,
		flags: BUILD_FLAGS,
	};
}

export function swiftTargetArchitecture(nodeArchitecture: string): string {
	if (nodeArchitecture === "arm64") return "arm64";
	if (nodeArchitecture === "x64") return "x86_64";
	throw new Error(`Apple Maps does not support the ${nodeArchitecture} architecture`);
}

export function helperFingerprint(source: Buffer, metadata: ToolchainMetadata): string {
	return createHash("sha256")
		.update(source)
		.update(JSON.stringify({ protocolVersion: APPLE_MAPS_PROTOCOL_VERSION, ...metadata }))
		.digest("hex");
}

function cacheRoot(): string {
	const configured = option<string>("apple-maps", "cacheRoot", "");
	if (path.isAbsolute(configured)) return configured;
	if (configured && !configured.startsWith("~/")) throw new Error("apple-maps.cacheRoot must be an absolute path or start with ~/");
	const home = process.env.HOME;
	if (!home || !path.isAbsolute(home)) throw new Error("Apple Maps requires an absolute HOME to locate its helper cache");
	return path.join(home, configured ? configured.slice(2) : "Library/Caches/pi-toolkit/apple-maps");
}

export async function validateHelperHealth(helperPath: string, signal?: AbortSignal): Promise<void> {
	const request = JSON.stringify({ protocolVersion: APPLE_MAPS_PROTOCOL_VERSION, action: "health" });
	const result = await runCappedProcess(helperPath, { input: request, signal, timeoutMs: 5_000 });
	if (result.exitCode !== 0) {
		throw new Error(`Apple Maps helper health check exited ${result.exitCode}: ${sanitizeText(result.stderr, 2_000)}`);
	}
	const envelope = parseHelperEnvelope(result.stdout, "health");
	if (!envelope.ok || envelope.data.protocolVersion !== APPLE_MAPS_PROTOCOL_VERSION) {
		throw new Error("Apple Maps helper health check reported an incompatible protocol");
	}
}

async function buildHelper(helperPath: string, metadata: ToolchainMetadata, signal?: AbortSignal): Promise<void> {
	const lockPath = `${path.dirname(helperPath)}.lock`;
	const target = `${swiftTargetArchitecture(metadata.architecture)}-apple-macosx${DEPLOYMENT_TARGET}`;
	const result = await runCappedProcess("/bin/sh", {
		args: [
			buildScriptPath,
			lockPath,
			metadata.swiftcPath,
			metadata.sdkPath,
			sourcePath,
			helperPath,
			target,
			String(APPLE_MAPS_PROTOCOL_VERSION),
		],
		signal,
		timeoutMs: (LOCK_WAIT_SECONDS * 1_000) + BUILD_TIMEOUT_MS,
	});
	if (result.exitCode !== 0) {
		throw new Error(`Apple Maps helper compilation failed. Install current Xcode Command Line Tools with the macOS 26 SDK. ${sanitizeText(result.stderr, 8_000)}`);
	}
	await validateHelperHealth(helperPath, signal);
}

export async function ensureHelperBuilt(signal?: AbortSignal): Promise<string> {
	if (process.platform !== "darwin") throw new Error("Apple Maps is available only on macOS");
	const [source, metadata] = await Promise.all([readFile(sourcePath), discoverToolchain(signal)]);
	const fingerprint = helperFingerprint(source, metadata);
	const root = cacheRoot();
	const helperPath = path.join(root, fingerprint, "apple-maps-helper");
	await mkdir(root, { recursive: true, mode: 0o700 });

	try {
		await validateHelperHealth(helperPath, signal);
		return helperPath;
	} catch {
		if (signal?.aborted) throw new Error("Apple Maps request was cancelled");
		// A missing or invalid cache entry is rebuilt under the exclusive lock.
	}

	await buildHelper(helperPath, metadata, signal);
	return helperPath;
}

export async function invokeAppleMaps(params: AppleMapsParams, signal?: AbortSignal): Promise<HelperEnvelope> {
	const helperPath = await ensureHelperBuilt(signal);
	const request = JSON.stringify({ ...params, protocolVersion: APPLE_MAPS_PROTOCOL_VERSION });
	const result = await runCappedProcess(helperPath, { input: request, signal });
	if (result.exitCode !== 0) {
		const diagnostic = sanitizeText(result.stderr, 2_000);
		throw new Error(`Apple Maps helper exited ${result.exitCode}${diagnostic ? `: ${diagnostic}` : ""}`);
	}
	return parseHelperEnvelope(result.stdout, params.action);
}
