import { lstat, opendir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, relative, resolve } from "node:path";
import {
  parse,
  type Redirect,
  type SimpleCommand,
  type Word,
  type WordPart,
} from "@aliou/sh";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { KeychainSigningIdentity, PolicyRule, Protection, ResolvedConfig } from "../config";
import {
  beginPermissionPromptNotification,
  endPermissionPromptNotification,
} from "../../lib/permission-prompt-notifications";
import { emitBlocked } from "../utils/events";
import { expandGlob, hasGlobChars } from "../utils/glob-expander";
import {
  type CompiledPattern,
  compileFilePatterns,
  normalizeFilePath,
} from "../utils/matching";
import { walkCommands, wordToString } from "../utils/shell-utils";
import { pendingWarnings } from "../utils/warnings";

const DEFAULT_BLOCK_MESSAGES: Record<Protection, string> = {
  noAccess:
    "Accessing {file} is not allowed. This file is protected. Ask the user if changes are needed.",
  readOnly:
    "Writing to {file} is not allowed. This file is read-only. Use the read tool to inspect it instead of bash commands like cat or ls.",
  requireConfirmation:
    "Writing to {file} requires your confirmation.",
  none: "",
};

const BLOCKED_TOOLS: Record<Protection, Set<string>> = {
  noAccess: new Set(["read", "write", "edit", "bash", "grep", "find", "ls", "transcribe_file"]),
  readOnly: new Set(["write", "edit", "bash"]),
  requireConfirmation: new Set(["write", "edit", "bash"]),
  none: new Set(),
};

interface CompiledRule {
  id: string;
  protection: Protection;
  patterns: CompiledPattern[];
  allowedPatterns: CompiledPattern[];
  onlyIfExists: boolean;
  blockMessage: string;
  enabled: boolean;
}

async function fileExists(cwd: string, filePath: string): Promise<boolean> {
  try {
    await stat(resolve(cwd, filePath));
    return true;
  } catch {
    return false;
  }
}

function protectionRank(protection: Protection): number {
  switch (protection) {
    case "none":
      return 0;
    case "requireConfirmation":
      return 1;
    case "readOnly":
      return 2;
    case "noAccess":
      return 3;
  }
}

function compileRules(rules: PolicyRule[]): CompiledRule[] {
  const compiled: CompiledRule[] = [];

  for (const rule of rules) {
    const id = rule.id?.trim();
    if (!id) {
      pendingWarnings.push("[guardrails] skipping policy rule without id.");
      continue;
    }

    if (
      rule.protection !== "none" &&
      rule.protection !== "requireConfirmation" &&
      rule.protection !== "readOnly" &&
      rule.protection !== "noAccess"
    ) {
      pendingWarnings.push(
        `[guardrails] skipping policy rule "${id}": invalid protection.`,
      );
      continue;
    }

    const normalizedPatterns = (rule.patterns ?? []).filter(
      (pattern) => pattern.pattern.trim().length > 0,
    );
    if (normalizedPatterns.length === 0) {
      pendingWarnings.push(
        `[guardrails] skipping policy rule "${id}": missing non-empty patterns.`,
      );
      continue;
    }

    const normalizedAllowedPatterns = (rule.allowedPatterns ?? []).filter(
      (pattern) => pattern.pattern.trim().length > 0,
    );

    compiled.push({
      id,
      protection: rule.protection,
      patterns: compileFilePatterns(normalizedPatterns),
      allowedPatterns: compileFilePatterns(normalizedAllowedPatterns),
      onlyIfExists: rule.onlyIfExists ?? true,
      blockMessage:
        rule.blockMessage ?? DEFAULT_BLOCK_MESSAGES[rule.protection] ?? "",
      enabled: rule.enabled ?? true,
    });
  }

  return compiled;
}

function maybePathLike(token: string): boolean {
  return (
    token.includes("/") ||
    token.includes(".") ||
    token.startsWith("~") ||
    token.startsWith("./") ||
    token.startsWith("../")
  );
}

function normalizeTargetForPolicy(filePath: string, cwd: string): string {
  const normalizedInput = normalizeFilePath(filePath);
  const absolute = isAbsolute(normalizedInput)
    ? resolve(normalizedInput)
    : resolve(cwd, normalizedInput);
  const rel = relative(cwd, absolute);

  const candidate =
    rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : absolute;

  return normalizeFilePath(candidate);
}

function matchesAnyPolicyPattern(
  filePath: string,
  rules: CompiledRule[],
): boolean {
  return rules.some(
    (rule) =>
      rule.enabled && rule.patterns.some((pattern) => pattern.test(filePath)),
  );
}

async function expandCandidate(candidate: string): Promise<string[]> {
  if (!hasGlobChars(candidate)) return [candidate];

  const matches = await expandGlob(candidate);
  if (matches.length > 0) return matches;

  return [candidate];
}

const SSH_EXECUTABLE = "ssh";
const TRUSTED_SSH_EXECUTABLE = "/usr/bin/ssh";
const TRUSTED_SSH_EXECUTABLE_PREFIX = "/usr/bin/";
const SSH_OPTIONS_WITH_ARGUMENTS = new Set([
  "B",
  "b",
  "c",
  "D",
  "E",
  "e",
  "F",
  "I",
  "i",
  "J",
  "L",
  "l",
  "m",
  "O",
  "o",
  "P",
  "p",
  "Q",
  "R",
  "S",
  "W",
  "w",
]);
const SSH_COMMAND_OPTIONS = new Set([
  "knownhostscommand",
  "localcommand",
  "proxycommand",
]);
const SSH_PATH_OPTIONS = new Set([
  "certificatefile",
  "controlpath",
  "globalknownhostsfile",
  "identityagent",
  "identityfile",
  "pkcs11provider",
  "revokedhostkeys",
  "securitykeyprovider",
  "userknownhostsfile",
  "xauthlocation",
]);

