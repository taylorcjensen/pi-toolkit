#!/usr/bin/env node
// Local Pi skill validation. Does not execute skill instructions or resources.
import { readFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function validateSkill(directory) {
  const dir = resolve(directory);
  const filePath = join(dir, "SKILL.md");
  const errors = [];
  const result = { filePath, errors };
  let raw;
  try {
    raw = readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  } catch (error) {
    errors.push(`Cannot read SKILL.md: ${error.message}`);
    return result;
  }

  const lines = raw.split("\n");
  if (lines[0] !== "---" || !lines.slice(1).includes("---")) {
    errors.push("Start with YAML frontmatter enclosed by exact --- delimiter lines.");
    return result;
  }

  let api;
  try {
    const entry = process.env.PI_SKILL_VALIDATOR_API;
    if (entry && !isAbsolute(entry)) throw new Error("PI_SKILL_VALIDATOR_API must be an absolute path.");
    api = entry ? await import(pathToFileURL(entry).href) : await import("@earendil-works/pi-coding-agent");
    if (typeof api.parseFrontmatter !== "function" || typeof api.loadSkillsFromDir !== "function") {
      throw new Error("Expected the parseFrontmatter and loadSkillsFromDir exports.");
    }
  } catch (error) {
    throw new Error(
      `Cannot load @earendil-works/pi-coding-agent. Set PI_SKILL_VALIDATOR_API to the absolute ` +
      `JavaScript entry path of a trusted Pi installation. ${error.message}`,
    );
  }

  let frontmatter;
  let body;
  try {
    ({ frontmatter, body } = api.parseFrontmatter(raw));
  } catch (error) {
    errors.push(`Invalid YAML: ${error.message}`);
    return result;
  }
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    errors.push("Frontmatter must be a YAML mapping.");
    return result;
  }

  if (typeof frontmatter.name !== "string" || !frontmatter.name.trim()) {
    errors.push("Declare an explicit, nonempty string name.");
  } else if (frontmatter.name !== basename(dir)) {
    errors.push(`Name must match the skill folder: ${basename(dir)}.`);
  }
  if (!body.trim()) errors.push("Write instructions after the frontmatter.");
  if (
    Object.hasOwn(frontmatter, "disable-model-invocation") &&
    typeof frontmatter["disable-model-invocation"] !== "boolean"
  ) {
    errors.push("disable-model-invocation must be a YAML boolean, not a quoted string.");
  }

  const loaded = api.loadSkillsFromDir({ dir, source: "path" });
  for (const diagnostic of loaded.diagnostics) errors.push(diagnostic.message);
  result.skill = loaded.skills.find((skill) => resolve(skill.filePath) === filePath);
  if (!result.skill) errors.push("Pi did not load this SKILL.md.");
  return result;
}

async function main(args) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log("Usage: node validate.mjs /path/to/skill-directory");
    console.log("Checks structure with the installed Pi parser/loader; no model calls or execution.");
    return;
  }
  if (args.length !== 1 || args[0].startsWith("-")) {
    console.error("Usage: node validate.mjs /path/to/skill-directory");
    process.exitCode = 2;
    return;
  }
  try {
    const { filePath, errors } = await validateSkill(args[0]);
    if (errors.length) {
      console.error(`FAIL: ${filePath}`);
      for (const error of errors) console.error(`- ${error}`);
      process.exitCode = 1;
      return;
    }
    console.log(`PASS: ${filePath}`);
    console.log("Structural checks only; linked resources, routing, and task behavior are not tested.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}
