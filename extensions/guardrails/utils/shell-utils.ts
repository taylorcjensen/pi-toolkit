/**
 * Shared shell AST helpers used by guardrails hooks.
 *
 * Each hook imports `parse` from `@aliou/sh` directly and uses these
 * for common AST operations.
 */

import { parse } from "@aliou/sh";
import type {
  ArithExpr,
  Assignment,
  Command,
  ParamExp,
  Program,
  Redirect,
  SimpleCommand,
  Statement,
  TestExpr,
  Word,
  WordPart,
} from "@aliou/sh";

/**
 * Resolve a Word node to its literal string value.
 * Concatenates Literal, SglQuoted, and simple DblQuoted parts.
 * For parts containing parameter expansions, command substitutions, etc.,
 * includes the raw text representation (e.g. `$VAR`).
 */
export function wordToString(word: Word): string {
  return word.parts.map(partToString).join("");
}

type LegacyOrModernParamExp = Extract<WordPart, { type: "ParamExp" }> & {
  excl?: boolean;
  length?: boolean;
  index?: Word;
  slice?: { offset: Word; length?: Word };
  replace?: {
    all?: boolean;
    prefix?: boolean;
    suffix?: boolean;
    orig: Word;
    with?: Word;
  };
  exp?: { op: string; word?: Word };
  op?: string;
  value?: Word;
};

type ArithmeticExpression =
  | { type: "ArithLit"; value: string }
  | LegacyOrModernParamExp
  | {
      type: "BinaryArithm";
      op: string;
      x: ArithmeticExpression;
      y: ArithmeticExpression;
    }
  | {
      type: "UnaryArithm";
      op: string;
      post?: boolean;
      x: ArithmeticExpression;
    }
  | { type: "ParenArithm"; x: ArithmeticExpression };

type ExtendedWordPart =
  | WordPart
  | { type: "BraceExp"; elems: Word[]; sequence?: boolean }
  | { type: "ExtGlob"; op: string; pattern: string };

function parameterExpansionToString(part: LegacyOrModernParamExp): string {
  if (part.short) return `$${part.param.value}`;

  let body = `${part.excl ? "!" : ""}${part.length ? "#" : ""}${part.param.value}`;
  if (part.index) body += `[${wordToString(part.index)}]`;

  if (part.slice) {
    body += `:${wordToString(part.slice.offset)}`;
    if (part.slice.length) body += `:${wordToString(part.slice.length)}`;
  } else if (part.replace) {
    const scope = part.replace.all
      ? "//"
      : part.replace.prefix
        ? "/#"
        : part.replace.suffix
          ? "/%"
          : "/";
    body += `${scope}${wordToString(part.replace.orig)}`;
    if (part.replace.with) body += `/${wordToString(part.replace.with)}`;
  } else if (part.exp) {
    body += `${part.exp.op}${part.exp.word ? wordToString(part.exp.word) : ""}`;
  } else if (part.op) {
    body += `${part.op}${part.value ? wordToString(part.value) : ""}`;
  }

  return `\${${body}}`;
}

function arithmeticExpressionToString(expression: ArithmeticExpression): string {
  switch (expression.type) {
    case "ArithLit":
      return expression.value;
    case "ParamExp":
      return parameterExpansionToString(expression);
    case "BinaryArithm":
      return `${arithmeticExpressionToString(expression.x)}${expression.op}${arithmeticExpressionToString(expression.y)}`;
    case "UnaryArithm": {
      const operand = arithmeticExpressionToString(expression.x);
      return expression.post
        ? `${operand}${expression.op}`
        : `${expression.op}${operand}`;
    }
    case "ParenArithm":
      return `(${arithmeticExpressionToString(expression.x)})`;
    default:
      throw new Error("Unsupported shell arithmetic expression");
  }
}