interface CommandCandidates {
  fileArguments: string[];
  embeddedCommands: string[];
  copySources?: string[];
}

function splitSshConfigOption(option: string): [string, string] | null {
  const match = option.match(/^\s*([^=\s]+)(?:\s*=\s*|\s+)([\s\S]*)$/);
  return match ? [match[1] as string, match[2] as string] : null;
}

function classifySshOptionArgument(
  optionName: string,
  optionArgument: string,
  candidates: CommandCandidates,
): void {
  if (optionName !== "o") {
    candidates.fileArguments.push(optionArgument);
    return;
  }

  const configOption = splitSshConfigOption(optionArgument);
  if (!configOption) {
    candidates.fileArguments.push(optionArgument);
    return;
  }

  const [name, value] = configOption;
  const normalizedName = name.toLowerCase();
  if (SSH_COMMAND_OPTIONS.has(normalizedName)) {
    candidates.embeddedCommands.push(value);
  } else if (SSH_PATH_OPTIONS.has(normalizedName)) {
    candidates.fileArguments.push(value);
  }
}

const SSH_ASKPASS_VARIABLES = new Set(["SSH_ASKPASS", "SSH_ASKPASS_REQUIRE"]);

function splitLeadingAssignments(command: SimpleCommand, source: string): {
  words: readonly Word[];
  assignments: { name: string; value: string }[];
} {
  const assignments = (command.assignments ?? []).map(({ name, value }) => ({
    name,
    value: value ? wordToString(value) : "",
  }));
  const words = command.words ?? [];
  let firstArgument = 0;
  // The shell parser can emit NAME="..." or NAME=$(...) as a leading word
  // rather than an Assignment. Use the unquoted source prefix so an escaped
  // or quoted equals sign cannot make an executable look like an assignment.
  for (const word of words) {
    const prefix = source.slice(word.pos.offset, word.end.offset)
      .match(/^([a-zA-Z_][a-zA-Z0-9_]*)=/);
    if (!prefix) break;
    const name = prefix[1] as string;
    const rendered = wordToString(word);
    if (!rendered.startsWith(`${name}=`)) break;
    assignments.push({ name, value: rendered.slice(name.length + 1) });
    firstArgument++;
  }
  return { words: words.slice(firstArgument), assignments };
}

function sshLocalCandidates({ words, assignments }: ReturnType<typeof splitLeadingAssignments>): CommandCandidates {
  const candidates: CommandCandidates = {
    fileArguments: [],
    embeddedCommands: [],
  };
  for (const { name, value } of assignments) {
    if (name === "SSH_ASKPASS" && value) candidates.fileArguments.push(value);
  }

  let sawDestination = false;
  for (let wordIndex = 1; wordIndex < words.length; wordIndex++) {
    const argument = wordToString(words[wordIndex] as Word);
    if (argument === "--") break;
    if (!argument.startsWith("-") || argument === "-") {
      // OpenSSH can parse another run of local options immediately after the
      // destination. Only the next positional word starts the remote command.
      if (sawDestination) break;
      sawDestination = true;
      continue;
    }

    const optionCluster = argument.slice(1);
    for (let optionIndex = 0; optionIndex < optionCluster.length; optionIndex++) {
      const optionName = optionCluster[optionIndex] as string;
      if (!SSH_OPTIONS_WITH_ARGUMENTS.has(optionName)) continue;

      const attachedArgument = optionCluster.slice(optionIndex + 1);
      const separateArgument = attachedArgument ? undefined : words[++wordIndex];
      const optionArgument =
        attachedArgument ||
        (separateArgument ? wordToString(separateArgument) : "");
      if (optionArgument) {
        classifySshOptionArgument(optionName, optionArgument, candidates);
      }
      break;
    }
  }

  return candidates;
}

type RipgrepOptionValueKind = "metadata" | "pattern" | "file" | "command";

const RIPGREP_LONG_OPTIONS_WITH_VALUES = new Map<
  string,
  RipgrepOptionValueKind
>([
  ["--after-context", "metadata"],
  ["--before-context", "metadata"],
  ["--color", "metadata"],
  ["--colors", "metadata"],
  ["--context", "metadata"],
  ["--context-separator", "metadata"],
  ["--dfa-size-limit", "metadata"],
  ["--encoding", "metadata"],
  ["--engine", "metadata"],
  ["--field-context-separator", "metadata"],
  ["--field-match-separator", "metadata"],
  ["--file", "file"],
  ["--generate", "metadata"],
  ["--glob", "metadata"],
  ["--hostname-bin", "command"],
  ["--hyperlink-format", "metadata"],
  ["--iglob", "metadata"],
  ["--ignore-file", "file"],
  ["--max-columns", "metadata"],
  ["--max-count", "metadata"],
  ["--max-depth", "metadata"],
  ["--max-filesize", "metadata"],
  ["--maxdepth", "metadata"],
  ["--path-separator", "metadata"],
  ["--pre", "command"],
  ["--pre-glob", "metadata"],
  ["--regex-size-limit", "metadata"],
  ["--regexp", "pattern"],
  ["--replace", "metadata"],
  ["--sort", "metadata"],
  ["--sortr", "metadata"],
  ["--threads", "metadata"],
  ["--type", "metadata"],
  ["--type-add", "metadata"],
  ["--type-clear", "metadata"],
  ["--type-not", "metadata"],
]);

const RIPGREP_SHORT_OPTIONS_WITH_VALUES = new Map<
  string,
  RipgrepOptionValueKind
