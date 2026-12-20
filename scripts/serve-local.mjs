// Try the catalogue on this computer before publishing it.
//
//   node scripts/serve-local.mjs          (port 8787; another: --port 9000)
//
// Builds the plugin zips (as build-plugins.mjs does), then serves
//   http://127.0.0.1:8787/registry.json   the catalogue, its downloads pointing here
//   http://127.0.0.1:8787/dist/<zip>      the zips
// In FilePilot started with `npm run tauri dev`: Plugins → ⋯ → Plugin catalogue…
// → http://127.0.0.1:8787/registry.json. Released FilePilot only takes https.
// After changing a plugin, stop this (Ctrl+C) and start it again.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, basename } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const portArg = process.argv.indexOf('--port');
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 8787;
const base = `http://127.0.0.1:${port}`;

// The same zips and hashes the real catalogue gets.
execFileSync(process.execPath, [join(root, 'scripts', 'build-plugins.mjs')], { stdio: 'inherit' });

async function localRegistry() {
  const registry = JSON.parse(await readFile(join(root, 'registry.json'), 'utf8'));
  for (const p of registry.plugins) {
    // Plugins built here are served here; others keep their published address.
    const file = basename(new URL(p.download).pathname);
    try {
      await readFile(join(root, 'dist', file));
      p.download = `${base}/dist/${file}`;
    } catch (_) {
      // Not built here.
    }
  }
  return JSON.stringify(registry, null, 2);
}

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, base).pathname);
  try {
    if (path === '/' || path === '/registry.json') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(await localRegistry());
    } else if (/^\/dist\/[\w.-]+\.zip$/.test(path)) {
      const bytes = await readFile(join(root, 'dist', basename(path)));
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': bytes.length });
      res.end(bytes);
    } else {
      res.writeHead(404).end('Not here');
    }
    console.log(`${req.method} ${path}`);
  } catch (e) {
    res.writeHead(404).end(String(e.message));
    console.log(`${req.method} ${path} → ${e.message}`);
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`\nCatalogue: ${base}/registry.json`);
  console.log('In FilePilot (npm run tauri dev): Plugins → ⋯ → Plugin catalogue… → paste that address.');
});
