// The panel: the list of sites, a site's page (clear, settings, activity), the tokens; a table when it is wide.

import { plural } from '../../../shared/format.js';
import { esc, icon } from '../../../shared/html.js';
import { accounts, addAccount, readJson, removeAccount, setting } from './accounts.js';
import { FINISH_SETUP, TOKEN_PAGE, cf, findZone, loadZones, purgeEverything, zoneCache } from './api.js';
import { clearSet, setSiteOption, siteOptions, sitePages, warmUp } from './clears.js';
import { BROWSER_TTL, addFolderRule, bytesText, countText, folderPath, folderRules, removeFolderRule, siteStats, zoneSetting } from './speed.js';
import { ago, remember } from './history.js';

/** What the panel shows: the list, a site, the tokens. */
let view = /** @type {'list' | 'site' | 'tokens'} */ ('list');
let shown = '';
/** How a site's page clears: pages (addresses) or a folder. */
let clearMode = /** @type {'pages' | 'folder'} */ ('pages');
/** The wide table's filter. */
let tableFilter = /** @type {'all' | 'attention' | 'notlive'} */ ('all');
/** @type {{ kind: 'ok' | 'error' | 'info', text: string } | null} */
let notice = null;
/** The shown site's settings: 'on' / 'off' and its level, or '' when the token may not read them. */
let devMode = '';
let level = '';
/** Always Online 'on' / 'off', the browser cache time in seconds ('' when unknown). */
let alwaysOnline = '';
let browserTtl = '';
/** @type {FolderRules | null | 'no-right'} */
let rulesState = null;
/** @type {Stats | string | null} the last 7 days, or why there are none */
let statsState = null;
let settingsFor = '';
/** The site page's tab. */
let siteTab = /** @type {'clear' | 'settings' | 'activity'} */ ('clear');
const say = () =>
  notice
    ? `<div class="fp-notice ${notice.kind}">${icon(notice.kind === 'error' ? 'CircleAlert' : notice.kind === 'ok' ? 'CircleCheck' : 'Info')}<div>${esc(notice.text)}</div></div>`
    : '';
const back = `<div class="fp-row"><button class="quiet small" data-action="list">${icon('ChevronLeft')} All sites</button></div>`;

/** A site's state in words, its light and its badge. */
function stateOf(/** @type {Zone} */ z) {
  if (z.paused) return { dot: '', text: 'Paused in Cloudflare', badge: '<span class="fp-badge">Paused</span>' };
  if (z.status !== 'active') return { dot: 'warn', text: 'Not live on Cloudflare yet', badge: '<span class="fp-badge warn">Not live yet</span>' };
  return { dot: 'ok', text: 'Active', badge: '<span class="fp-badge ok"><span class="fp-dot ok"></span> Active</span>' };
}

/** Everything a site's page shows from Cloudflare, read at once. */
async function readSiteSettings(/** @type {Zone} */ zone) {
  settingsFor = zone.id;
  const [dev, lvl, online, ttl, rules, stats] = await Promise.all([
    zoneSetting(zone, 'development_mode'),
    zoneSetting(zone, 'security_level'),
    zoneSetting(zone, 'always_online'),
    zoneSetting(zone, 'browser_cache_ttl'),
    folderRules(zone).catch(() => /** @type {'no-right'} */ ('no-right')),
    zone.status === 'active' ? siteStats(zone).catch((e) => (e instanceof Error ? e.message : String(e))) : Promise.resolve('Traffic shows once the site is live on Cloudflare.'),
  ]);
  devMode = dev === 'on' ? 'on' : dev ? 'off' : '';
  level = lvl;
  alwaysOnline = online;
  browserTtl = ttl;
  rulesState = rules;
  statsState = stats;
}

function connectForm(/** @type {boolean} */ first) {
  return `<div class="fp-card">
    ${first ? '' : '<h2>Add a token</h2><p class="fp-small fp-soft">For another Cloudflare account, e.g. a client’s.</p>'}
    <div class="fp-field"><label>Name</label><input name="label" placeholder="${first ? 'My account' : 'Client name'}"></div>
    <div class="fp-field"><label>API token</label><input name="token" type="password" placeholder="Paste the token" autocomplete="off">
      <span class="fp-hint">Zone → Zone → Read and Zone → Cache Purge → Purge. <a href="${TOKEN_PAGE}">Create a token</a></span></div>
    <button class="primary" data-action="add-token">${icon('Plug')} ${first ? 'Connect' : 'Add token'}</button>
  </div>`;
}

