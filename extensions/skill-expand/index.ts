/**
 * Dynamic skill content expansion.
 *
 * Processes !`command` patterns in three places:
 * 1. User prompts — via the `input` event hook (before agent processing)
 * 2. /skill:name and /template content — via the `input` event hook before pi expands them
 * 3. SKILL.md files read by the model — via the `tool_result` hook
 */
import { option } from "../lib/settings.ts";
import type { ExtensionAPI, ExtensionContext, SlashCommandInfo } from "@earendil-works/pi-coding-agent";
import type { TextContent } from "@earendil-works/pi-ai";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";

// @ts-ignore — CJS module, no type declarations
import { hasDynamicCommands, expandDynamicCommands, dynamicCommands } from "./expand.cjs";

// These commands run outside Pi's Bash hooks. Never infer permission from a read.
async function expand(ctx: ExtensionContext, text: string, cwd: string): Promise<string> {
  if (!option("skill-expand", "allowUnattended", false)) {
    const message = JSON.stringify({ cwd, commands: dynamicCommands(text) }, null, 2)
      .replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
    if (!ctx.hasUI || await ctx.ui.confirm("Run shell commands outside Pi's Bash hooks?", message) !== true) {
      return text;
    }
  }
  return expandDynamicCommands(text, cwd);
}

export default function (pi: ExtensionAPI) {
  // Expand !`command` in user prompts and command-backed prompt/skill content before the agent sees it.
  pi.on("input", async (event, ctx) => {
    if (!event.text) return;

    const commandExpansion = await expandSlashCommandContent(event.text, pi.getCommands(), ctx);
    if (commandExpansion !== undefined) return { action: "transform" as const, text: commandExpansion };

    if (!hasDynamicCommands(event.text)) return;
    const expanded = await expand(ctx, event.text, ctx.cwd);
    return { action: "transform" as const, text: expanded };
  });

  // Expand !`command` when the model reads a SKILL.md file
  pi.on("tool_result", async (event, ctx) => {
    if (event.toolName !== "read" || event.isError) return;

    const path = event.input.path as string | undefined;
    if (!path?.endsWith("SKILL.md")) return;

    // Find the first text content block
    const textBlock = event.content?.find(
      (b) => b.type === "text"
    ) as TextContent | undefined;
    if (!textBlock?.text || !hasDynamicCommands(textBlock.text)) return;

    // Expand commands with skill directory as cwd
    const cwd = dirname(path);
    const expanded = await expand(ctx, textBlock.text, cwd);

    // Return modified content — this gets stored in the session
    return {
      content: event.content.map((b) =>
        b === textBlock ? { ...b, text: expanded } as TextContent : b
      ),
    };
  });
}

async function expandSlashCommandContent(
  text: string,
  commands: SlashCommandInfo[],
  ctx: ExtensionContext
): Promise<string | undefined> {
  if (!text.startsWith("/")) return;

  const { commandName, args } = parseSlashInvocation(text);
  const command = commands.find((candidate) => candidate.name === commandName);
  if (!command) return;

  if (command.source === "prompt") {
    return expandPromptTemplate(command, args, ctx);
  }

  if (command.source === "skill") {
    return expandSkillCommand(command, args, ctx);
  }
}

function parseSlashInvocation(text: string): { commandName: string; args: string } {
  const spaceIndex = text.indexOf(" ");
  if (spaceIndex === -1) return { commandName: text.slice(1), args: "" };
  return {
    commandName: text.slice(1, spaceIndex),
    args: text.slice(spaceIndex + 1),
  };
}

async function expandPromptTemplate(
  command: SlashCommandInfo,
  argsString: string,
  ctx: ExtensionContext
): Promise<string | undefined> {
  const templateContent = readBody(command.sourceInfo.path);
  if (!templateContent) return;

  const expandedArgs = substituteArgs(templateContent, parseCommandArgs(argsString));
  if (!hasDynamicCommands(expandedArgs)) return;

  return expand(ctx, expandedArgs, ctx.cwd);
}

async function expandSkillCommand(
  command: SlashCommandInfo,
  args: string,
  ctx: ExtensionContext
): Promise<string | undefined> {
  const skillBody = readBody(command.sourceInfo.path)?.trim();
  if (!skillBody || !hasDynamicCommands(skillBody)) return;

  const skillCwd = command.sourceInfo.baseDir ?? dirname(command.sourceInfo.path);
  const expandedBody = await expand(ctx, skillBody, skillCwd);
  const expandedArgs = hasDynamicCommands(args)
    ? (await expand(ctx, args, ctx.cwd)).trim()
    : args.trim();

  const skillName = command.name.replace(/^skill:/, "");
  const skillBlock = `<skill name="${skillName}" location="${command.sourceInfo.path}">\nReferences are relative to ${skillCwd}.\n\n${expandedBody}\n</skill>`;
  return expandedArgs ? `${skillBlock}\n\n${expandedArgs}` : skillBlock;
}

function readBody(path: string): string | undefined {
  try {
    return stripFrontmatter(readFileSync(path, "utf-8"));
  } catch {
    return;
  }
}

function stripFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

function parseCommandArgs(argsString: string): string[] {
  const args: string[] = [];
  let current = "";
  let inQuote: string | null = null;

  for (const char of argsString) {
    if (inQuote) {
      if (char === inQuote) {
        inQuote = null;
      } else {
        current += char;
      }
    } else if (char === '"' || char === "'") {
      inQuote = char;
    } else if (char === " " || char === "\t") {
      if (current) {
        args.push(current);
        current = "";
      }
    } else {
      current += char;
    }
  }

  if (current) args.push(current);
  return args;
}

function substituteArgs(content: string, args: string[]): string {
  let result = content;

  result = result.replace(/\$(\d+)/g, (_, num: string) => {
    const index = Number.parseInt(num, 10) - 1;
    return args[index] ?? "";
  });

  result = result.replace(/\$\{@:(\d+)(?::(\d+))?\}/g, (_, startStr: string, lengthStr: string | undefined) => {
    const start = Math.max(Number.parseInt(startStr, 10) - 1, 0);
    if (lengthStr) {
      const length = Number.parseInt(lengthStr, 10);
      return args.slice(start, start + length).join(" ");
    }
    return args.slice(start).join(" ");
  });

  const allArgs = args.join(" ");
  return result
    .replace(/\$ARGUMENTS/g, allArgs)
    .replace(/\$@/g, allArgs);
}
