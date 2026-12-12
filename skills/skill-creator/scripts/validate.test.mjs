import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { validateSkill } from "./validate.mjs";

const valid = "---\nname: sample-skill\ndescription: >-\n  Extract sample data.\n  Use for sample exports.\n---\n\n# Sample\nRead the input.\n";

async function withFixture(content, run, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), "pi-skill-validator-"));
  const dir = join(root, "sample-skill");
  mkdirSync(dir);
  try {
    if (content !== null) writeFileSync(join(dir, "SKILL.md"), content);
    for (const [name, text] of Object.entries(extra)) writeFileSync(join(dir, name), text);
    await run(dir);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("valid folded YAML, optional metadata, and CRLF/BOM use the real Pi loader", async () => {
  const content = valid.replace(
    "description:",
    "metadata:\n  purpose: fixture\ndisable-model-invocation: true\ndescription:",
  );
  await withFixture("\uFEFF" + content.replaceAll("\n", "\r\n"), async (dir) => {
    const result = await validateSkill(dir);
    assert.deepEqual(result.errors, []);
    assert.equal(result.skill.name, "sample-skill");
    assert.equal(result.skill.description, "Extract sample data. Use for sample exports.");
    assert.equal(result.skill.disableModelInvocation, true);
  });
});

const invalidCases = [
  ["missing file", null, /Cannot read/],
  ["missing frontmatter", "# Sample", /frontmatter/],
  ["wrong delimiter", valid.replace("---", "----"), /delimiter/],
  ["missing name", valid.replace("name: sample-skill\n", ""), /explicit.*name/],
  ["folder mismatch", valid.replace("name: sample-skill", "name: other"), /match the skill folder/],
  ["invalid name", valid.replace("sample-skill", "Sample_Skill"), /name contains invalid characters/],
  ["missing description", "---\nname: sample-skill\n---\nBody", /description is required/],
  ["oversize description", `---\nname: sample-skill\ndescription: ${"x".repeat(1025)}\n---\nBody`, /description exceeds/],
  ["duplicate YAML key", valid.replace("name: sample-skill", "name: sample-skill\nname: other"), /Invalid YAML/],
  ["YAML list", "---\n- sample-skill\n---\nBody", /YAML mapping/],
  ["empty body", "---\nname: sample-skill\ndescription: Sample\n---\n", /instructions after/],
  ["quoted invocation flag", valid.replace("name: sample-skill", 'name: sample-skill\ndisable-model-invocation: "false"'), /YAML boolean/],
];
for (const [name, content, expected] of invalidCases) {
  test(name, async () => {
    await withFixture(content, async (dir) => {
      const { errors } = await validateSkill(dir);
      assert.match(errors.join("\n"), expected);
    });
  });
}

test("a parsed but ignored SKILL.md is not reported as loaded", async () => {
  await withFixture(valid, async (dir) => {
    const { errors } = await validateSkill(dir);
    assert.match(errors.join("\n"), /Pi did not load/);
  }, { ".ignore": "SKILL.md\n" });
});

test("CLI rejects relative Pi paths and modules without the required exports", async () => {
  const script = fileURLToPath(new URL("./validate.mjs", import.meta.url));
  await withFixture(valid, async (dir) => {
    for (const [entry, expected] of [
      ["./api.mjs", /must be an absolute path/],
      [join(dir, "api.mjs"), /parseFrontmatter and loadSkillsFromDir/],
    ]) {
      const result = spawnSync(process.execPath, [script, dir], {
        env: { ...process.env, PI_SKILL_VALIDATOR_API: entry },
        encoding: "utf8",
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, expected);
    }
  }, { "api.mjs": "export {};\n" });
});

test("CLI distinguishes successful validation, invalid skills, and bad usage", async () => {
  const script = fileURLToPath(new URL("./validate.mjs", import.meta.url));
  await withFixture(valid, async (dir) => {
    const good = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /PASS:/);
    writeFileSync(join(dir, "SKILL.md"), "# No frontmatter");
    const link = join(dir, "validate-link.mjs");
    symlinkSync(script, link);
    const bad = spawnSync(process.execPath, [link, dir], { encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /FAIL:/);
  });
  const usage = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(usage.status, 2);
});
