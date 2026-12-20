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
  for (const folder of ['cloudflare', 'chat-notify', 'image-tools', 'wordpress']) {
    const { manifest } = await load(folder);
    assert.match(manifest.id, /^com\.filepilot\.[a-z-]+$/);
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
    for (const p of manifest.permissions) assert.ok(['network', 'files:read', 'files:write', 'ssh', 'uploads'].includes(p), p);
  }
});

// Cloudflare: scripts/tests/cloudflare.test.mjs (it runs in the plugin test harness).

test('chat: each service gets its own format', async () => {
  const { registered, requests, helpers } = await load('chat-notify', { settings: { slack: 'https://hooks.slack.com/services/x' } });
  await registered.steps.slack({ title: 'Backup', message: 'Done', look: 'error' }, ctx());
  assert.equal(requests[0].url, 'https://hooks.slack.com/services/x');
  assert.equal(requests[0].json.attachments[0].color, '#e5484d');
  await registered.steps.discord({ webhook: 'https://discord.com/api/webhooks/1/abc', title: 'Backup', message: 'Done', look: 'success' }, ctx());
  assert.deepEqual(requests[1].json, { embeds: [{ title: 'Backup', description: 'Done', color: 0x00b857 }] });
  await registered.steps.teams({ webhook: 'https://prod-1.westeurope.logic.azure.com/workflows/x', title: 'Backup', message: 'Done' }, ctx());
  assert.equal(requests[2].json.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
  assert.equal(helpers.payload('teams', 'T', 'M', 'warning').attachments[0].content.body[0].color, 'warning');
});

test('chat: refuses the wrong kind of webhook and missing ones', async () => {
  const { registered } = await load('chat-notify');
  await assert.rejects(registered.steps.slack({ webhook: 'https://discord.com/api/webhooks/1/x', title: 't', message: 'm' }, ctx()), /Slack webhook/);
  await assert.rejects(registered.steps.teams({ title: 't', message: 'm' }, ctx()), /webhook address/);
});

test('image tools: names of copies and sizes', async () => {
  const { helpers, registered } = await load('image-tools');
  assert.equal(helpers.copyPath('/a/photo.JPG', '-small', 'image/webp'), '/a/photo-small.webp');
  assert.equal(helpers.copyPath('C:\\p\\x.png', '', 'image/webp'), 'C:\\p\\x.webp');
  assert.throws(() => helpers.copyPath('/a/x.webp', '', 'image/webp'), /replace the original/);
  assert.equal(helpers.outputType('image/gif', 'keep'), 'image/png');
  assert.equal(helpers.outputType('image/png', 'jpeg'), 'image/jpeg');
  assert.deepEqual([...helpers.fit(4000, 3000, 1600, 1600)], [1600, 1200]);
  assert.deepEqual([...helpers.fit(800, 600, 1600, 1600)], [800, 600]);
  // Node has no OffscreenCanvas: the plugin says so instead of failing oddly.
  await assert.rejects(registered.steps.resize({ file: { path: '/a/x.jpg' } }, ctx()), /OffscreenCanvas/);
});

test('wordpress: WP-CLI in the right folder, paths quoted', async () => {
  const { registered, helpers } = await load('wordpress');
  assert.equal(helpers.quote("/var/www/it's"), "'/var/www/it'\\''s'");
  assert.equal(helpers.folderOf({ isDir: false, path: '/var/www/html/wp-config.php' }), '/var/www/html');
  const ran = [];
  const c = ctx({ ssh: async (cmd) => (ran.push(cmd), cmd.includes('core version') ? '6.7.1' : cmd.includes('--format=count') ? '2' : 'Success: Done.') });
  assert.equal(await registered.steps['db-backup']({ folder: '/var/www/html', file: '/tmp/wordpress-2026-12-17.sql' }, c), 'Exported to /tmp/wordpress-2026-12-17.sql');
  assert.match(ran[0], /^cd '\/var\/www\/html' && .* && wp db export '\/tmp\/wordpress-2026-12-17\.sql' --quiet$/);
  const status = await registered.commands.status({ ...c, server: 'Shop', files: [{ isDir: false, path: '/var/www/html/wp-config.php' }] });
  assert.equal(status, 'WordPress 6.7.1: updates for WordPress, 2 plugin(s), 2 theme(s)');
  await assert.rejects(registered.steps['db-backup']({ folder: '/x', file: '/tmp/a.zip' }, c), /\.sql/);
});

test('wordpress: clear messages when it cannot work', async () => {
  const { registered } = await load('wordpress');
  const noWp = ctx({ ssh: async () => 'FILEPILOT_NO_WP\n' });
  await assert.rejects(registered.steps['clear-cache']({ folder: '/var/www/html' }, noWp), /WP-CLI .* not installed/);
  const wpError = ctx({ ssh: async () => 'Error: This does not seem to be a WordPress installation.' });
  await assert.rejects(registered.steps.maintenance({ folder: '/tmp', mode: 'on' }, wpError), /does not seem to be a WordPress installation/);
  await assert.rejects(registered.commands['clear-cache']({ ...noWp, server: null, files: [{ isDir: true, path: 'C:/site' }] }), /on a server/);
});