>([
  ["A", "metadata"],
  ["B", "metadata"],
  ["C", "metadata"],
  ["d", "metadata"],
  ["E", "metadata"],
  ["e", "pattern"],
  ["f", "file"],
  ["g", "metadata"],
  ["j", "metadata"],
  ["M", "metadata"],
  ["m", "metadata"],
  ["r", "metadata"],
  ["t", "metadata"],
  ["T", "metadata"],
]);

interface RipgrepOptionValue {
  kind: RipgrepOptionValueKind;
  value: string;
  consumesNextWord: boolean;
}

function parseRipgrepLongOption(
  argument: string,
  nextWord: Word | undefined,
): RipgrepOptionValue | null {
  const separatorIndex = argument.indexOf("=");
  const optionName = separatorIndex === -1
    ? argument
    : argument.slice(0, separatorIndex);
  const kind = RIPGREP_LONG_OPTIONS_WITH_VALUES.get(optionName);
  if (!kind) return null;

  const hasAttachedValue = separatorIndex !== -1;
  return {
    kind,
    value: hasAttachedValue
      ? argument.slice(separatorIndex + 1)
      : nextWord
        ? wordToString(nextWord)
        : "",
    consumesNextWord: !hasAttachedValue && nextWord !== undefined,
  };
}

function parseRipgrepShortOption(
  argument: string,
  nextWord: Word | undefined,
): RipgrepOptionValue | null {
  for (let index = 1; index < argument.length; index++) {
    const kind = RIPGREP_SHORT_OPTIONS_WITH_VALUES.get(
      argument[index] as string,
    );
    if (!kind) continue;

    const attachedValue = argument.slice(index + 1);
    return {
      kind,
      value: attachedValue || (nextWord ? wordToString(nextWord) : ""),
      consumesNextWord: !attachedValue && nextWord !== undefined,
    };
  }

  return null;
}

function addRipgrepOptionValue(
  option: RipgrepOptionValue,
  candidates: CommandCandidates,
): boolean {
  if (option.kind === "file" && option.value) {
    candidates.fileArguments.push(option.value);
  } else if (option.kind === "command" && option.value) {
    candidates.embeddedCommands.push(option.value);
  }

  return option.kind === "pattern" || option.kind === "file";
}

function fdCandidates(words: readonly Word[]): CommandCandidates {
  const candidates: CommandCandidates = {
    fileArguments: [],
    embeddedCommands: [],
  };
  for (let wordIndex = 1; wordIndex < words.length; wordIndex++) {
    const argument = wordToString(words[wordIndex] as Word);

    if (argument === "--exclude") {
      wordIndex++;
      continue;
    }

    if (argument.startsWith("--exclude=")) continue;

    const shortExcludeIndex =
      argument.startsWith("-") && !argument.startsWith("--")
        ? argument.indexOf("E", 1)
        : -1;
    if (shortExcludeIndex !== -1) {
      if (shortExcludeIndex === argument.length - 1) wordIndex++;
      continue;
    }

    candidates.fileArguments.push(argument);
  }

  return candidates;
}

function ripgrepCandidates(words: readonly Word[]): CommandCandidates {
  const candidates: CommandCandidates = {
    fileArguments: [],
    embeddedCommands: [],
  };
  const positionalArguments: string[] = [];
  let optionsEnded = false;
  let patternSuppliedByOption = false;
  let positionalsArePaths = false;

  for (let wordIndex = 1; wordIndex < words.length; wordIndex++) {
    const argument = wordToString(words[wordIndex] as Word);

    if (!optionsEnded && argument === "--") {
      optionsEnded = true;
      continue;
    }

    if (!optionsEnded && argument.startsWith("--")) {
      if (argument === "--files") positionalsArePaths = true;

      const option = parseRipgrepLongOption(argument, words[wordIndex + 1]);
      if (option) {
        const suppliesPattern = addRipgrepOptionValue(option, candidates);
        patternSuppliedByOption ||= suppliesPattern;
        if (option.consumesNextWord) wordIndex++;
      }
      continue;
    }

    if (!optionsEnded && argument.startsWith("-") && argument !== "-") {
      const option = parseRipgrepShortOption(argument, words[wordIndex + 1]);
      if (option) {
        const suppliesPattern = addRipgrepOptionValue(option, candidates);
        patternSuppliedByOption ||= suppliesPattern;
        if (option.consumesNextWord) wordIndex++;
      }
      continue;
    }

    positionalArguments.push(argument);
  }

  const pathStartIndex = patternSuppliedByOption || positionalsArePaths ? 0 : 1;
  candidates.fileArguments.push(...positionalArguments.slice(pathStartIndex));
  return candidates;
}

function staticWord(word: Word): string | undefined {
  const staticPart = (part: WordPart): string | undefined => {
    if (part.type === "Literal" || part.type === "SglQuoted") return part.value;
    if (part.type !== "DblQuoted") return undefined;
    const parts = part.parts.map(staticPart);
    return parts.every((value) => value !== undefined) ? parts.join("") : undefined;
  };
  const parts = word.parts.map(staticPart);
  return parts.every((value) => value !== undefined) ? parts.join("") : undefined;
}

