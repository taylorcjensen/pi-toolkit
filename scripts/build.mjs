// Assemble separate Pi packages from the Git index. Never collect ignored or untracked files.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024 });
const index = new Map();
for (const row of git('ls-files', '-sz').toString().split('\0').filter(Boolean)) {
  const [fields, path] = row.split('\t');
  const [mode, hash, stage] = fields.split(' ');
  if (!['100644', '100755'].includes(mode) || stage !== '0' || !path || /[\r\n]/.test(path)) {
    throw Error(`Unexpected Git entry: ${path}`);
  }
  index.set(path, { mode, hash });
}
function source(path) {
  if (!index.has(path)) throw Error(`Missing staged file: ${path}`);
  return git('cat-file', 'blob', index.get(path).hash);
}
const catalog = JSON.parse(source('packages.json'));
const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(catalog);
const repository = 'https://github.com/taylorcjensen/pi-toolkit';
const peers = Object.fromEntries(['pi-coding-agent', 'pi-ai', 'pi-tui', 'pi-agent-core'].map(name => [`@earendil-works/${name}`, '*']));
peers.typebox = '*';
mkdirSync(join(root, 'dist'), { recursive: true });
const dir = mkdtempSync(join(root, 'dist/build-'));
for (const id of ids) {
  if (!/^[a-z0-9-]+$/.test(id) || !Object.hasOwn(catalog, id)) throw Error(`Unknown package ${id}`);
  const item = catalog[id];
  const name = `@taylorcjensen/pi-${id.replace(/^pi-/, '')}`;
  const dest = join(dir, id);
  const entry = item.entry && `extensions/${item.entry}`;
  const files = new Set();
  for (const spec of [entry, ...(item.files || [])].filter(Boolean)) {
    const matches = spec.endsWith('/') ? [...index.keys()].filter(p => p.startsWith(spec)) : [spec];
    if (!matches.length) throw Error(`Empty file group ${spec}`);
    for (const path of matches) {
      if (!/^(extensions|skills|bin|notices)\//.test(path) || !index.has(path)) throw Error(`Invalid file: ${path}`);
      files.add(path);
    }
  }
  const pkg = {
    name, version: item.version, description: item.description, license: item.license || 'MIT', type: 'module',
    repository: { type: 'git', url: `git+${repository}.git` }, homepage: `${repository}#readme`,
    bugs: { url: `${repository}/issues` }, keywords: ['pi-package', item.entry ? 'pi-extension' : 'pi-skills', 'pi-toolkit', id],
    engines: { node: item.node || '>=22.19.0' }, publishConfig: { access: 'public' },
    files: [...files].sort(), pi: entry ? { extensions: [`./${entry}`] } : { skills: ['./skills'] },
    ...(entry && { peerDependencies: peers, peerDependenciesMeta: Object.fromEntries(Object.keys(peers).map(p => [p, { optional: true }])) }),
    ...(item.dependencies && { dependencies: item.dependencies }),
  };
  for (const path of files) {
    const target = resolve(dest, path);
    if (!target.startsWith(dest + '/') || existsSync(target)) throw Error(`Unsafe package path: ${path}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source(path), { flag: 'wx', mode: index.get(path).mode === '100755' ? 0o755 : 0o644 });
  }
  if (!files.size || (!entry && ![...files].some(f => f.endsWith('/SKILL.md')))) throw Error(`No entry: ${id}`);
  const full = source(`docs/${item.docs}.md`).toString().replace(/^# .*\n+/, '').trim();
  const sections = full.split(/(?=^## )/m);
  const section = id === "unified-exec-bridge" ? "unified-exec" : id;
  const single = sections.find(s => s.startsWith(`## ${section}\n`) || s.split("\n", 1)[0].includes("(`" + section + "`)"));
  const doc = single && !["review-git", "automation"].includes(item.docs)
    ? [sections[0].startsWith("## ") ? "" : sections[0].trim(), single.trim()].filter(Boolean).join("\n\n")
    : full;
  const config = files.has('extensions/lib/settings.ts') ? '\n\n' + source('docs/configuration.md').toString().trim() : '';
  const readme = `# ${name}\n\n${item.description}\n\n\`\`\`sh\npi install npm:${name}\n\`\`\`\n\nStart a new Pi session after installation. This package is part of [Pi Toolkit](${repository}). This guide may mention related extensions. Install them separately if needed.\n\n${doc}${config}\n`;
  writeFileSync(join(dest, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  writeFileSync(join(dest, 'LICENSE'), source('LICENSE'));
  writeFileSync(join(dest, 'README.md'), readme);
}
console.log(dir);