/** The list of sites (side bar), grouped by Cloudflare account when there are several. */
function listView(/** @type {Zone[]} */ zones, /** @type {Clear[]} */ history) {
  const cfAccounts = [...new Set(zones.map((z) => z.cfAccount))];
  const row = (/** @type {Zone} */ z) => {
    const s = stateOf(z);
    const last = history.find((h) => h.zone === z.name);
    const sub = s.dot === 'ok' ? [z.plan, last ? `cleared ${ago(last.at)}` : ''].filter(Boolean).join(' · ') : s.text;
    return `<li data-filter-item="sites" data-filter-text="${esc(`${z.name} ${z.cfAccount} ${s.text}`)}"><button class="fp-item" data-action="site:${esc(z.id)}">
      <span class="fp-dot ${s.dot}"></span>
      <span class="fp-item-main"><span class="fp-item-title">${esc(z.name)}</span><span class="fp-item-sub">${esc(sub)}</span></span>
      <span class="fp-chevron">${icon('ChevronRight')}</span></button></li>`;
  };
  const lists =
    cfAccounts.length > 1
      ? cfAccounts
          .map((a) => {
            const mine = zones.filter((z) => z.cfAccount === a);
            return `<div class="fp-stack" style="gap:6px" data-filter-item="sites" data-filter-text="${esc(`${a} ${mine.map((z) => z.name).join(' ')}`)}"><h3>${esc(a)}</h3><ul class="fp-list">${mine.map(row).join('')}</ul></div>`;
          })
          .join('')
      : `<ul class="fp-list">${zones.map(row).join('')}</ul>`;
  const recent = history.slice(0, 4);
  return `<div class="fp-narrow fp-stack" style="gap:10px">
    ${zones.length > 5 ? '<input type="search" data-filter="sites" placeholder="Search sites…" aria-label="Search sites">' : ''}
    ${lists}
    <p class="fp-small fp-muted" data-filter-empty="sites">No site matches.</p>
    ${
      recent.length
        ? `<h3>Last clears</h3><ul class="fp-list">${recent
            .map((h) => `<li><div class="fp-item-main"><span class="fp-item-title">${esc(h.zone)} · ${esc(h.what)}</span><span class="fp-item-sub">${esc(h.via)}</span></div><span class="fp-small fp-muted">${esc(ago(h.at))}</span></li>`)
            .join('')}</ul>`
        : ''
    }
    <p class="fp-small fp-soft">Right-click files or folders on a server → <b>Clear from Cloudflare cache</b>.</p>
  </div>`;
}

/** The table of all sites (the panel opened wide, in a tab). */
function tableView(/** @type {Zone[]} */ zones, /** @type {Clear[]} */ history) {
  const many = new Set(zones.map((z) => z.cfAccount)).size > 1;
  const attention = (/** @type {Zone} */ z) => z.paused || z.status !== 'active';
  const counts = { all: zones.length, attention: zones.filter(attention).length, notlive: zones.filter((z) => z.status !== 'active').length };
  const pick = zones.filter((z) => (tableFilter === 'all' ? true : tableFilter === 'notlive' ? z.status !== 'active' : attention(z)));
  const chip = (/** @type {'all' | 'attention' | 'notlive'} */ id, /** @type {string} */ label) =>
    `<button class="small ${tableFilter === id ? 'primary' : ''}" data-action="table:${id}">${label} · ${counts[id]}</button>`;
  const rows = pick
    .map((z) => {
      const s = stateOf(z);
      const last = history.find((h) => h.zone === z.name);
      return `<tr data-filter-item="sites" data-filter-text="${esc(`${z.name} ${z.cfAccount} ${s.text}`)}">
        <th scope="row" style="font-weight:600;font-size:12.5px;color:var(--fp-text)">${esc(z.name)}</th>
        ${many ? `<td class="fp-soft">${esc(z.cfAccount)}</td>` : ''}
        <td>${s.badge}</td><td class="fp-soft">${esc(z.plan)}</td>
        <td class="fp-soft">${last ? `${esc(ago(last.at))} · ${esc(last.what)}` : '—'}</td>
        <td class="num"><div class="fp-row nowrap" style="justify-content:flex-end;gap:6px">
          <button class="small" data-action="site:${esc(z.id)}">Open</button>
          ${
            z.status === 'active'
              ? `<button class="small danger" data-action="all:${esc(z.id)}" data-confirm="Clear everything Cloudflare keeps for ${esc(z.name)}? Visitors get fresh files; the first visits are slower." data-confirm-label="Clear everything">Clear everything</button>`
              : ''
          }
        </div></td></tr>`;
    })
    .join('');
  return `<div class="fp-wide fp-stack" style="gap:12px">
    <div class="fp-between"><div class="fp-row">${chip('all', 'All')}${chip('attention', 'Needs attention')}${chip('notlive', 'Not live yet')}</div>
      <input type="search" data-filter="sites" placeholder="Search sites…" aria-label="Search sites" style="max-width:240px"></div>
    <div class="fp-table-box"><table>
      <thead><tr><th scope="col">Site</th>${many ? '<th scope="col">Account</th>' : ''}<th scope="col">Status</th><th scope="col">Plan</th><th scope="col">Last cleared</th><th scope="col" class="num">Actions</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${pick.length ? '' : '<p class="fp-small fp-muted">No site here.</p>'}
    <p class="fp-small fp-muted" data-filter-empty="sites">No site matches.</p>
  </div>`;
}