function copyCandidates(words: readonly Word[]): CommandCandidates | undefined {
  const argumentsAfterCommand = words.slice(1).map(staticWord);
  if (argumentsAfterCommand.some((value) => value === undefined)) return undefined;

  const positional: string[] = [];
  let optionsEnded = false;
  for (const argument of argumentsAfterCommand as string[]) {
    if (!optionsEnded && argument === "--") {
      optionsEnded = true;
    } else if (!optionsEnded && /^-[a-zA-Z]+$/.test(argument)) {
      if (!/^-([paRrvnfiLHPc]+)$/.test(argument)) return undefined;
    } else if (!optionsEnded && argument.startsWith("-")) {
      return undefined;
    } else {
      positional.push(argument);
    }
  }
  if (positional.length < 2) return undefined;
  return {
    fileArguments: [positional[positional.length - 1] as string],
    copySources: positional.slice(0, -1),
    embeddedCommands: [],
  };
}

function commandCandidates(command: SimpleCommand, source: string): CommandCandidates {
  const words = command.words ?? [];
  const executable = words[0] ? wordToString(words[0]) : "";
  const leading = splitLeadingAssignments(command, source);
  const effectiveExecutable = leading.words[0];
  if (effectiveExecutable && wordToString(effectiveExecutable) === TRUSTED_SSH_EXECUTABLE) {
    return sshLocalCandidates(leading);
  }
  if (basename(executable) === "fd") return fdCandidates(words);
  if (basename(executable) === "rg") return ripgrepCandidates(words);
  if (["cp", "/bin/cp", "/usr/bin/cp"].includes(executable)) {
    const candidates = copyCandidates(words);
    if (candidates) return candidates;
  }

  return {
    fileArguments: words.slice(1).map(wordToString),
    embeddedCommands: [],
  };
}

function redirectHasFileTarget(redirect: Redirect): boolean {
  return redirect.op !== "<<" && redirect.op !== "<<-" && redirect.op !== "<<<";
}

async function extractBashFileTargets(
  command: string,
  rules: CompiledRule[],
  cwd: string,
): Promise<Map<string, boolean>> {
  const targets = new Map<string, boolean>();

  const maybeAddTarget = async (candidate: string, copySource = false): Promise<void> => {
    if (!candidate || candidate.startsWith("-")) return;

    const expanded = await expandCandidate(candidate);
    for (const file of expanded) {
      const normalized = normalizeTargetForPolicy(file, cwd);
      if (matchesAnyPolicyPattern(normalized, rules)) {
        targets.set(normalized, copySource && (targets.get(normalized) ?? true));
      }
    }
  };

  const addRawTargets = async (source: string): Promise<void> => {
    const tokenRegex = /"([^"]+)"|'([^']+)'|`([^`]+)`|([^\s"'`<>|;&]+)/g;
    for (const match of source.matchAll(tokenRegex)) {
      const token = match[1] ?? match[2] ?? match[3] ?? match[4] ?? "";
      if (!token || token.startsWith("-") || !maybePathLike(token)) continue;
      await maybeAddTarget(token);
    }
  };

  const collectParsedTargets = async (
    source: string,
    nestingDepth = 0,
  ): Promise<void> => {
    if (nestingDepth > 4) {
      await addRawTargets(source);
      return;
    }

    let ast;
    try {
      ast = parse(source).ast;
    } catch {
      await addRawTargets(source);
      return;
    }

    const pending: Promise<void>[] = [];
    walkCommands(ast, (simpleCommand) => {
      const candidates = commandCandidates(simpleCommand, source);
      for (const argument of candidates.fileArguments) {
        pending.push(maybeAddTarget(argument));
      }
      for (const source of candidates.copySources ?? []) {
        pending.push(maybeAddTarget(source, true));
      }
      for (const embeddedCommand of candidates.embeddedCommands) {
        pending.push(collectParsedTargets(embeddedCommand, nestingDepth + 1));
      }

      for (const redirect of simpleCommand.redirects ?? []) {
        if (!redirectHasFileTarget(redirect)) continue;
        pending.push(maybeAddTarget(wordToString(redirect.target)));
      }

      return false;
    });

    await Promise.all(pending);
  };

  await collectParsedTargets(command);
  return targets;
}

const SAFE_SSH_OPTIONS = [
  /^IdentitiesOnly=(?:yes|true)$/i,
  /^BatchMode=(?:yes|true)$/i,
  /^ConnectTimeout=\d+$/i,
  /^StrictHostKeyChecking=accept-new$/i,
  /^PreferredAuthentications=publickey(?:,publickey)*$/i,
];

function isStaticWordPart(part: WordPart): boolean {
  if (part.type === "Literal" || part.type === "SglQuoted") return true;
  if (part.type === "DblQuoted") {
    return part.parts.every(isStaticWordPart);
  }
  return false;
}

function isStaticWord(word: Word): boolean {
  return word.parts.every(isStaticWordPart);
}

function getSshExecutable(command: string, words: string[]): string | null {
  const commandName = words[0] ?? "";
  const executableMatch = command.match(
    /^\s*(ssh|\/usr\/bin\/ssh)(?=\s)/,
  );
  if (!executableMatch || executableMatch[1] !== commandName) return null;

  const baseName = commandName.startsWith(TRUSTED_SSH_EXECUTABLE_PREFIX)
    ? commandName.slice(TRUSTED_SSH_EXECUTABLE_PREFIX.length)
    : commandName;
  return baseName === SSH_EXECUTABLE ? baseName : null;
}

function isInsideSshDirectory(normalizedTarget: string): boolean {
  const sshDirectory = resolve(homedir(), ".ssh");
  const target = resolve(normalizedTarget);
  const relativeTarget = relative(sshDirectory, target);
  return (
    relativeTarget.length > 0 &&
    !relativeTarget.startsWith("..") &&
    !isAbsolute(relativeTarget)
  );
}

function hasShellExpansionSyntax(input: string): boolean {
  return hasGlobChars(input) || /[{}]/.test(input);
}

