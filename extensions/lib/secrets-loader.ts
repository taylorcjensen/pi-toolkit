import { existsSync, readFileSync } from "node:fs";
import { configuredPath } from "./security-path.ts";

let cached: Record<string, string> = {};
let loaded = false;

export function loadSecrets(): Record<string, string> {
  const path = configuredPath("secrets-inject", "file");
  const next: Record<string, string> = {};

  if (path && existsSync(path)) {
    const content = readFileSync(path, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      // Match: export KEY="value" | export KEY='value' | export KEY=value
      const match = trimmed.match(/^export\s+([A-Z_][A-Z0-9_]*)=(.*)$/);
      if (!match) continue;

      let value = match[2];
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (value.length === 0) continue;
      next[match[1]] = value;
    }
  }

  cached = next;
  loaded = true;
  return cached;
}

export function getSecrets(): Record<string, string> {
  if (!loaded) loadSecrets();
  return cached;
}

export function getSecretNames(): string[] {
  return Object.keys(getSecrets()).sort();
}