function partToString(part: ExtendedWordPart): string {
  switch (part.type) {
    case "Literal":
      return part.value;
    case "SglQuoted":
      return part.value;
    case "DblQuoted":
      return part.parts.map(partToString).join("");
    case "ParamExp":
      return parameterExpansionToString(part as LegacyOrModernParamExp);
    case "CmdSubst":
      return "$(...)";
    case "ArithExp":
      return "expr" in part
        ? `$((${part.expr}))`
        : `$((${arithmeticExpressionToString(part.x as ArithmeticExpression)}))`;
    case "ProcSubst":
      return `${part.op}(...)`;
    case "BraceExp":
      return `{${part.elems.map(wordToString).join(part.sequence ? ".." : ",")}}`;
    case "ExtGlob":
      return `${part.op}${part.pattern})`;
    default:
      throw new Error("Unsupported shell word part");
  }
}

/**
 * Walk the AST and call `callback` for every SimpleCommand found at any
 * nesting depth. Returns early if callback returns `true`.
 */
export function walkCommands(
  node: Program,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): void {
  for (const stmt of node.body) {
    if (walkStatement(stmt, callback)) return;
  }
}

function walkStatement(
  stmt: Statement,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  return walkCommand(stmt.command, callback);
}

function walkStatements(
  stmts: Statement[],
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  for (const stmt of stmts) {
    if (walkStatement(stmt, callback)) return true;
  }
  return false;
}

function walkWord(
  word: Word,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  for (const part of word.parts) {
    if (walkWordPart(part, callback)) return true;
  }
  return false;
}

function walkWords(
  words: readonly Word[] | undefined,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  for (const word of words ?? []) {
    if (walkWord(word, callback)) return true;
  }
  return false;
}

function walkParamExpansion(
  expansion: ParamExp,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  return (
    (expansion.index ? walkWord(expansion.index, callback) : false) ||
    (expansion.slice
      ? walkWord(expansion.slice.offset, callback) ||
        (expansion.slice.length
          ? walkWord(expansion.slice.length, callback)
          : false)
      : false) ||
    (expansion.replace
      ? walkWord(expansion.replace.orig, callback) ||
        (expansion.replace.with
          ? walkWord(expansion.replace.with, callback)
          : false)
      : false) ||
    (expansion.exp?.word ? walkWord(expansion.exp.word, callback) : false)
  );
}

function walkArithmeticExpression(
  expression: ArithExpr,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  switch (expression.type) {
    case "ArithLit":
      return false;
    case "ParamExp":
      return walkParamExpansion(expression, callback);
    case "BinaryArithm":
      return (
        walkArithmeticExpression(expression.x, callback) ||
        walkArithmeticExpression(expression.y, callback)
      );
    case "UnaryArithm":
    case "ParenArithm":
      return walkArithmeticExpression(expression.x, callback);
  }
}