function isTargetIdentityFile(
  identityFile: string,
  normalizedTarget: string,
  cwd: string,
): boolean {
  return (
    !hasShellExpansionSyntax(identityFile) &&
    normalizeTargetForPolicy(identityFile, cwd) === normalizedTarget
  );
}

function isSafeSshOption(
  option: string,
  normalizedTarget: string,
  cwd: string,
): boolean {
  if (SAFE_SSH_OPTIONS.some((pattern) => pattern.test(option))) return true;

  const configOption = splitSshConfigOption(option);
  if (!configOption) return false;

  const [name, value] = configOption;
  return (
    name.toLowerCase() === "identityfile" &&
    isTargetIdentityFile(value, normalizedTarget, cwd)
  );
}

function hasOnlySafeSshArguments(
  args: Word[],
  normalizedTarget: string,
  cwd: string,
  command: string,
): boolean {
  let sawIdentityFile = false;

  for (let index = 0; index < args.length; index++) {
    const word = args[index] as Word;
    const arg = wordToString(word);
    if (hasShellExpansionSyntax(arg)) return false;

    const identityFile =
      arg === "-i" ? (args[++index] ? wordToString(args[index] as Word) : undefined) :
      arg.startsWith("-i") && arg.length > 2 ? arg.slice(2) :
      undefined;
    if (identityFile !== undefined) {
      if (!isTargetIdentityFile(identityFile, normalizedTarget, cwd)) {
        return false;
      }
      sawIdentityFile = true;
      continue;
    }

    const option =
      arg === "-o" ? (args[++index] ? wordToString(args[index] as Word) : undefined) :
      arg.startsWith("-o") && arg.length > 2 ? arg.slice(2) :
      undefined;
    if (option !== undefined) {
      if (!isSafeSshOption(option, normalizedTarget, cwd)) return false;
      sawIdentityFile ||= option.toLowerCase().startsWith("identityfile");
      continue;
    }

    if (arg.startsWith("-")) return false;
    if (normalizeTargetForPolicy(arg, cwd) === normalizedTarget) return false;
    // Do not extend the private-key exception to options after the host. An
    // option there could otherwise re-use the identity path as a log or config.
    const next = args[index + 1];
    return sawIdentityFile && (!next || !wordToString(next).startsWith("-")) &&
      !command.slice(0, word.end.offset).includes("\\");
  }

  return false;
}

export function isAllowedSshIdentityFileUse(
  command: string,
  normalizedTarget: string,
  cwd: string,
): boolean {
  if (!isInsideSshDirectory(normalizedTarget)) return false;

  try {
    const { ast } = parse(command);
    if (ast.body.length !== 1) return false;

    const statement = ast.body[0];
    if (
      !statement ||
      statement.background ||
      statement.negated ||
      statement.command.type !== "SimpleCommand"
    ) {
      return false;
    }

    const simpleCommand = statement.command;
    if (
      (simpleCommand.assignments?.length ?? 0) > 0 ||
      (simpleCommand.redirects?.length ?? 0) > 0
    ) {
      return false;
    }

    const wordNodes = simpleCommand.words ?? [];
    if (wordNodes.length === 0 || !wordNodes.every(isStaticWord)) return false;

    const words = wordNodes.map(wordToString);
    if (!getSshExecutable(command, words)) return false;

    return hasOnlySafeSshArguments(
      wordNodes.slice(1),
      normalizedTarget,
      cwd,
      command,
    );
  } catch {
    return false;
  }
}

function useTrustedSshExecutable(command: string): string {
  const pinnedFirstCommand = command.replace(
    /^(\s*)(ssh)(?=\s)/,
    `$1${TRUSTED_SSH_EXECUTABLE_PREFIX}$2`,
  );

  try {
    const { ast } = parse(pinnedFirstCommand);
    // Pin direct SSH calls in simple sequences and pipelines, including an
    // SSH_ASKPASS invocation fed over stdin. Do not rewrite functions, shell
    // wrappers, or commands with arbitrary per-command environment overrides.
    const offsets: number[] = [];
    for (const statement of ast.body) {
      if (statement.background || statement.negated) return pinnedFirstCommand;
      const stages = statement.command.type === "Pipeline"
        ? statement.command.commands
        : [statement];
      for (const stage of stages) {
        if (stage.background || stage.negated || stage.command.type !== "SimpleCommand") {
          return pinnedFirstCommand;
        }
        const { words, assignments } = splitLeadingAssignments(stage.command, pinnedFirstCommand);
        const executable = words[0];
        if (!executable) {
          if (assignments.some(({ name }) => !/^[a-z_][a-z0-9_]*$/.test(name) || name === "path")) {
            return pinnedFirstCommand;
          }
          continue;
        }
        const start = executable.pos.offset;
        const end = executable.end.offset;
        // Source spans avoid rewriting quoted text, heredoc bodies, or expansions.
        const literalSsh = pinnedFirstCommand.slice(start, end) === SSH_EXECUTABLE;
        if (assignments.length && (!literalSsh ||
            assignments.some(({ name }) => !SSH_ASKPASS_VARIABLES.has(name)))) {
          return pinnedFirstCommand;
        }
        if (literalSsh) offsets.push(start);
      }
    }

    let pinnedCommand = pinnedFirstCommand;
    for (const offset of offsets.sort((left, right) => right - left)) {
      pinnedCommand = pinnedCommand.slice(0, offset) +
        TRUSTED_SSH_EXECUTABLE_PREFIX + pinnedCommand.slice(offset);
    }
    return pinnedCommand;
  } catch {
    return pinnedFirstCommand;
  }
}

