// The Cloudflare plugin against the real Cloudflare API, with your own token
// and a test site. It runs only when both are given, and changes nothing that
// stays: it clears one test address, switches Development Mode on and back
// off, and (with CF_RULES=1) adds and removes its own cache rule.
//
//   CF_TOKEN=… CF_SITE=example.com node --test scripts/live/cloudflare.live.mjs
//
// The token needs Zone → Zone → Read and Zone → Cache Purge → Purge for the
// site; Zone Settings → Edit, Analytics → Read and Cache Rules → Edit are
// checked when it has them. In CI the "live" job runs it when the repository
// has the secrets CF_TOKEN and CF_SITE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlugin } from '../harness.mjs';

const { CF_TOKEN: token, CF_SITE: site, CF_RULES: rules } = process.env;
const skip = !token || !site ? 'set CF_TOKEN and CF_SITE to run it' : false;
const dir = new URL('../../plugins/cloudflare/', import.meta.url);

/** FilePilot's web requests, made for real. */
async function http(url, o = {}) {
  const res = await fetch(url, { method: o.method || 'GET', headers: o.headers, body: o.body, redirect: 'manual' });
  return { status: res.status, ok: res.ok, headers: Object.fromEntries(res.headers), body: o.method === 'HEAD' ? '' : await res.text() };
}

const load = () => loadPlugin({ dir, http, settings: { token } });

test('the token reaches the site', { skip }, async () => {
  const plugin = await load();
  const r = await plugin.check();
  assert.equal(r.ok, true, `${r.message}: ${r.details.join('; ')}`);
  const html = await plugin.renderPanel('sites');
  assert.ok(html.includes(site), `The panel does not list ${site}`);
});

test('clearing an address is accepted', { skip }, async () => {
  const plugin = await load();
  const r = await plugin.runStep('purge', { what: 'urls', zone: site, urls: `https://${site}/filepilot-live-test.txt` });
  assert.match(r.message, /^Cleared 1 address/);
});

test('the site page reads traffic and settings (or says which permission is missing)', { skip }, async () => {
  const plugin = await load();
  const zoneId = (await plugin.settingChoices('zone')).find((c) => c.label === site)?.value;
  assert.ok(zoneId, `${site} is not among the token's sites`);
  await plugin.panelAction('sites', `site:${zoneId}`);
  const activity = (await plugin.panelAction('sites', 'tab:activity')).html;
  // Either the figures, or a plain reason (not live yet, a missing permission): never Cloudflare's raw error.
  assert.ok(/fp-stat-value|not live on Cloudflare|needs Zone → Analytics → Read/.test(activity), activity.slice(0, 400));
  assert.ok(!/Cloudflare: /.test(activity), 'The traffic query was refused: its field names may have changed');
  const settings = (await plugin.panelAction('sites', 'tab:settings')).html;
  assert.match(settings, /aria-label="Pause caching"|Not allowed/);
});

test('Development Mode on and back off', { skip }, async () => {
  const plugin = await load();
  const on = await plugin.runStep('dev-mode', { zone: site, mode: 'on' }).catch((e) => e);
  if (on instanceof Error) return assert.match(on.message, /Zone Settings → Edit/);
  const off = await plugin.runStep('dev-mode', { zone: site, mode: 'off' });
  assert.match(off.message, /Caching is on again/);
});

test('its own cache rule, added and removed', { skip: skip || (!rules && 'set CF_RULES=1 to change cache rules') }, async () => {
  const plugin = await load();
  const add = await plugin.runStep('folder-cache', { zone: site, folder: '/filepilot-live-test/', mode: 'on' });
  assert.match(add.message, /is cached/);
  const remove = await plugin.runStep('folder-cache', { zone: site, folder: '/filepilot-live-test/', mode: 'off' });
  assert.match(remove.message, /cached as usual again/);
});