function walkEmbeddedShellSyntax(
  value: string,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  if (!/[\$<>]\(/.test(value)) return false;
  try {
    return walkStatements(parse(value).ast.body, callback);
  } catch {
    return false;
  }
}

function walkWordPart(
  part: WordPart,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  switch (part.type) {
    case "DblQuoted":
      for (const nestedPart of part.parts) {
        if (walkWordPart(nestedPart, callback)) return true;
      }
      return false;
    case "ParamExp":
      return walkParamExpansion(part, callback);
    case "CmdSubst":
    case "ProcSubst":
      return walkStatements(part.stmts, callback);
    case "ArithExp":
      return walkArithmeticExpression(part.x, callback);
    case "BraceExp":
      return walkWords(part.elems, callback);
    case "Literal":
      return walkEmbeddedShellSyntax(part.value, callback);
    case "SglQuoted":
    case "ExtGlob":
      return false;
  }
}

function walkAssignments(
  assignments: readonly Assignment[] | undefined,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  for (const assignment of assignments ?? []) {
    if (assignment.value && walkWord(assignment.value, callback)) return true;
    for (const element of assignment.array?.elems ?? []) {
      if (element.index && walkWord(element.index, callback)) return true;
      if (element.value && walkWord(element.value, callback)) return true;
    }
  }
  return false;
}

function heredocDelimiterDisablesExpansion(redirect: Redirect): boolean {
  if (!redirect.heredoc) return false;

  const sourceLength = redirect.target.end.offset - redirect.target.pos.offset;
  const renderedLength = wordToString(redirect.target).length;
  const hasEscapedLiteral =
    redirect.target.parts.every((part) => part.type === "Literal") &&
    sourceLength > renderedLength;
  return (
    hasEscapedLiteral ||
    redirect.target.parts.some(
      (part) => part.type === "SglQuoted" || part.type === "DblQuoted",
    )
  );
}

function walkRedirects(
  redirects: readonly Redirect[] | undefined,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  for (const redirect of redirects ?? []) {
    if (walkWord(redirect.target, callback)) return true;
    if (
      redirect.heredoc &&
      !heredocDelimiterDisablesExpansion(redirect) &&
      walkWord(redirect.heredoc, callback)
    ) {
      return true;
    }
  }
  return false;
}

function walkTestExpression(
  expression: TestExpr,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  switch (expression.type) {
    case "Word":
      return walkWord(expression, callback);
    case "BinaryTest":
      return (
        walkTestExpression(expression.x, callback) ||
        walkTestExpression(expression.y, callback)
      );
    case "UnaryTest":
    case "ParenTest":
      return walkTestExpression(expression.x, callback);
  }
}

function walkCommand(
  cmd: Command,
  callback: (cmd: SimpleCommand) => boolean | undefined,
): boolean {
  switch (cmd.type) {
    case "SimpleCommand":
      return (
        callback(cmd) === true ||
        walkWords(cmd.words, callback) ||
        walkAssignments(cmd.assignments, callback) ||
        walkRedirects(cmd.redirects, callback)
      );

    case "Pipeline":
      return walkStatements(cmd.commands, callback);

    case "Logical":
      return (
        walkStatement(cmd.left, callback) || walkStatement(cmd.right, callback)
      );

    case "Subshell":
    case "Block":
    case "FunctionDecl":
      return walkStatements(cmd.body, callback);

    case "IfClause":
      return (
        walkStatements(cmd.cond, callback) ||
        walkStatements(cmd.then, callback) ||
        (cmd.else ? walkStatements(cmd.else, callback) : false)
      );

    case "ForClause":
    case "SelectClause":
      return walkWords(cmd.items, callback) || walkStatements(cmd.body, callback);

    case "WhileClause":
      return (
        walkStatements(cmd.cond, callback) ||
        walkStatements(cmd.body, callback)
      );

    case "CaseClause":
      if (walkWord(cmd.word, callback)) return true;
      for (const item of cmd.items) {
        if (
          walkWords(item.patterns, callback) ||
          walkStatements(item.body, callback)
        ) {
          return true;
        }
      }
      return false;

    case "TimeClause":
      return walkStatement(cmd.command, callback);

    case "CoprocClause":
      return walkStatement(cmd.body, callback);

    case "TestClause":
      return walkTestExpression(cmd.x, callback);

    case "ArithCmd":
      return cmd.x ? walkArithmeticExpression(cmd.x, callback) : false;

    case "DeclClause":
      return (
        walkWords(cmd.args, callback) ||
        walkAssignments(cmd.assigns, callback) ||
        walkRedirects(cmd.redirects, callback)
      );

    case "LetClause":
      return walkWords(cmd.exprs, callback) || walkRedirects(cmd.redirects, callback);

    case "CStyleLoop":
      return (
        (cmd.init ? walkArithmeticExpression(cmd.init, callback) : false) ||
        (cmd.cond ? walkArithmeticExpression(cmd.cond, callback) : false) ||
        (cmd.post ? walkArithmeticExpression(cmd.post, callback) : false) ||
        walkStatements(cmd.body, callback)
      );
  }
}