/** Allow key use, never key export, through the system OpenSSL executable. */
export function isAllowedOpenSslKeyUse(
  command: string,
  normalizedTarget: string,
  cwd: string,
): boolean {
  // Keep this exception to one literal command, with no shell expansion or setup.
  if (!/^\s*(?:openssl|\/usr\/bin\/openssl)(?=\s)/.test(command)) return false;
  if (command.includes("\\")) return false;

  try {
    const { ast } = parse(command);
    if (ast.body.length !== 1) return false;
    const statement = ast.body[0];
    if (
      !statement || statement.background || statement.negated ||
      statement.command.type !== "SimpleCommand"
    ) return false;

    const simpleCommand = statement.command;
    if (
      (simpleCommand.assignments?.length ?? 0) > 0 ||
      (simpleCommand.redirects?.length ?? 0) > 0
    ) return false;

    const wordNodes = simpleCommand.words ?? [];
    if (!wordNodes.every(isStaticWord)) return false;
    const [executable, ...args] = wordNodes.map(wordToString);
    if (executable !== "openssl" && executable !== "/usr/bin/openssl") return false;
    if (args.some(hasShellExpansionSyntax)) return false;
    const isKey = (path: string) =>
      normalizeTargetForPolicy(path, cwd) === normalizedTarget;

    if (
      args.length === 5 && args[0] === "pkey" && args[1] === "-in" &&
      args[3] === "-check" && args[4] === "-noout"
    ) return isKey(args[2] as string);

    // Write only the signature, not the key. Extra options and stdin are denied.
    if (
      args.length === 7 && args[0] === "dgst" && args[1] === "-sha256" &&
      args[2] === "-sign" && args[4] === "-out" &&
      isKey(args[3] as string)
    ) {
      return args.slice(5).every((path) =>
        path.length > 0 && !path.startsWith("-") && !isKey(path)
      );
    }
    return false;
  } catch {
    return false;
  }
}

function useTrustedOpenSslExecutable(command: string): string {
  return command.replace(/^(\s*)openssl(?=\s)/, "$1/usr/bin/openssl");
}

const SIGNING_APPLICATIONS = new Set([
  "/usr/bin/pkgbuild", "/usr/bin/productbuild", "/usr/bin/productsign", "/usr/bin/codesign",
]);

/** Allow native signing setup without revealing keys or making them extractable. */
export function isAllowedKeychainSigningUse(
  command: string,
  normalizedTarget: string,
  cwd: string,
  identities: readonly KeychainSigningIdentity[],
): boolean {
  if (!/^\s*(?:security|\/usr\/bin\/security)(?=\s)/.test(command)) return false;
  if (command.includes("\\")) return false;
  try {
    const { ast } = parse(command);
    if (ast.body.length !== 1) return false;
    const statement = ast.body[0];
    if (!statement || statement.background || statement.negated ||
        statement.command.type !== "SimpleCommand") return false;
    const simple = statement.command;
    if ((simple.assignments?.length ?? 0) || (simple.redirects?.length ?? 0)) return false;
    const nodes = simple.words ?? [];
    if (!nodes.every(isStaticWord)) return false;
    // A quoted tilde is literal to the shell, not the configured home directory.
    if (nodes.some((word) => wordToString(word).includes("~") &&
        !(word.parts.length === 1 && word.parts[0]?.type === "Literal" &&
          wordToString(word).startsWith("~/")))) return false;
    const [executable, operation, ...args] = nodes.map(wordToString);
    if (executable !== "security" && executable !== "/usr/bin/security") return false;
    if (args.some(hasShellExpansionSyntax)) return false;
    const normalized = (path: string) => normalizeTargetForPolicy(path, cwd);
    const configured = identities.filter((identity) =>
      [identity.certificate, identity.privateKey].every((path) =>
        typeof path === "string" && path.length > 0 && !hasShellExpansionSyntax(path)
      )
    );
    const loginKeychain = normalized(resolve(homedir(), "Library/Keychains/login.keychain-db"));
    if (operation === "import") {
      const input = args.shift();
      if (!input || input.startsWith("-") || !configured.some((identity) =>
        [identity.certificate, identity.privateKey].some((path) => normalized(path) === normalized(input))
      )) return false;
      let nonExtractable = false;
      let sawKeychain = false;
      const applications = new Set<string>();
      for (let index = 0; index < args.length; index++) {
        const option = args[index];
        if (option === "-x" && !nonExtractable) {
          nonExtractable = true;
        } else if (option === "-k" && !sawKeychain && args[index + 1] &&
                   normalized(args[index + 1] as string) === loginKeychain) {
          sawKeychain = true;
          index++;
        } else if (option === "-T" && args[index + 1] &&
                   SIGNING_APPLICATIONS.has(args[index + 1] as string) &&
                   !applications.has(args[index + 1] as string)) {
          applications.add(args[++index] as string);
        } else {
          return false;
        }
      }
      return nonExtractable && sawKeychain && applications.size > 0 &&
        (normalized(input) === normalizedTarget || applications.has(normalizedTarget));
    }
    if (operation === "add-trusted-cert") {
      const certificate = args.pop();
      if (!certificate || certificate.startsWith("-") ||
          normalized(certificate) !== normalizedTarget || !configured.some((identity) =>
            normalized(identity.certificate) === normalized(certificate)
          )) return false;
      let sawKeychain = false;
      let sawTrustRoot = false;
      const policies = new Set<string>();
      for (let index = 0; index < args.length; index += 2) {
        const option = args[index];
        const value = args[index + 1];
        if (!value) return false;
        if (option === "-r" && value === "trustRoot" && !sawTrustRoot) {
          sawTrustRoot = true;
        } else if (option === "-k" && !sawKeychain && normalized(value) === loginKeychain) {
          sawKeychain = true;
        } else if (option === "-p" && ["pkgSign", "codeSign", "basic"].includes(value) && !policies.has(value)) {
          policies.add(value);
        } else {
          return false;
        }
      }
      // Native identity discovery also evaluates basic X.509 trust. Permit it
      // only alongside a signing policy, never as unrestricted certificate trust.
      return sawKeychain && sawTrustRoot && (policies.has("pkgSign") || policies.has("codeSign"));
    }
    return false;
  } catch {
    return false;
  }
}

