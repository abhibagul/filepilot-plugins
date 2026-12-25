// Cloudflare for FilePilot: clear Cloudflare's cache after you upload, for
// all your sites, in one or several Cloudflare accounts.
//
// Which site a file belongs to, in this order:
//   1. its connection's website (connection settings → Website), which FilePilot
//      turns into the file's web address;
//   2. the site's name in its path (…/domains/example.com/public_html/…);
//   3. a folder learned earlier on that connection;
//   4. else it asks: the connection's website (saved there by FilePilot), or,
//      when the connection already has another website, the site of that folder.
//
// The panel: a list of sites and a page per site in the side bar; a table of
// all sites when it is wide (opened in a tab).

import { plural } from '../../../shared/format.js';
import { accounts } from './accounts.js';
import { TOKEN_PAGE, explain, listZones, loadZones, prefixOf, zoneForHost } from './api.js';
import { fromPath, guessRoot, urlOf } from './places.js';
import './steps.js';
import './commands.js';
import './auto-clear.js';
import './panel.js';

FilePilotAPI.registerSetting('token', {
  label: 'API token',
  type: 'password',
  required: true,
  group: 'Account',
  placeholder: 'Paste your Cloudflare API token',
  help: 'A custom token with Zone → Zone → Read and Zone → Cache Purge → Purge, for the sites you want. Optional: Zone → Zone Settings → Edit (pause caching, Under attack, Always Online, browser cache), Zone → Analytics → Read (traffic), Zone → Cache Rules → Edit (cache everything in a folder). More accounts: the Cloudflare panel → Tokens.',
  link: { label: 'Create a token', url: TOKEN_PAGE },
});
FilePilotAPI.registerSetting('zone', {
  label: 'Main site',
  type: 'select',
  group: 'Account',
  help: 'Used by workflow steps that name no site.',
  options: async () => (await listZones()).map((z) => ({ value: z.id, label: z.name })),
});

// ── Test settings ─────────────────────────────────────────────────────────

FilePilotAPI.registerCheck(async () => {
  const list = await accounts();
  if (!list.length) return { ok: false, message: 'No API token yet', details: ['Paste a token above, or in the Cloudflare panel.'] };
  const { zones, problems } = await loadZones(true);
  /** @type {string[]} */
  const details = [];
  for (const a of list) {
    const p = problems.find((x) => x.account.id === a.id);
    const n = zones.filter((z) => z.accountId === a.id).length;
    details.push(p ? `${a.label}: ${p.message}` : `${a.label}: ${plural(n, 'site')}`);
  }
  if (problems.length) {
    return { ok: false, message: problems.length === list.length ? (list.length === 1 ? problems[0].message : 'No token works') : `${plural(problems.length, 'token')} of ${list.length} do not work`, details };
  }
  if (!zones.length) return { ok: false, message: 'The token works but reaches no sites', details: [...details, 'In Cloudflare, edit the token: Zone Resources → Include → your sites (or All zones).'] };
  const pending = zones.filter((z) => z.status !== 'active').length;
  return {
    ok: true,
    message: `Connected: ${plural(zones.length, 'site')}${list.length > 1 ? ` in ${list.length} accounts` : ''}${pending ? `, ${pending} not live on Cloudflare yet` : ''}`,
    details,
  };
});

// For the tests (not used by FilePilot).
if (typeof module !== 'undefined') module.exports = { urlOf, guessRoot, prefixOf, explain, zoneForHost, fromPath };
