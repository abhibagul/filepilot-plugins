// Tests of the plugins in plugins/: each is loaded the way FilePilot loads it
// (its code with a FilePilotAPI object), with a fake API that records calls.
// Usage: node --test scripts/test-plugins.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const dir = new URL('../plugins/', import.meta.url);

async function load(folder, { settings = {}, http } = {}) {
  const manifest = JSON.parse(await readFile(new URL(`${folder}/manifest.json`, dir), 'utf8'));
  const code = await readFile(new URL(`${folder}/index.js`, dir), 'utf8');
  const registered = { steps: {}, commands: {}, previews: {}, settings: [] };
  const requests = [];
  const FilePilotAPI = {
    registerStep: (id, fn) => (registered.steps[id] = fn),
    registerCommand: (id, fn) => (registered.commands[id] = fn),
    registerPreview: (id, fn) => (registered.previews[id] = fn),
    registerSetting: (key) => registered.settings.push(key),
    registerCheck: () => {},
    onUpload: () => {},
    onChange: () => {},
    registerPanel: () => {},
    refreshPanel: () => {},
    getSetting: async (key) => settings[key] ?? null,
    saveSetting: async () => {},
    log: () => {},
    notify: async () => {},
    http: async (url, options) => {
      requests.push({ url, ...options, json: options.body ? JSON.parse(options.body) : undefined });
      return http ? http(url, options) : { status: 200, ok: true, headers: {}, body: '{"success":true}' };
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(code, { FilePilotAPI, module, URL, Blob, Number, Math, String, JSON, Object, Error, Promise, Date });
  // Every contribution in the manifest has code, and nothing else is registered.
  for (const kind of ['steps', 'commands', 'previews']) {
    const declared = (manifest.contributes?.[kind] ?? []).map((x) => x.id).sort();
    assert.deepEqual(Object.keys(registered[kind]).sort(), declared, `${folder}: ${kind} in manifest and code`);
  }
  return { manifest, registered, requests, helpers: module.exports };
}

const ctx = (extra = {}) => {
  const log = [];
  return { log: async (m) => log.push(m), logLines: log, ...extra };
};

test('manifests: ids, versions, permissions', async () => {
  for (const folder of ['cloudflare', 'image-tools', 'wordpress']) {
    const { manifest } = await load(folder);
    assert.match(manifest.id, /^com\.filepilot\.[a-z-]+$/);
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
    for (const p of manifest.permissions) assert.ok(['network', 'files:read', 'files:write', 'ssh', 'uploads'].includes(p), p);
  }
});

// Cloudflare: scripts/tests/cloudflare.test.mjs (it runs in the plugin test harness).

// Image tools: scripts/tests/image-tools.test.mjs.

// WordPress helper: scripts/tests/wordpress.test.mjs.
