// The harness's stand-ins for FilePilot 0.9.1's plugin kit: the parts' data from render(), toasts, ui, storage,
// badges, the status bar, events, file marks and the files the person picks (fixtures/kit).
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('./fixtures/kit/', import.meta.url);

test('a panel’s parts, a dialog, toasts, storage, a badge and the status bar', async () => {
  const p = await loadPlugin({ dir, storage: { checks: [{ url: 'https://a.example' }] } });
  let html = await p.renderPanel('main');
  assert.match(html, /<fp-tree data-tree="t">/);
  assert.deepEqual(p.record.parts.trees.t, [{ id: 'https://a.example', label: 'https://a.example' }]);
  assert.equal(p.record.parts.charts.rt.type, 'line');
  html = (await p.panelAction('main', 'new')).html;
  assert.match(html, /<fp-dialog heading="Add" open/);
  const r = await p.panelAction('main', 'add', { url: 'https://b.example' });
  assert.deepEqual(r.toast, { text: 'Added', tone: 'ok' });
  assert.deepEqual(p.record.storage.checks.map((c) => c.url), ['https://a.example', 'https://b.example']);
  assert.deepEqual(p.record.badges.main, { badge: '2', tone: 'info' });
  assert.deepEqual(p.record.statusBar.n, { text: '2 checks', panel: 'main' });
  assert.deepEqual(p.record.toasts, [{ text: 'Added', tone: 'ok' }]);
});

test('ui: the person’s answers, as the test chooses them', async () => {
  const no = await loadPlugin({ dir, storage: { checks: [1] }, ui: { confirm: false } });
  await no.panelAction('main', 'remove');
  assert.deepEqual(no.record.storage.checks, [1]);
  assert.equal(no.record.ui[0].kind, 'confirm');
  const yes = await loadPlugin({ dir, storage: { checks: [1] } });
  await yes.panelAction('main', 'remove');
  assert.equal(yes.record.storage.checks, undefined);
  // A quick pick, then a tab for what was picked.
  const picks = await loadPlugin({ dir, ui: { pick: (asked) => asked.items[0].id } });
  await picks.panelAction('main', 'open');
  assert.deepEqual(picks.record.tabs.at(-1), { panelId: 'item', title: 'a', state: { id: 'a' }, folder: null });
});

test('render() data without its element is noted (a typo, or a part drawn only sometimes)', async () => {
  const p = await loadPlugin({ dir });
  const panel = p.registered.panels.get('main');
  const real = panel.render;
  panel.render = async () => ({ html: '<p>none</p>', trees: { t: [] } });
  await p.renderPanel('main');
  assert.deepEqual(p.record.warnings, ['render() gave trees.t, but the HTML has no <fp-tree data-tree="t">']);
  panel.render = real;
});

test('events, file marks, and files the person picks (not in workflow steps)', async () => {
  const p = await loadPlugin({ dir, files: { '/in/checks.json': '[1,2,3]' }, pick: { file: '/in/checks.json', save: '/out/checks.json' }, storage: { checks: [{ url: 'x' }] } });
  await p.emit('theme-changed', { theme: 'light' });
  await p.emit('folder-changed', { pane: 'local', connection: null, path: '/srv' });
  assert.deepEqual(await p.decorate({ path: '/srv', files: [{ name: '.env', isDir: false, size: 1 }, { name: 'a.php', isDir: false, size: 1 }] }), [{ name: '.env', badge: 'secret', tone: 'info' }]);
  assert.equal(await p.runCommand('import', []).then((r) => r.message), 'checks.json: 7 characters; heard light, /srv');
  assert.equal((await p.panelAction('main', 'export')).toast.text, 'Saved');
  assert.equal(new TextDecoder().decode(p.record.written['/out/checks.json']), '[{"url":"x"}]');
  await assert.rejects(p.runStep('pick', {}), /not in a workflow step/);
  // Cancelled: null.
  const cancel = await loadPlugin({ dir, pick: { file: null } });
  assert.equal((await cancel.runCommand('import', [])).message, 'Nothing picked');
});
