import { homedir } from "node:os";
import { option } from "./settings.ts";
import { isAbsolute, join } from "node:path";

/** File options must not resolve against an untrusted project directory. */
export function configuredPath(extension: string, key: string, fallback = ""): string {
  return expandPath(option<string>(extension, key, fallback));
}

function expandPath(path: string): string {
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  if (path && !isAbsolute(path)) throw new Error("Expected an absolute path or ~/");
  return path;
}

/** Bare executable names use the user's trusted PATH, never a relative path. */
export function executablePath(path: string): string {
  return /[/\\]/.test(path) ? expandPath(path) : path;
}