/**
 * A settings row: a label that explains itself on hover or keyboard focus,
 * and a control at the end. (The tooltip hangs on the row's text box, not
 * on the label, which cuts long words short.)
 */
const row = (/** @type {string} */ label, /** @type {string} */ tip, /** @type {string} */ control) =>
  `<li><div class="fp-item-main tip-start tip-below" tabindex="0" data-tip="${esc(tip)}"><span class="fp-item-title fp-explained">${label}</span></div>${control}</li>`;

const sw = (/** @type {string} */ label, /** @type {boolean} */ on, /** @type {string} */ action, extra = '') =>
  `<button class="fp-switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-action="${action}"${extra}></button>`;

const NEEDS_SETTINGS = '<span class="fp-small fp-muted tip-end tip-below" data-tip="Give the token Zone → Zone Settings → Edit to change this from FilePilot." tabindex="0">Not allowed</span>';

/** The Clear tab: everything, pages or a folder. */
function clearTab(/** @type {Zone} */ zone, /** @type {SiteOptions} */ opts) {
  const tile = (/** @type {string} */ action, /** @type {string} */ ic, /** @type {string} */ label, /** @type {boolean} */ on, extra = '') =>
    `<button class="${on ? 'primary' : ''}" data-action="${action}" ${extra} style="height:52px;flex-direction:column;gap:3px;padding:0 4px;min-width:0;font-size:11.5px">${icon(ic)}${label}</button>`;
  const prod = opts.production ? ' This is a production site.' : '';
  const also = [opts.bothHosts && 'www. and non-www', 'folder pages (/blog/ for /blog/index.html)', opts.versions && '?v= copies', opts.warm && 'then warms them up'].filter(Boolean).join(', ');
  return `<div class="fp-stack" style="gap:10px">
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">
      ${tile('purge-all', 'RefreshCw', 'Everything', false, `data-confirm="Clear everything Cloudflare keeps for ${esc(zone.name)}?${prod} Visitors get fresh files; the first visits are slower." data-confirm-label="Clear everything"`)}
      ${tile('mode:pages', 'FileText', 'Pages', clearMode === 'pages')}
      ${tile('mode:folder', 'Folder', 'A folder', clearMode === 'folder')}
    </div>
    ${
      clearMode === 'pages'
        ? `<textarea name="urls" aria-label="Page or file addresses, one per line" placeholder="https://${esc(zone.name)}/&#10;https://${esc(zone.name)}/css/site.css" style="min-height:58px"></textarea>
           <button data-action="purge-pages">${icon('Send')} Clear these pages</button>`
        : `<input name="folder" aria-label="Folder address" placeholder="https://${esc(zone.name)}/blog/">
           <button data-action="purge-folder">${icon('Send')} Clear this folder</button>`
    }
    <p class="fp-small fp-muted"><span class="fp-explained tip-start tip-below" tabindex="0" data-tip="Clearing a page also clears: ${esc(also)}. Change it under Settings.">What a clear includes</span> · Or right-click files on your server.</p>
  </div>`;
}

