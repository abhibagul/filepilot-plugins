// Check registry.json: every entry must download, match its SHA-256 and
// contain a manifest.json with the same id. Usage: node scripts/validate-registry.mjs
// With --local, first-party entries are checked against the zips in dist/ that
// scripts/build-plugins.mjs made, before they are uploaded to a release.
// Needs Node 18+ (fetch) and the `unzip` command.
import { readFile, writeFile, mkdtemp, readdir, stat, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const local = process.argv.includes('--local');
const ID = /^[A-Za-z0-9._-]{1,128}$/;
const registry = JSON.parse(await readFile(new URL('../registry.json', import.meta.url), 'utf8'));
if (!Array.isArray(registry.plugins)) throw new Error('registry.json needs a "plugins" list');

let failed = 0;
const seen = new Set();
const fail = (id, msg) => {
  failed++;
  console.error(`✗ ${id}: ${msg}`);
};

for (const p of registry.plugins) {
  const id = p.id ?? '(no id)';
  if (!ID.test(p.id ?? '') || p.id === '.' || p.id === '..') { fail(id, 'invalid id'); continue; }
  if (seen.has(p.id)) { fail(id, 'duplicate id'); continue; }
  seen.add(p.id);
  if (!p.name || !p.version) { fail(id, 'name and version are required'); continue; }
  if (!/^https:\/\//.test(p.download ?? '')) { fail(id, 'download must be an https:// URL'); continue; }
  if (!/^[0-9a-f]{64}$/i.test(p.sha256 ?? '')) { fail(id, 'sha256 must be 64 hex characters'); continue; }
  // FilePilot shows only a small SVG or PNG given in the entry itself.
  if (p.icon !== undefined && !(typeof p.icon === 'string' && p.icon.length <= 100_000 && /^data:image\/(svg\+xml|png);base64,[A-Za-z0-9+/]+=*$/.test(p.icon))) {
    fail(id, 'icon must be a data:image/svg+xml or data:image/png base64 address of at most 100 KB'); continue;
  }
  if (p.icon?.startsWith('data:image/png') && !Buffer.from(p.icon.split(',')[1], 'base64').subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    fail(id, 'icon is not a PNG picture (its first bytes are wrong: damaged by a line-ending change?)'); continue;
  }

  // What FilePilot 0.9.1 shows when installing or updating: short text only.
  const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  const KINDS = ['protocol', 'step', 'panel', 'command', 'preview'];
  if (p.features !== undefined && !(Array.isArray(p.features) && p.features.length <= 200 && p.features.every((f) => f && KINDS.includes(f.kind) && text(f.title, 200) && (f.where === undefined || (Array.isArray(f.where) && f.where.every((w) => text(w, 40))))))) {
    fail(id, `features must be a list of { kind (${KINDS.join(', ')}), title, where? }`); continue;
  }
  if (p.changes !== undefined && !(Array.isArray(p.changes) && p.changes.length <= 6 && p.changes.every((c) => c && (c.title === '' || text(c.title, 120)) && (c.text === '' || text(c.text, 240)) && (c.title || c.text)))) {
    fail(id, 'changes must be at most 6 { title, text } (title up to 120 characters, text up to 240)'); continue;
  }
  if (p.permission_reasons !== undefined) {
    const r = p.permission_reasons;
    const listed = Array.isArray(p.permissions) ? p.permissions : [];
    if (!(r && typeof r === 'object' && !Array.isArray(r) && Object.entries(r).every(([k, v]) => listed.includes(k) && text(v, 200)))) {
      fail(id, 'permission_reasons must give, for permissions the entry lists, a reason of at most 200 characters'); continue;
    }
  }
  if (p.size !== undefined && !(Number.isInteger(p.size) && p.size > 0)) { fail(id, 'size must be the zip\'s size in bytes'); continue; }

  let bytes;
  const built = new URL(`../dist/${p.id}-${p.version}.zip`, import.meta.url);
  if (local && (await stat(built).catch(() => null))) {
    bytes = await readFile(built);
  } else {
    const res = await fetch(p.download, { redirect: 'follow' });
    if (!res.ok) { fail(id, `download answered ${res.status}`); continue; }
    bytes = Buffer.from(await res.arrayBuffer());
  }
  if (bytes.length > 25 * 1024 * 1024) { fail(id, 'zip is larger than 25 MB'); continue; }
  if (p.size !== undefined && p.size !== bytes.length) { fail(id, `size is ${bytes.length}, not ${p.size}`); continue; }
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash.toLowerCase() !== p.sha256.toLowerCase()) { fail(id, `sha256 is ${hash}`); continue; }

  const dir = await mkdtemp(join(tmpdir(), 'fp-plugin-'));
  try {
    const zip = join(dir, 'plugin.zip');
    await writeFile(zip, bytes);
    execFileSync('unzip', ['-q', zip, '-d', join(dir, 'x')]);
    let root = join(dir, 'x');
    const top = await readdir(root);
    if (!top.includes('manifest.json') && top.length === 1 && (await stat(join(root, top[0]))).isDirectory()) {
      root = join(root, top[0]);
    }
    const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
    if (manifest.id !== p.id) { fail(id, `manifest id is "${manifest.id}"`); continue; }
    const listed = Array.isArray(p.permissions) ? p.permissions : [];
    const extra = (manifest.permissions ?? []).filter((x) => !listed.includes(x));
    if (extra.length) { fail(id, `manifest asks for permissions the catalogue does not list: ${extra.join(', ')}`); continue; }
    if (manifest.version && manifest.version !== p.version) {
      console.warn(`! ${id}: manifest version ${manifest.version} differs from the catalogue's ${p.version}`);
    }
    console.log(`✓ ${id} ${p.version}`);
  } catch (e) {
    fail(id, `could not read the plugin: ${e.message}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (failed) {
  console.error(`${failed} problem(s).`);
  process.exit(1);
}
console.log(`All ${registry.plugins.length} entries are valid.`);
