// Shared expansion logic for !`command` patterns in SKILL.md files.
// CommonJS so it can be loaded from both ESM (pi patch) and TypeScript (extension).

const { execSync } = require("node:child_process");

const DYNAMIC_CMD_RE = /!`([^`]+)`/g;

/**
 * Check whether text contains any !`command` patterns worth expanding.
 */
function hasDynamicCommands(text) {
  DYNAMIC_CMD_RE.lastIndex = 0;
  return DYNAMIC_CMD_RE.test(text);
}

/**
 * Replace !`command` patterns with their shell output.
 * @param {string} text - Text containing !`command` patterns
 * @param {string} [cwd] - Working directory for command execution
 * @returns {string} Text with commands replaced by their output
 */
function expandDynamicCommands(text, cwd) {
  // Reset lastIndex since we test + replace with the same global regex
  DYNAMIC_CMD_RE.lastIndex = 0;
  return text.replace(DYNAMIC_CMD_RE, (_, cmd) => {
    try {
      return execSync(cmd, {
        encoding: "utf-8",
        timeout: 30000,
        cwd,
        stdio: ["pipe", "pipe", "pipe"],
      }).replace(/^\n+|\n+$/g, "");
    } catch (e) {
      const msg = e.stderr?.trim() || e.message || String(e);
      return `[error running "${cmd}": ${msg}]`;
    }
  });
}

function dynamicCommands(text) {
  DYNAMIC_CMD_RE.lastIndex = 0;
  return Array.from(text.matchAll(DYNAMIC_CMD_RE), match => match[1]);
}

module.exports = { hasDynamicCommands, expandDynamicCommands, dynamicCommands };