/** The Settings tab: Cloudflare's settings of the site, and FilePilot's. */
function settingsTab(/** @type {Zone} */ zone, /** @type {SiteOptions} */ opts) {
  const underAttack = level === 'under_attack';
  const rules = rulesState && rulesState !== 'no-right' ? rulesState.rules : [];
  const ttlSelect =
    browserTtl !== ''
      ? `<select name="ttl" data-action="browser-ttl" aria-label="Browser cache time" style="width:86px;flex-shrink:0;padding:0 6px">${(BROWSER_TTL.some(([v]) => String(v) === browserTtl) ? BROWSER_TTL : [...BROWSER_TTL, [Number(browserTtl), `${browserTtl} s`]])
          .map(([v, label]) => `<option value="${v}"${String(v) === browserTtl ? ' selected' : ''}>${v === 0 ? 'Server’s' : String(label).replace('minutes', 'min')}</option>`)
          .join('')}</select>`
      : NEEDS_SETTINGS;
  const folders =
    rulesState === 'no-right'
      ? `<p class="fp-small fp-muted">To cache whole folders, give the token Zone → Cache Rules → Edit.</p>`
      : `${rules.length ? `<ul class="fp-list">${rules
          .map((r) => `<li><span class="fp-item-main fp-mono">${esc(r.folder)}</span><button class="small quiet" data-action="rule-remove:${esc(r.id)}" data-confirm="Stop caching everything under ${esc(r.folder)} on ${esc(zone.name)}?" data-confirm-label="Stop">Stop</button></li>`)
          .join('')}</ul>` : ''}
        <div class="fp-row nowrap"><input name="rulefolder" placeholder="/assets/" aria-label="Folder to cache whole"><button data-action="rule-add">${icon('Plus')} Add</button></div>`;
  return `<div class="fp-stack" style="gap:14px">
    <div class="fp-stack" style="gap:6px"><h3>On Cloudflare</h3>
      <ul class="fp-list">
        ${row('Pause caching', 'Development Mode: Cloudflare stops caching for 3 hours, so your changes show at once. It ends by itself.', devMode ? sw('Pause caching', devMode === 'on', `dev-${devMode === 'on' ? 'off' : 'on'}`) : NEEDS_SETTINGS)}
        ${row('Under attack', 'Every visitor sees a check page for a few seconds first. For a site being flooded; turning it off goes back to the security level before.', level ? sw('Under attack', underAttack, `attack-${underAttack ? 'off' : 'on'}`, underAttack ? '' : ` data-confirm="Turn on Under attack for ${esc(zone.name)}?${opts.production ? ' This is a production site.' : ''} Every visitor sees a check page for a few seconds; turn it off when the attack is over." data-confirm-label="Turn on"`) : NEEDS_SETTINGS)}
        ${row('Always Online', 'When your server is down, visitors see Cloudflare’s saved copy of your pages.', alwaysOnline ? sw('Always Online', alwaysOnline === 'on', `online-${alwaysOnline === 'on' ? 'off' : 'on'}`) : NEEDS_SETTINGS)}
        ${row('Browser cache', 'How long visitors’ browsers keep files before asking again. “Server’s” follows your server’s own cache headers.', ttlSelect)}
      </ul>
    </div>
    <details${rules.length ? ' open' : ''}><summary><span class="fp-explained" data-tip="Cloudflare normally skips HTML and some other files. A folder here is cached whole, as your server’s cache headers allow. Your other cache rules stay as they are." tabindex="0">Folders cached whole</span>${rules.length ? ` <span class="fp-badge">${rules.length}</span>` : ''}</summary>
      <div class="fp-stack" style="gap:8px">${folders}</div>
    </details>
    <div class="fp-stack" style="gap:6px"><h3>In FilePilot</h3>
      <ul class="fp-list">
        ${row('Clear after changes', 'Files you upload, delete or rename on your servers are cleared from this site a few seconds later (for files FilePilot can tie to the site: the connection’s Website, or the site’s name in the path).', sw('Clear after changes', opts.autoClear, `opt:autoClear:${!opts.autoClear}`))}
        ${row('Warm up after clearing', 'Loads the cleared pages again right away, so the first visitor gets them quickly from Cloudflare.', sw('Warm up after clearing', opts.warm, `opt:warm:${!opts.warm}`))}
        ${row('www. and non-www', `Clears ${esc(zone.name)} and www.${esc(zone.name)} together, as a site usually answers on both.`, sw('www. and non-www', opts.bothHosts, `opt:bothHosts:${!opts.bothHosts}`))}
        ${row('Versioned copies', 'Also clears copies with a query string, like style.css?v=3, which Cloudflare keeps apart.', sw('Versioned copies', opts.versions, `opt:versions:${!opts.versions}`))}
        ${row('Production site', 'Clear everything and Under attack say it is a production site when they ask. Set by itself when you clear files from a connection marked production.', sw('Production site', opts.production, `opt:production:${!opts.production}`))}
      </ul>
    </div>
  </div>`;
}

