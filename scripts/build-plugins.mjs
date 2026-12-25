// Pack every plugin in plugins/ into dist/<id>-<version>.zip and write its
// entry in registry.json (download link, SHA-256, permissions, what it adds).
// The zip holds the plugin folder's own files (not src/): for a plugin made
// of modules, the index.js scripts/bundle.mjs built from them.
// Usage: node scripts/bundle.mjs && node scripts/build-plugins.mjs
// Then publish each zip as a GitHub release asset named in "download".
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { join } from 'node:path';
import { bundledPlugins, buildPlugin } from './bundle.mjs';

const REPO = 'https://github.com/abhibagul/filepilot-plugins';
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const pluginsDir = join(root, 'plugins');
const distDir = join(root, 'dist');

// ── A small zip writer: each file deflated (stored when that is not smaller); FilePilot 0.7.0 and later read both ──
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  // A fixed date (1 Jan 2026) so the same files give the same zip and hash.
  const time = 0;
  const date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const [name, data] of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    // The same bytes and level always deflate the same: the zip's SHA-256 stays the same for the same files.
    const packed = deflateRawSync(data, { level: 9 });
    const deflated = packed.length < data.length;
    const body = deflated ? packed : data;
    const method = deflated ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBuf.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, end]);
}

/** What a plugin adds, in the words FilePilot uses. */
function adds(m) {
  const c = m.contributes || {};
  return [
    ...(m.protocol ? [`Add ${m.protocol.name || m.protocol.scheme} connections`] : []),
    ...(c.steps || []).map((s) => `Workflow step “${s.title}”`),
    ...(m.panels || []).map((p) => `Panel “${p.title}”`),
    ...(c.commands || []).map((s) => {
      const where = s.where || ['file-menu'];
      return `“${s.title}” ${where.includes('file-menu') ? 'in the right-click menu' : 'in the command palette'}`;
    }),
    ...(c.previews || []).map((p) => `Previews of ${p.extensions.map((e) => `.${e}`).join(', ')} files`),
  ];
}

// A plugin made of modules (src/) ships its built index.js: it must be what they build now.
for (const folder of await bundledPlugins()) {
  const { code, current } = await buildPlugin(folder);
  if (code !== current) throw new Error(`plugins/${folder}/index.js is not what its modules build: run node scripts/bundle.mjs ${folder}`);
}

await mkdir(distDir, { recursive: true });
const registryPath = join(root, 'registry.json');
const registry = JSON.parse(await readFile(registryPath, 'utf8'));
for (const folder of (await readdir(pluginsDir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  const dir = join(pluginsDir, folder);
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  const names = (await readdir(dir)).filter((n) => /\.(json|js|md|svg|png)$/.test(n)).sort();
  // Its icon for the catalogue (shown before it is installed): the file the manifest names.
  let icon;
  if (/\.(svg|png)$/i.test(manifest.icon || '') && names.includes(manifest.icon)) {
    const data = await readFile(join(dir, manifest.icon));
    if (data.length > 64 * 1024) throw new Error(`${folder}/${manifest.icon} is larger than 64 KB`);
    // A PNG starts with its signature (which holds \r\n: a line-ending fix-up breaks it).
    const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (manifest.icon.toLowerCase().endsWith('.png') && !PNG.every((b, i) => data[i] === b)) {
      throw new Error(`${folder}/${manifest.icon} is not a PNG picture (damaged? its first bytes are wrong)`);
    }
    icon = `data:${manifest.icon.endsWith('.png') ? 'image/png' : 'image/svg+xml'};base64,${data.toString('base64')}`;
  }
  // Text with \n line ends, as the repository keeps it: a build on Windows (where Git may
  // check files out with \r\n) gives the same zip, and so the same sha256, as CI's.
  const lf = (n, data) => (/\.(json|js|md|svg)$/.test(n) ? Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8') : data);
  const bytes = zip(await Promise.all(names.map(async (n) => [n, lf(n, await readFile(join(dir, n)))])));
  const file = `${manifest.id}-${manifest.version}.zip`;
  await writeFile(join(distDir, file), bytes);
  const entry = {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    author: manifest.author,
    homepage: manifest.homepage,
    download: `${REPO}/releases/download/${folder}-v${manifest.version}/${file}`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    tags: manifest.tags || [],
    min_app_version: manifest.min_app_version,
    permissions: manifest.permissions || [],
    adds: adds(manifest),
    ...(icon ? { icon } : {}),
    verified: true,
  };
  registry.plugins = [...registry.plugins.filter((p) => p.id !== entry.id), entry];
  console.log(`${file}  ${entry.sha256}`);
}
registry.plugins.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
console.log(`registry.json: ${registry.plugins.length} plugin(s)`);