function useTrustedSecurityExecutable(command: string): string {
  return command.replace(/^(\s*)security(?=\s)/, "$1/usr/bin/security");
}

function isAllowedLockfileOperation(
  command: string,
  normalizedTarget: string,
  cwd: string,
): boolean {
  try {
    const { ast } = parse(command);
    let sawAllowedTargetUse = false;
    let sawDisallowedTargetUse = false;

    walkCommands(ast, (cmd) => {
      const words = (cmd.words ?? []).map(wordToString);
      const executable = words[0];
      const args = executable === "command" ? words.slice(2) : words.slice(1);
      const commandName = executable === "command" ? words[1] : executable;

      const isDeleteCommand = commandName === "rm" || commandName === "unlink";
      const hasRecursiveFlag = args.some(
        (arg) => /^-[^-]*[rR]/.test(arg) || arg === "--recursive",
      );
      const isGitStageCommand =
        commandName === "git" && (args[0] === "add" || args[0] === "stage");

      for (const redir of cmd.redirects ?? []) {
        const target = normalizeTargetForPolicy(
          wordToString(redir.target),
          cwd,
        );
        if (target === normalizedTarget) sawDisallowedTargetUse = true;
      }

      for (let index = 0; index < args.length; index++) {
        const arg = args[index];
        if (!arg || arg === "--" || arg.startsWith("-")) continue;

        const target = normalizeTargetForPolicy(arg, cwd);
        if (target !== normalizedTarget) continue;

        const isAllowedDelete = isDeleteCommand && !hasRecursiveFlag;
        const isAllowedGitStage = isGitStageCommand && index > 0;
        if (isAllowedDelete || isAllowedGitStage) {
          sawAllowedTargetUse = true;
        } else {
          sawDisallowedTargetUse = true;
        }
      }

      return false;
    });

    return sawAllowedTargetUse && !sawDisallowedTargetUse;
  } catch {
    return false;
  }
}

async function getEffectiveProtection(
  filePath: string,
  compiledRules: CompiledRule[],
  cwd: string,
): Promise<{
  protection: Protection;
  blockMessage: string;
  ruleId: string;
} | null> {
  let bestMatch: {
    protection: Protection;
    blockMessage: string;
    ruleId: string;
    rank: number;
  } | null = null;

  for (const rule of compiledRules) {
    if (!rule.enabled) continue;

    const matched = rule.patterns.some((pattern) => pattern.test(filePath));
    if (!matched) continue;

    const allowed = rule.allowedPatterns.some((pattern) =>
      pattern.test(filePath),
    );
    if (allowed) continue;

    if (rule.onlyIfExists && !(await fileExists(cwd, filePath))) continue;

    const rank = protectionRank(rule.protection);
    if (!bestMatch || rank > bestMatch.rank) {
      bestMatch = {
        protection: rule.protection,
        blockMessage: rule.blockMessage,
        ruleId: rule.id,
        rank,
      };
    }
  }

  if (!bestMatch || bestMatch.protection === "none") return null;

  return {
    protection: bestMatch.protection,
    blockMessage: bestMatch.blockMessage,
    ruleId: bestMatch.ruleId,
  };
}

const SYSTEM_SHASUM = "/usr/bin/shasum";

// A manifest is a standalone, read-only operation, not a general find -exec grant.
// Pin the eligible leaf paths so files added after the policy check cannot join the scan.
async function pinFindSha256Manifest(
  command: string, directories: readonly string[], rules: CompiledRule[], cwd: string,
): Promise<string | undefined> {
  const match = /^\/usr\/bin\/find (\/[A-Za-z0-9._/-]+) -type f -exec \/usr\/bin\/shasum -a 256 \{\} \+$/.exec(command.trim());
  const root = match?.[1];
  if (!root || !Array.isArray(directories) || !directories.includes(root) || resolve(root) !== root) return;

  const covered = (path: string, candidates = rules) =>
    [path, normalizeTargetForPolicy(path, cwd)].some((name) => matchesAnyPolicyPattern(name, candidates));
  // Only the system-dirs readOnly rule on the checksum *program* is inapplicable.
  // A separately protected executable, directory, or input still fails closed.
  if (covered(SYSTEM_SHASUM, rules.filter((r) => r.id !== "system-dirs" || r.protection !== "readOnly")) ||
      covered(root)) return;
  try {
    if (await realpath(root) !== root) return;
    const inputs: string[] = [];
    for await (const entry of await opendir(root)) {
      if (inputs.length >= 256 || !entry.isFile() || /[^A-Za-z0-9._-]/.test(entry.name)) return;
      const file = resolve(root, entry.name);
      if (covered(file)) return;
      const info = await lstat(file);
      if (!info.isFile() || info.nlink !== 1) return;
      inputs.push(file);
    }
    if (!inputs.length) return;
    // Only literal, shell-safe absolute names reach this point. Recheck file type
    // and link count in find; never descend if a leaf is replaced by a directory.
    return `/usr/bin/find -P ${inputs.join(" ")} -maxdepth 0 -type f -links 1 -exec ${SYSTEM_SHASUM} -a 256 {} +`;
  } catch {
    return undefined;
  }
}