/** The Activity tab: traffic, the last clears, the folders it learned. */
async function activityTab(/** @type {Zone} */ zone) {
  /** @type {Clear[]} */
  const history = (await readJson('history', [])).filter((/** @type {Clear} */ h) => h.zone === zone.name).slice(0, 8);
  /** @type {Learned[]} */
  const learned = (await readJson('folders', [])).filter((/** @type {Learned} */ l) => l.zoneId === zone.id);
  let stats = '';
  if (typeof statsState === 'string') stats = `<p class="fp-small fp-muted">${esc(statsState)}</p>`;
  else if (statsState) {
    const t = statsState;
    const pct = t.requests ? Math.round((t.cachedRequests / t.requests) * 100) : 0;
    const stat = (/** @type {string} */ value, /** @type {string} */ label, /** @type {string} */ tip) =>
      `<div class="fp-stat" data-tip="${esc(tip)}" tabindex="0"><span class="fp-stat-value">${value}</span><span class="fp-stat-label">${label}</span></div>`;
    stats = `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">
      ${stat(countText(t.requests), 'Requests', 'Every page, file and picture asked for, over the last 7 days.')}
      ${stat(t.requests ? `${pct}%` : '—', 'From cache', 'Requests Cloudflare answered itself, without asking your server.')}
      ${stat(bytesText(t.cachedBytes), 'Data saved', 'Sent by Cloudflare from its cache: your server did not have to send it.')}
      ${stat(countText(t.threats), 'Threats', 'Requests Cloudflare stopped as threats.')}
    </div>`;
  }
  return `<div class="fp-stack" style="gap:14px">
    <div class="fp-stack" style="gap:6px"><h3>Last 7 days</h3>${stats}</div>
    <div class="fp-stack" style="gap:6px"><h3>Last clears</h3>
      ${
        history.length
          ? `<ul class="fp-list">${history
              .map((h) => `<li><div class="fp-item-main"><span class="fp-item-title">${esc(h.what)}</span><span class="fp-item-sub">${esc(h.via)}</span></div><span class="fp-small fp-muted">${esc(ago(h.at))}</span></li>`)
              .join('')}</ul>`
          : '<p class="fp-small fp-muted">Nothing cleared here yet.</p>'
      }
    </div>
    <div class="fp-stack" style="gap:6px"><h3><span class="fp-explained tip-start tip-below" tabindex="0" data-tip="Right-click and automatic clears find this site from a connection’s Website (its settings), or the site’s name in the path. These are folders you told it about.">Folders it learned</span></h3>
      ${
        learned.length
          ? `<ul class="fp-list">${learned
              .map((l) => `<li><div class="fp-item-main"><span class="fp-item-title">${esc(l.server || 'This computer')}</span><span class="fp-item-sub">${esc(l.root)}</span></div><button class="small quiet" data-action="forget:${esc(encodeURIComponent(l.conn))}:${esc(encodeURIComponent(l.root))}">Forget</button></li>`)
              .join('')}</ul>`
          : '<p class="fp-small fp-muted">None: files are found from connections’ websites.</p>'
      }
    </div>
  </div>`;
}

