// Build and inspect every package before publishing anything. No install or lifecycle hooks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';

const registry = 'https://registry.npmjs.org/';
const repo = 'taylorcjensen/pi-toolkit';
const expected = process.env.RELEASE_DIGEST || '';
const publish = process.argv[2] === '--publish';
if (expected || publish) assert.match(expected, /^[a-f0-9]{64}$/);
if (publish) {
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.ok(process.env.ACTIONS_ID_TOKEN_REQUEST_URL, 'GitHub OIDC required');
  assert.ok(!process.env.NODE_AUTH_TOKEN && !process.env.NPM_TOKEN, 'Use OIDC only');
}

const build = execFileSync(process.execPath, ['scripts/build.mjs'], { encoding: 'utf8' }).trim();
const packages = new Map();
const npm = (cwd, ...args) => execFileSync('npm',
  [...args, '--registry=' + registry, '--ignore-scripts', '--logs-max=0'],
  { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

for (const id of readdirSync(build).sort()) {
  const cwd = join(build, id);
  const pkg = JSON.parse(readFileSync(join(cwd, 'package.json')));
  const { name, version } = pkg;
  assert.match(name, /^@taylorcjensen\/pi-[a-z0-9-]+$/);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.ok(!packages.has(name) && !pkg.private && !pkg.scripts && pkg.keywords.includes('pi-package'));
  assert.equal(pkg.repository.url, 'git+https://github.com/' + repo + '.git');
  assert.deepEqual(pkg.publishConfig, { access: 'public' });
  const result = JSON.parse(npm(cwd, 'pack', '--json', '--pack-destination', build));
  const packed = Array.isArray(result) ? result[0] : result[name];
  assert.equal(packed.filename, name.slice(1).replace('/', '-') + '-' + version + '.tgz');
  assert.deepEqual(packed.files.map(f => f.path).sort(),
    [...pkg.files, 'LICENSE', 'README.md', 'package.json'].sort());
  const archive = readFileSync(join(build, packed.filename));
  const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
  assert.equal(packed.integrity, integrity);
  const tar = createHash('sha256').update(gunzipSync(archive)).digest('hex');
  packages.set(name, { name, version, integrity, tar, cwd });
}

assert.ok(packages.size);
const reviewed = [...packages.keys()].sort().map(name => {
  const { version, integrity } = packages.get(name);
  return [name, version, integrity];
});
const hash = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');
// zlib can produce different gzip streams on macOS and Linux. Bind the
// approval to every byte of the tar (including paths, order, modes and headers).
// Still enforce the runner's exact SHA-512 on registry readback.
const digest = hash(reviewed.map(([name, version]) => [name, version, packages.get(name).tar]));
for (const [name, version, integrity] of reviewed) {
  console.log('Package:', name, version, integrity, packages.get(name).tar);
}
console.log('Compressed npm integrity digest:', hash(reviewed));
console.log('Archives:', packages.size, 'Release digest:', digest);
if (expected) assert.equal(digest, expected, 'Build does not match the reviewed archives');
if (!publish) {
  console.log('Verification only. Inspect the archives in', build);
  process.exit(0);
}

async function exists({ name, version, integrity }) {
  const response = await fetch(registry + name.replace('/', '%2f'), {
    headers: { 'cache-control': 'no-cache' }, redirect: 'error', signal: AbortSignal.timeout(20000)
  });
  assert.ok(response.ok, 'Cannot verify existing npm package ' + name + ': ' + response.status);
  const doc = await response.json();
  assert.equal(doc.name, name);
  const current = doc.versions[version];
  if (!current) {
    const latest = doc['dist-tags'].latest;
    assert.match(latest, /^\d+\.\d+\.\d+$/);
    assert.ok(version.localeCompare(latest, 'en', { numeric: true }) > 0, 'Refusing to roll back latest for ' + name);
    return false;
  }
  assert.equal(current.dist.integrity, integrity, 'Different content already published: ' + name);
  assert.equal(current.dist.tarball, archiveURL({ name, version }));
  assert.equal(doc['dist-tags'].latest, version);
  assert.ok(!('_from' in current || '_resolved' in current) &&
    !/\/Users\/|\/home\/runner\/|\.dotfiles\/|file:\//i.test(JSON.stringify(current)), 'Unexpected file path: ' + name);
  return true;
}

function archiveURL({ name, version }) {
  return `${registry}${name}/-/${name.split('/')[1]}-${version}.tgz`;
}

// npm can list a new version while downloads still return 404.
async function downloadable(pkg) {
  const response = await fetch(archiveURL(pkg), { redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (response.status === 404) {
    await response.body?.cancel();
    return false;
  }
  assert.ok(response.ok, 'Cannot download ' + pkg.name + ': ' + response.status);
  const actual = createHash('sha512').update(new Uint8Array(await response.arrayBuffer())).digest('base64');
  assert.equal('sha512-' + actual, pkg.integrity, 'Archive mismatch: ' + pkg.name);
  return true;
}

// Complete the whole preflight before the first write. Reruns skip exact matches.
const pending = [];
for (const pkg of packages.values()) {
  if (!await exists(pkg)) pending.push(pkg);
}
for (const pkg of pending) {
  console.log('Publishing', pkg.name, pkg.version);
  // Passing a .tgz path to npm can publish the local filename in registry metadata.
  npm(pkg.cwd, 'publish', '.', '--access=public', '--tag=latest', '--provenance', '--loglevel=error');
  console.log('Submitted', pkg.name, pkg.version);
}

// npm accepts uploads before its automated review completes. Let the reviews
// overlap; never retry a publish because the public readback is still missing.
const awaitingReview = new Set(packages.values());
const deadline = Date.now() + 18 * 60_000;
let wait = 10_000;
while (awaitingReview.size) {
  for (const pkg of awaitingReview) {
    if (await exists(pkg) && await downloadable(pkg)) {
      awaitingReview.delete(pkg);
      console.log('Verified', pkg.name, pkg.version);
    }
  }
  if (!awaitingReview.size) break;
  const remaining = [...awaitingReview].map(pkg => pkg.name + '@' + pkg.version).join(', ');
  if (Date.now() >= deadline) {
    throw Error('Not yet visible. Check npm review status before rerunning: ' + remaining);
  }
  console.log('Waiting for npm review:', remaining);
  await delay(wait);
  wait = Math.min(wait * 2, 60_000);
}
console.log('Published and verified:', pending.length, 'Already matched:', packages.size - pending.length);