function extractPathTarget(input: Record<string, unknown>): string[] {
  const target = String(input.file_path ?? input.path ?? "").trim();
  return target ? [target] : [];
}

export function setupPoliciesHook(pi: ExtensionAPI, config: ResolvedConfig) {
  if (!config.features.policies) return;

  const compiledRules = compileRules(config.policies.rules);
  const opensslKeyUsePatterns = compileFilePatterns(
    config.policies.opensslKeyUsePatterns ?? [],
  );
  const sessionAllowedFiles = new Set<string>();

  return pi.on("tool_call", async (event, ctx) => {
    const toolName = event.toolName;
    let targets = new Map<string, boolean>();

    if (["read", "write", "edit", "grep", "find", "ls"].includes(toolName)) {
      targets = new Map(extractPathTarget(event.input).map((path) => [path, false]));
    } else if (toolName === "transcribe_file") {
      // Match Pi Voice's path handling, including its optional leading @.
      const path = String(event.input.path ?? "").trim().replace(/^@/, "");
      if (path) targets.set(resolve(ctx.cwd, path), false);
    } else if (toolName === "bash") {
      const command = useTrustedSshExecutable(
        String(event.input.command ?? ""),
      );
      event.input.command = command;
      targets = await extractBashFileTargets(command, compiledRules, ctx.cwd);
    } else {
      return;
    }

    for (const [target, isCopySource] of targets) {
      const normalizedTarget = normalizeTargetForPolicy(target, ctx.cwd);

      if (sessionAllowedFiles.has(normalizedTarget)) continue;

      const effective = await getEffectiveProtection(
        normalizedTarget,
        compiledRules,
        ctx.cwd,
      );
      if (!effective) continue;

      const blockedTools = BLOCKED_TOOLS[effective.protection];
      if (!blockedTools.has(toolName)) continue;
      if (toolName === "bash" && isCopySource && effective.protection === "readOnly") continue;

      if (toolName === "bash" && effective.protection === "readOnly" &&
          effective.ruleId === "system-dirs" && normalizedTarget === SYSTEM_SHASUM) {
        const pinned = await pinFindSha256Manifest(
          String(event.input.command ?? ""), config.policies.sha256ManifestDirectories ?? [], compiledRules, ctx.cwd,
        );
        if (pinned) {
          event.input.command = pinned;
          continue;
        }
      }

      if (
        toolName === "bash" &&
        effective.protection === "readOnly" &&
        effective.ruleId === "lock-files" &&
        isAllowedLockfileOperation(
          String(event.input.command ?? ""),
          normalizedTarget,
          ctx.cwd,
        )
      ) {
        continue;
      }

      if (
        toolName === "bash" &&
        effective.protection === "noAccess" &&
        effective.ruleId === "credentials-dirs" &&
        isAllowedSshIdentityFileUse(
          String(event.input.command ?? ""),
          normalizedTarget,
          ctx.cwd,
        )
      ) {
        event.input.command = useTrustedSshExecutable(
          String(event.input.command ?? ""),
        );
        continue;
      }

      if (
        toolName === "bash" &&
        effective.protection === "noAccess" &&
        effective.ruleId === "key-files" &&
        opensslKeyUsePatterns.some((pattern) => pattern.test(normalizedTarget)) &&
        isAllowedOpenSslKeyUse(
          String(event.input.command ?? ""), normalizedTarget, ctx.cwd,
        )
      ) {
        event.input.command = useTrustedOpenSslExecutable(
          String(event.input.command ?? ""),
        );
        continue;
      }

      if (
        toolName === "bash" &&
        ((effective.protection === "noAccess" && effective.ruleId === "key-files") ||
         (effective.protection === "readOnly" && effective.ruleId === "system-dirs")) &&
        isAllowedKeychainSigningUse(
          String(event.input.command ?? ""), normalizedTarget, ctx.cwd,
          config.policies.keychainSigningIdentities ?? [],
        )
      ) {
        event.input.command = useTrustedSecurityExecutable(String(event.input.command ?? ""));
        continue;
      }

      if (effective.protection === "requireConfirmation") {
        if (!ctx.hasUI) {
          const reason = `File operation on ${normalizedTarget} requires confirmation (no UI available).`;
          emitBlocked(pi, {
            feature: "policies",
            toolName,
            input: event.input,
            reason,
          });
          return { block: true, reason };
        }

        const promptId = beginPermissionPromptNotification(pi, ctx);
        const choice = await ctx.ui.select(
          `Confirm File Operation\n${toolName} on protected file: ${normalizedTarget}`,
          ["Allow", "Allow for session", "Deny"],
        ).finally(() => {
          endPermissionPromptNotification(pi, promptId);
        });
        const result: "allow" | "allow-session" | "deny" =
          choice === "Allow" ? "allow" :
          choice === "Allow for session" ? "allow-session" :
          "deny";

        if (result === "allow-session") {
          sessionAllowedFiles.add(normalizedTarget);
        }

        if (result === "deny") {
          emitBlocked(pi, {
            feature: "policies",
            toolName,
            input: event.input,
            reason: "User denied file operation",
            userDenied: true,
          });
          return { block: true, reason: "User denied file operation" };
        }

        // allow (once or session) — continue loop in case other targets need checking
        continue;
      }

      ctx.ui.notify(
        `Blocked ${toolName} on protected file: ${normalizedTarget} (${effective.ruleId})`,
        "warning",
      );

      const reason = effective.blockMessage.replace("{file}", normalizedTarget);

      emitBlocked(pi, {
        feature: "policies",
        toolName,
        input: event.input,
        reason,
      });

      return { block: true, reason };
    }

    return;
  });
}