/** One site's page: its name and state, then three tabs. */
async function siteView(/** @type {Zone} */ zone) {
  if (settingsFor !== zone.id) await readSiteSettings(zone);
  const s = stateOf(zone);
  const opts = await siteOptions(zone.id);
  const tab = (/** @type {string} */ id, /** @type {string} */ label) => `<button role="tab" aria-selected="${siteTab === id}" data-action="tab:${id}">${label}</button>`;
  const body = siteTab === 'settings' ? settingsTab(zone, opts) : siteTab === 'activity' ? await activityTab(zone) : clearTab(zone, opts);
  return `<div class="fp-stack" style="gap:12px">
    ${back}
    <div class="fp-stack" style="gap:5px">
      <h1 style="overflow-wrap:anywhere">${esc(zone.name)}</h1>
      <div class="fp-row" style="gap:6px">${s.badge}${opts.production ? '<span class="fp-badge warn" data-tip="Marked as a production site: clearing everything asks twice." tabindex="0">Production</span>' : ''}<span class="fp-small fp-muted">${esc([zone.plan, zone.cfAccount].filter(Boolean).join(' · '))}</span></div>
    </div>
    ${
      zone.status !== 'active'
        ? `<div class="fp-notice warn">${icon('TriangleAlert')}<div><span class="fp-explained" tabindex="0" data-tip="The domain’s nameservers still point to your host, so visitors don’t go through Cloudflare and clearing changes nothing for them.">Not live on Cloudflare yet</span> · <a href="${FINISH_SETUP}">How to finish</a></div></div>`
        : ''
    }
    ${zone.paused ? `<div class="fp-notice info">${icon('Info')}<div>Paused in Cloudflare: visitors reach your server directly.</div></div>` : ''}
    ${say()}
    <div class="fp-tabs" role="tablist" aria-label="${esc(zone.name)}">${tab('clear', 'Clear')}${tab('settings', 'Settings')}${tab('activity', 'Activity')}</div>
    ${body}
  </div>`;
}

/** The tokens: one per Cloudflare account. */
async function tokensView(/** @type {Zone[]} */ zones) {
  const list = await accounts();
  const problems = zoneCache ? zoneCache.problems : [];
  return `<div class="fp-stack" style="gap:12px">
    ${back}
    <h1>Tokens</h1>
    <p class="fp-small fp-soft">One API token per Cloudflare account. The sites of all of them show together; each site uses the token that reaches it.</p>
    ${say()}
    <ul class="fp-list">${list
      .map((a) => {
        const p = problems.find((x) => x.account.id === a.id);
        const n = zones.filter((z) => z.accountId === a.id).length;
        return `<li><span class="fp-tile ${p ? 'error' : 'ok'}">${icon(p ? 'CircleAlert' : 'KeyRound')}</span><div class="fp-item-main"><span class="fp-item-title">${esc(a.label)}</span>
          <span class="fp-item-sub" style="white-space:normal">${esc(p ? p.message : plural(n, 'site'))}</span></div>
          <button class="small danger" data-action="remove-token:${esc(a.id)}" data-confirm="Remove the token “${esc(a.label)}” from FilePilot? Its sites leave the list. The token itself stays in Cloudflare." data-confirm-label="Remove">Remove</button></li>`;
      })
      .join('')}</ul>
    ${connectForm(false)}
  </div>`;
}

