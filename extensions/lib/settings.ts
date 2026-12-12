import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

type Settings = Record<string, Record<string, unknown>>;
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

// CLI helpers and Pi share the same file. Never look in a project directory.
function readOptions(): Settings {
  const explicit = process.env.PI_TOOLKIT_CONFIG;
  const agent = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
  const file = explicit || join(agent, "pi-toolkit.json");
  if (!isAbsolute(file)) throw new Error("Use absolute Pi Toolkit configuration paths");
  let data: string;
  try {
    data = readFileSync(file, "utf8");
  } catch (error) {
    if (!explicit && (error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error("Cannot read Pi Toolkit configuration: " + file);
  }
  let config: unknown;
  try {
    config = JSON.parse(data);
  } catch {
    // A JSON.parse diagnostic may contain text from a private file.
    throw new Error("Invalid JSON in " + file);
  }
  if (record(config) && !Object.hasOwn(config, "options")) return {};
  if (!record(config) || !record(config.options) || !Object.values(config.options).every(record)) {
    throw new Error("Expected an options object with a section per extension in " + file);
  }
  return config.options as Settings;
}

const options = readOptions();

function lookup(name: string, key: string): unknown {
  if (!Object.hasOwn(options, name)) return undefined;
  const section = options[name];
  return section && Object.hasOwn(section, key) ? section[key] : undefined;
}

export function option<T extends string | boolean | number>(name: string, key: string, fallback: T): T {
  const value = lookup(name, key);
  if (value === undefined) return fallback;
  if (typeof value !== typeof fallback || (typeof value === "number" && !Number.isFinite(value))) {
    throw new Error(`Expected ${typeof fallback} for options.${name}.${key}`);
  }
  return value as T;
}

export function strings(name: string, key: string, fallback: string[]): string[] {
  const value = lookup(name, key);
  if (value === undefined) return [...fallback];
  if (!Array.isArray(value) || !value.every(item => typeof item === "string")) {
    throw new Error(`Expected a string array for options.${name}.${key}`);
  }
  return [...value];
}