FilePilotAPI.registerPanel('sites', {
  title: 'Cloudflare',
  icon: 'Cloud',
  render: async () => {
    if (!(await accounts()).length) {
      view = 'list';
      return `${say()}<div class="fp-empty">${icon('Cloud')}<h2>Connect Cloudflare</h2>
        <p>Paste an API token, and your Cloudflare sites show here. FilePilot keeps the token in your system’s keychain.</p></div>${connectForm(true)}`;
    }
    const { zones, problems } = await loadZones();
    if (view === 'tokens') return tokensView(zones);
    const zone = view === 'site' ? zones.find((z) => z.id === shown) : undefined;
    if (zone) return siteView(zone);
    view = 'list';
    /** @type {Clear[]} */
    const history = await readJson('history', []);
    const broken = problems.length
      ? `<div class="fp-notice error">${icon('CircleAlert')}<div>${problems.map((p) => `<b>${esc(p.account.label)}</b>: ${esc(p.message)}`).join('<br>')}</div></div>`
      : '';
    const top = `<div class="fp-between"><span class="fp-row nowrap" style="gap:7px;min-width:0"><span class="fp-dot ${problems.length ? 'warn' : 'ok'}"></span><span class="fp-truncate" title="${problems.length ? 'Some tokens do not work' : 'Connected to Cloudflare'}"><b>${plural(zones.length, 'site')}</b></span></span>
      <span class="fp-row nowrap" style="gap:2px"><button class="quiet small icon" data-action="refresh" aria-label="Refresh" title="Refresh">${icon('RefreshCw')}</button><button class="quiet small" data-action="tokens">${icon('KeyRound')} Tokens</button></span></div>`;
    if (!zones.length) {
      return `${say()}${top}${broken}<div class="fp-empty">${icon('CloudOff')}<h2>No sites for ${problems.length ? 'working tokens' : 'this token'}</h2><p>In Cloudflare, edit the token: Zone Resources → Include → your sites.</p></div>`;
    }
    return `${say()}${top}${broken}${listView(zones, history)}${tableView(zones, history)}`;
  },
  onAction: async (action, values) => {
    notice = null;
    try {
      if (action === 'add-token') {
        const token = String(values.token || '').trim();
        if (!token) {
          notice = { kind: 'error', text: 'Paste the token first' };
          return;
        }
        const a = await addAccount(String(values.label || ''), token);
        const { zones, problems } = await loadZones(true);
        const p = problems.find((x) => x.account.id === a.id);
        if (p) notice = { kind: 'error', text: `${a.label}: ${p.message}` };
        else {
          notice = { kind: 'ok', text: `${a.label} connected: ${plural(zones.filter((z) => z.accountId === a.id).length, 'site')}` };
          if (!(await setting('zone')) && zones[0]) await FilePilotAPI.saveSetting('zone', zones[0].id);
        }
      } else if (action.startsWith('remove-token:')) {
        await removeAccount(action.slice('remove-token:'.length));
        notice = { kind: 'ok', text: 'Token removed' };
      } else if (action === 'tokens') {
        view = 'tokens';
      } else if (action === 'list') {
        view = 'list';
      } else if (action === 'refresh') {
        await loadZones(true);
        settingsFor = '';
      } else if (action.startsWith('table:')) {
        tableFilter = /** @type {any} */ (action.slice(6));
      } else if (action.startsWith('site:')) {
        view = 'site';
        shown = action.slice(5);
        clearMode = 'pages';
        siteTab = 'clear';
      } else if (action.startsWith('tab:')) {
        siteTab = /** @type {any} */ (action.slice(4));
      } else if (action.startsWith('opt:')) {
        const [, key, value] = action.split(':');
        if (!['autoClear', 'warm', 'bothHosts', 'versions', 'production'].includes(key)) return;
        await setSiteOption(shown, /** @type {keyof SiteOptions} */ (key), value === 'true');
      } else if (action.startsWith('mode:')) {
        clearMode = action === 'mode:folder' ? 'folder' : 'pages';
      } else if (action.startsWith('all:')) {
        const zone = await findZone(action.slice(4));
        await purgeEverything(zone);
        await remember(zone, 'Everything', 'Cloudflare panel');
        notice = { kind: 'ok', text: `Cleared everything Cloudflare keeps for ${zone.name}` };
      } else if (action.startsWith('forget:')) {
        const [, conn, root] = action.split(':').map((x) => decodeURIComponent(x));
        /** @type {Learned[]} */
        const learned = await readJson('folders', []);
        await FilePilotAPI.saveSetting('folders', JSON.stringify(learned.filter((l) => !(l.conn === conn && l.root === root))));
        notice = { kind: 'ok', text: 'Forgotten: right-click there asks again' };
      } else {
        const zone = await findZone(shown);
        if (action === 'purge-all') {
          await purgeEverything(zone);
          await remember(zone, 'Everything', 'Cloudflare panel');
          const opts = await siteOptions(zone.id);
          const warmed = opts.warm ? await warmUp(zone, await sitePages(zone)) : 0;
          notice = { kind: 'ok', text: `Cleared everything Cloudflare keeps for ${zone.name}${opts.warm ? `; warmed up ${plural(warmed, 'page')}` : ''}` };
        } else if (action === 'purge-pages' || action === 'purge-folder') {
          const folders = action === 'purge-folder';
          const lines = (folders ? [String(values.folder || '')] : String(values.urls || '').split(/\r?\n/)).map((u) => u.trim()).filter(Boolean);
          const isUrl = (/** @type {string} */ u) => /^https?:\/\/[^\s/]+/i.test(u) && !/\s/.test(u);
          const urls = lines.filter(isUrl);
          const skipped = lines.length - urls.length;
          if (!urls.length) throw new Error('No addresses to clear: they start with https://');
          await clearSet(zone, folders ? [] : urls, folders ? urls : [], await siteOptions(zone.id));
          const what = plural(urls.length, folders ? 'folder' : 'address', folders ? 'folders' : 'addresses');
          await remember(zone, what, 'Cloudflare panel');
          notice = { kind: 'ok', text: `Cleared ${what}${skipped ? `; left out ${skipped} line(s) that are not addresses` : ''}` };
        } else if (action === 'dev-on' || action === 'dev-off') {
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/development_mode`, { method: 'PATCH', body: { value: action === 'dev-on' ? 'on' : 'off' } });
          devMode = r && r.value === 'on' ? 'on' : 'off';
          await remember(zone, devMode === 'on' ? 'Caching paused (3 h)' : 'Caching on again', 'Cloudflare panel');
          notice = { kind: 'ok', text: devMode === 'on' ? 'Caching paused for 3 hours: your changes show at once' : 'Caching is on again' };
        } else if (action === 'attack-on') {
          if (level && level !== 'under_attack') await FilePilotAPI.saveSetting(`level-before-${zone.id}`, level);
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/security_level`, { method: 'PATCH', body: { value: 'under_attack' } });
          level = (r && r.value) || 'under_attack';
          await remember(zone, 'Under attack on', 'Cloudflare panel');
          notice = { kind: 'ok', text: 'Under attack is on: visitors are checked before they reach the site' };
        } else if (action === 'online-on' || action === 'online-off') {
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/always_online`, { method: 'PATCH', body: { value: action === 'online-on' ? 'on' : 'off' } });
          alwaysOnline = r && r.value === 'on' ? 'on' : 'off';
          notice = { kind: 'ok', text: alwaysOnline === 'on' ? 'Always Online is on' : 'Always Online is off' };
        } else if (action === 'browser-ttl') {
          const ttl = Number(values.ttl);
          if (!BROWSER_TTL.some(([v]) => v === ttl)) throw new Error('Choose a browser cache time from the list');
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/browser_cache_ttl`, { method: 'PATCH', body: { value: ttl } });
          browserTtl = String(r && r.value !== undefined ? r.value : ttl);
          notice = { kind: 'ok', text: `Browser cache: ${(BROWSER_TTL.find(([v]) => v === ttl) || [0, ''])[1]}` };
        } else if (action === 'rule-add') {
          const folder = folderPath(String(values.rulefolder || ''));
          await addFolderRule(zone, folder);
          rulesState = await folderRules(zone);
          await remember(zone, `Cache everything under ${folder}`, 'Cloudflare panel');
          notice = { kind: 'ok', text: `Everything under ${folder} is cached now. Clear that folder to start fresh.` };
        } else if (action.startsWith('rule-remove:')) {
          await removeFolderRule(zone, action.slice('rule-remove:'.length));
          rulesState = await folderRules(zone);
          notice = { kind: 'ok', text: 'That folder is cached as usual again' };
        } else if (action === 'attack-off') {
          const before = (await setting(`level-before-${zone.id}`)) || 'medium';
          const r = await cf(zone.accountId, `/zones/${zone.id}/settings/security_level`, { method: 'PATCH', body: { value: before } });
          level = (r && r.value) || before;
          await remember(zone, 'Under attack off', 'Cloudflare panel');
          notice = { kind: 'ok', text: `Under attack is off (security level back to ${level})` };
        }
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      const which = action.startsWith('dev-')
        ? 'pause caching'
        : action.startsWith('attack-')
          ? 'switch Under attack'
          : action.startsWith('online-')
            ? 'switch Always Online'
            : action === 'browser-ttl'
              ? 'change the browser cache'
              : '';
      const rules = action.startsWith('rule-') && /not allowed/.test(text);
      notice = {
        kind: 'error',
        text: rules ? 'The token may not change cache rules: give it Zone → Cache Rules → Edit' : which && /not allowed/.test(text) ? `The token may not ${which}: give it Zone → Zone Settings → Edit` : text,
      };
    }
  },
});
