// Tor: built by scripts/bundle.mjs from plugins/tor/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── plugins/tor/src/parse.js ──────────────────────────────────────────────────

// Reading what Tor says: how far it has started, what went wrong; the route FilePilot sends connections on.

/** A new SOCKS user name: Tor gives it a circuit of its own, so a new exit address. */
function newCircuit() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `filepilot-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** How far Tor got, from its log lines: { percent, text } of the last "Bootstrapped" line. */
function bootstrap(lines) {
  let found = null;
  for (const line of lines || []) {
    const m = /Bootstrapped (\d+)%(?: \([^)]*\))?:?\s*(.*)$/.exec(line);
    if (m) found = { percent: Number(m[1]), text: m[2].trim() };
  }
  return found;
}

/** Why Tor stopped, from its last lines (its own words, the useful part). */
function torProblem(lines) {
  const bad = (lines || []).filter((l) => /\[(err|warn)\]/i.test(l)).map((l) => l.replace(/^.*\[(err|warn)\]\s*/i, ''));
  if (bad.some((l) => /Address already in use|Could not bind/i.test(l))) return 'The port is taken by another program: change the port in the settings.';
  return bad.slice(-2).join(' ') || (lines || []).slice(-1)[0] || 'Tor stopped.';
}

/** The route FilePilot gets. */
function routeOf(port, circuit, scope, chosen) {
  return { label: 'Tor', host: '127.0.0.1', port, username: circuit, password: 'filepilot', all: scope === 'all', connections: scope === 'all' ? [] : chosen };
}

// ── plugins/tor/src/tor.js ────────────────────────────────────────────────────

// Tor itself: finding one that runs (Tor Browser, a service) or starting our own, the route, a new address.

const PANEL = 'tor';
const BROWSER_PORT = 9150;
const SERVICE_PORT = 9050;
const CHECK_URL = 'https://check.torproject.org/api/ip';

const TOR_PLACES = {
  windows: [
    'tor',
    '%USERPROFILE%\\Desktop\\Tor Browser\\Browser\\TorBrowser\\Tor\\tor.exe',
    '%USERPROFILE%\\OneDrive\\Desktop\\Tor Browser\\Browser\\TorBrowser\\Tor\\tor.exe',
    '%LOCALAPPDATA%\\Tor Browser\\Browser\\TorBrowser\\Tor\\tor.exe',
    '%ProgramFiles%\\Tor Browser\\Browser\\TorBrowser\\Tor\\tor.exe',
    '%ProgramFiles%\\Tor\\tor.exe',
    '%USERPROFILE%\\scoop\\apps\\tor\\current\\tor\\tor.exe',
    '%ProgramData%\\chocolatey\\bin\\tor.exe',
  ],
  mac: ['/Applications/Tor Browser.app/Contents/MacOS/Tor/tor', '/opt/homebrew/bin/tor', '/usr/local/bin/tor', 'tor'],
  linux: ['tor', '/usr/bin/tor', '/usr/sbin/tor', '~/tor-browser/Browser/TorBrowser/Tor/tor', '~/.local/share/torbrowser/tbb/x86_64/tor-browser/Browser/TorBrowser/Tor/tor'],
};

// ── State ────────────────────────────────────────────────────────────────

/** @type {{ phase: 'off' | 'starting' | 'on' | 'error', source: string | null, port: number, percent: number, text: string, ip: string | null, isTor: boolean | null, checked: number, problem: string | null, note: string | null, busy: boolean }} */
const state = { phase: 'off', source: null, port: 0, percent: 0, text: '', ip: null, isTor: null, checked: 0, problem: null, note: null, busy: false };

const get = async (/** @type {string} */ k) => FilePilotAPI.getSetting(k);
const save = (/** @type {string} */ k, /** @type {unknown} */ v) => FilePilotAPI.saveSetting(k, typeof v === 'string' ? v : JSON.stringify(v));

async function scope() {
  return (await get('scope')) === 'chosen' ? 'chosen' : 'all';
}
async function chosen() {
  try {
    const list = JSON.parse((await get('chosen')) || '[]');
    return Array.isArray(list) ? list.map(String) : [];
  } catch (_) {
    return [];
  }
}
async function circuit() {
  let c = await get('circuit');
  if (!c) {
    c = newCircuit();
    await save('circuit', c);
  }
  return c;
}

const refresh = () => FilePilotAPI.refreshPanel(PANEL);

async function applyRoute() {
  await FilePilotAPI.setRoute(routeOf(state.port, await circuit(), await scope(), await chosen()));
}

/** Which address do servers see through Tor? */
async function checkAddress() {
  try {
    const r = await FilePilotAPI.http(CHECK_URL, { viaRoute: true });
    const v = JSON.parse(r.body);
    state.ip = String(v.IP || '') || null;
    state.isTor = v.IsTor === true;
    state.checked = Date.now();
  } catch (e) {
    state.ip = null;
    state.isTor = null;
    state.note = `Could not ask which address servers see: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Tor is ready: open connections it carries move onto it. */
async function ready() {
  state.phase = 'on';
  state.percent = 100;
  await checkAddress();
  const r = await FilePilotAPI.reconnect().catch((e) => ({ reconnected: 0, failed: [e instanceof Error ? e.message : String(e)] }));
  state.note = r.failed.length ? `Not reconnected: ${r.failed.join('; ')}` : r.reconnected ? `${r.reconnected} open connection${r.reconnected === 1 ? '' : 's'} moved onto Tor.` : state.note;
  refresh();
}

let watching = false;
/** Follow FilePilot's own Tor until it has a circuit (or stops). */
function watch() {
  if (watching) return;
  watching = true;
  // Whatever goes wrong in a tick, the watch ends with it (else a later start would never be followed).
  const tick = () =>
    step().catch((e) => {
      watching = false;
      state.phase = 'error';
      state.problem = `Tor stopped being followed: ${e instanceof Error ? e.message : String(e)}`;
      refresh();
    });
  const step = async () => {
    if (state.phase !== 'starting' || state.source !== 'own') {
      watching = false;
      return;
    }
    const st = await FilePilotAPI.programStatus('tor').catch(() => null);
    const b = bootstrap(st && st.lines);
    if (b) {
      state.percent = b.percent;
      state.text = b.text;
    }
    if (!st || !st.running) {
      watching = false;
      state.phase = 'error';
      state.problem = `Tor stopped: ${torProblem(st && st.lines)}`;
      refresh();
      return;
    }
    if (b && b.percent >= 100) {
      watching = false;
      await ready();
      return;
    }
    refresh();
    setTimeout(tick, 1000);
  };
  setTimeout(tick, 600);
}

/** Find Tor: one already running (Tor Browser, a service), else start FilePilot's own. */
async function start() {
  if (state.busy) return;
  state.busy = true;
  state.problem = null;
  state.note = null;
  try {
    const source = (await get('source')) || 'auto';
    const ownPort = Number(await get('port')) || 9350;
    let port = 0;
    let found = '';
    if (source === 'browser' || source === 'auto') {
      if (await FilePilotAPI.probeProxy(BROWSER_PORT)) [port, found] = [BROWSER_PORT, 'browser'];
      else if (source === 'browser') throw new Error('Tor Browser is not open: open it and connect, then turn this on.');
    }
    if (!port && (source === 'service' || source === 'auto')) {
      if (await FilePilotAPI.probeProxy(SERVICE_PORT)) [port, found] = [SERVICE_PORT, 'service'];
      else if (source === 'service') throw new Error('No Tor service answers on port 9050.');
    }
    if (!port) {
      const running = await FilePilotAPI.programStatus('tor').catch(() => null);
      // A Tor already answers on our port (left from an earlier run, or started by hand): use it.
      if (!(running && running.running) && (await FilePilotAPI.probeProxy(ownPort))) {
        state.port = ownPort;
        state.source = 'there';
        await applyRoute();
        await save('on', 'true');
        await ready();
        return;
      }
      if (!(running && running.running)) {
        const set = ((await get('program')) || '').trim();
        const tor = await FilePilotAPI.findProgram(set ? [set] : TOR_PLACES[FilePilotAPI.platform] || TOR_PLACES.linux);
        if (!tor) {
          throw new Error(
            set
              ? `The Tor program set in the settings is not there: ${set}`
              : 'Tor is not on this computer. Install Tor Browser (and open it), or the Tor Expert Bundle, or choose tor.exe in the settings.',
          );
        }
        const folder = await FilePilotAPI.dataFolder();
        await FilePilotAPI.startProgram('tor', tor.path, ['--SocksPort', `127.0.0.1:${ownPort}`, '--DataDirectory', `${folder}/tor-data`, '--ClientOnly', '1', '--Log', 'notice stdout', '--ignore-missing-torrc']);
      }
      [port, found] = [ownPort, 'own'];
    }
    state.port = port;
    state.source = found;
    // The route at once: while Tor gets ready, the connections it carries wait rather than go without it.
    await applyRoute();
    await save('on', 'true');
    if (found === 'own') {
      state.phase = 'starting';
      state.percent = 0;
      state.text = 'Starting';
      watch();
    } else {
      await ready();
    }
  } catch (e) {
    state.phase = 'error';
    state.problem = e instanceof Error ? e.message : String(e);
  } finally {
    state.busy = false;
    refresh();
  }
}

async function stop() {
  state.busy = true;
  try {
    await FilePilotAPI.setRoute(null);
    await save('on', 'false');
    if (state.source === 'own') await FilePilotAPI.stopProgram('tor').catch(() => false);
    const r = await FilePilotAPI.reconnect().catch(() => ({ reconnected: 0 }));
    Object.assign(state, { phase: 'off', source: null, port: 0, percent: 0, ip: null, isTor: null, problem: null });
    state.note = r.reconnected ? `${r.reconnected} open connection${r.reconnected === 1 ? '' : 's'} now connect${r.reconnected === 1 ? 's' : ''} directly again.` : null;
  } finally {
    state.busy = false;
    refresh();
  }
}

/** A new circuit: a new exit address for the connections Tor carries. */
async function newAddress() {
  if (state.phase !== 'on') throw new Error('Turn Tor on first.');
  const before = state.ip;
  await save('circuit', newCircuit());
  await applyRoute();
  const r = await FilePilotAPI.reconnect({ renew: true });
  await checkAddress();
  state.note =
    (state.ip && state.ip === before ? 'Tor chose the same exit again: ask once more for another.' : 'New address.') +
    (r.reconnected ? ` ${r.reconnected} open connection${r.reconnected === 1 ? '' : 's'} moved onto it.` : '');
  refresh();
  return state.ip;
}

/** The connections it carries changed: the route follows, open ones move. */
async function changedScope() {
  if (state.phase === 'on' || state.phase === 'starting') {
    await applyRoute();
    if (state.phase === 'on') {
      const r = await FilePilotAPI.reconnect();
      if (r.failed.length) state.note = `Not reconnected: ${r.failed.join('; ')}`;
    }
  }
}

// ── shared/html.js (esc, icon) ────────────────────────────────────────────────

// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** One of FilePilot's icons, by its Lucide name (e.g. "RefreshCw"). */
const icon = (name) => `<i data-icon="${name}"></i>`;

// ── plugins/tor/src/panel.js ──────────────────────────────────────────────────

// The Tor side panel.

const switchHtml = (/** @type {boolean} */ on, /** @type {string} */ label, /** @type {string} */ action, disabled = false) =>
  `<button class="fp-switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-action="${action}"${disabled ? ' disabled' : ''}></button>`;

const SOURCE_TEXT = {
  browser: `Tor Browser’s Tor (port ${BROWSER_PORT}): keep Tor Browser open.`,
  service: `The Tor service on this computer (port ${SERVICE_PORT}).`,
  own: 'Tor started by FilePilot; it stops when FilePilot closes.',
  there: 'A Tor that was already running on this port (FilePilot did not start it, so it keeps running when Tor is turned off).',
};

async function render() {
  const sc = await scope();
  const ch = await chosen();
  const list = await FilePilotAPI.connections();
  const on = state.phase === 'on' || state.phase === 'starting';
  // Tor failed while it was on: the route stays (its connections wait), so it can still be turned off.
  const held = state.phase === 'error' && (await get('on')) === 'true';
  const head =
    held
      ? `<div class="fp-row">${icon('CircleAlert')}<h2 style="margin:0">Tor is not running</h2></div><div class="fp-hint">The connections it carries wait until it runs again, or until you turn it off.</div>`
      : state.phase === 'on'
      ? `<div class="fp-row">${icon('CircleCheck')}<h2 style="margin:0">Tor is on</h2><span class="fp-badge ok"><span class="fp-dot ok"></span> Protected</span></div>`
      : state.phase === 'starting'
        ? `<div class="fp-row">${icon('RefreshCw')}<h2 style="margin:0">Starting Tor… ${state.percent}%</h2></div><div class="fp-hint">${esc(state.text)}</div>`
        : `<div class="fp-row">${icon('Waypoints')}<h2 style="margin:0">Tor is off</h2></div>`;
  const addr =
    state.phase === 'on'
      ? `<div class="fp-grid">
          <div class="fp-stat"><span class="fp-stat-value fp-mono">${esc(state.ip || '…')}</span><span class="fp-stat-label">${state.isTor === false ? 'Not a Tor address!' : 'Servers see this address'}</span></div>
          <div class="fp-stat"><span class="fp-stat-value">${sc === 'all' ? 'All' : ch.length}</span><span class="fp-stat-label">${sc === 'all' ? 'connections through Tor' : `connection${ch.length === 1 ? '' : 's'} through Tor`}</span></div>
        </div>`
      : '';
  const buttons = on
    ? `<div class="fp-row">
        <button class="primary" data-action="new" ${state.phase !== 'on' || state.busy ? 'disabled' : ''}>${icon('RefreshCw')} New address</button>
        <button data-action="check" ${state.phase !== 'on' ? 'disabled' : ''}>${icon('Search')} Check</button>
        <span class="fp-spacer"></span>
        <button data-action="off" ${state.busy ? 'disabled' : ''}>${icon('Power')} Turn off</button>
      </div>`
    : `<div class="fp-row"><button class="primary" data-action="on" ${state.busy ? 'disabled' : ''}>${icon('Power')} ${held ? 'Try again' : 'Turn Tor on'}</button>${
        held ? `<span class="fp-spacer"></span><button data-action="off" ${state.busy ? 'disabled' : ''}>${icon('Power')} Turn off</button>` : ''
      }</div>`;
  const problem = state.problem
    ? `<div class="fp-notice error">${icon('CircleAlert')}<div>${esc(state.problem)}${/not on this computer|Tor Browser is not open/.test(state.problem) ? ' <a href="https://www.torproject.org/download/">torproject.org/download</a>' : ''}</div></div>`
    : '';
  const note = state.note ? `<div class="fp-notice info">${icon('Info')}<div>${esc(state.note)}</div></div>` : '';
  const rows = list
    .map((c) => {
      const through = sc === 'all' ? c.routable : ch.includes(c.id);
      return `<li><div class="fp-item-main"><div class="fp-item-title">${esc(c.name)}</div><div class="fp-item-sub">${esc(c.protocol.toUpperCase())}${c.routable ? '' : ' · cannot go through Tor'}</div></div>
        ${switchHtml(through, `${c.name} through Tor`, `conn:${esc(c.id)}`, sc === 'all' || !c.routable)}</li>`;
    })
    .join('');
  return `${head}${problem}${note}
    <div class="fp-card">
      ${state.source ? `<div class="fp-hint">${esc(SOURCE_TEXT[state.source] || '')}</div>` : '<div class="fp-hint">Servers see a Tor address instead of yours, for the connections you choose.</div>'}
      ${addr}
      ${buttons}
    </div>
    <div class="fp-card">
      <div class="fp-between"><div class="fp-card-title">All connections</div>${switchHtml(sc === 'all', 'All connections through Tor', 'scope')}</div>
      <div class="fp-hint">${sc === 'all' ? 'Every connection goes through Tor while it is on, also new ones.' : 'Only the ones switched on below.'}</div>
      ${list.length ? `<ul class="fp-list">${rows}</ul>` : '<div class="fp-hint">No saved connections yet.</div>'}
    </div>
    <div class="fp-notice warn">${icon('TriangleAlert')}<div>While Tor is on, these connections never connect without it: if Tor is not running they wait. Many hosts block Tor addresses; if a server refuses, switch that connection off here. Tor is slower than your own connection.</div></div>`;
}

FilePilotAPI.registerPanel(PANEL, {
  title: 'Tor',
  icon: 'Waypoints',
  render,
  onAction: async (action) => {
    state.note = null;
    if (action === 'on') await start();
    else if (action === 'off') await stop();
    else if (action === 'new') await newAddress().catch((e) => (state.note = String(e.message || e)));
    else if (action === 'check') {
      await checkAddress();
    } else if (action === 'scope') {
      await save('scope', (await scope()) === 'all' ? 'chosen' : 'all');
      await changedScope();
    } else if (action.startsWith('conn:')) {
      const id = action.slice(5);
      const list = await chosen();
      await save('chosen', list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
      await changedScope();
    }
  },
});

// ── plugins/tor/src/main.js ───────────────────────────────────────────────────

// Tor for FilePilot: send the connections you choose (or all) through Tor,
// so servers see a Tor address instead of yours, with a new address when you
// ask. It uses Tor Browser's Tor when it is open (or a Tor service), else it
// starts its own Tor while FilePilot runs. While Tor is on, the connections
// it carries never connect without it: FilePilot refuses them until Tor
// answers. New address: Tor gives each SOCKS user name its own circuit.

FilePilotAPI.registerSetting('source', {
  label: 'Which Tor',
  type: 'select',
  default: 'auto',
  options: [
    { value: 'auto', label: 'The one running, else start one (Tor Browser, a Tor service, or FilePilot’s own)' },
    { value: 'browser', label: 'Tor Browser’s (keep Tor Browser open)' },
    { value: 'service', label: 'A Tor service on this computer (port 9050)' },
    { value: 'own', label: 'Start Tor in the background while FilePilot runs' },
  ],
  group: 'Tor',
});
FilePilotAPI.registerSetting('program', {
  label: 'Tor program',
  type: 'program',
  placeholder: 'Found by itself (Tor Browser or the Tor Expert Bundle)',
  help: 'tor.exe of the Tor Expert Bundle or of Tor Browser, for when FilePilot starts Tor itself.',
  link: { label: 'Get Tor', url: 'https://www.torproject.org/download/tor/' },
  group: 'Tor',
});
FilePilotAPI.registerSetting('port', {
  label: 'Port of FilePilot’s own Tor',
  type: 'number',
  default: 9350,
  help: 'On this computer only. Change it if another program uses it.',
  group: 'Tor',
});

// ── Commands and workflow blocks ─────────────────────────────────────────

FilePilotAPI.registerCommand('on', async () => {
  await start();
  if (state.phase === 'error') return { status: 'error', message: state.problem || 'Tor did not start' };
  return state.phase === 'starting' ? 'Starting Tor: the connections it carries wait until it is ready' : `Tor is on${state.ip ? `: servers see ${state.ip}` : ''}`;
});
FilePilotAPI.registerCommand('off', async () => {
  await stop();
  return 'Tor is off: connections go directly again';
});
FilePilotAPI.registerCommand('new', async () => {
  const ip = await newAddress();
  return ip ? `New Tor address: ${ip}` : 'New Tor circuit';
});

FilePilotAPI.registerStep('new-address', async (params, ctx) => {
  if (state.phase !== 'on') throw new Error('Tor is not on: turn it on in its panel first');
  const ip = await newAddress();
  await ctx.log(`Servers now see ${ip || 'a new Tor address'}`);
  return ip ? `New Tor address: ${ip}` : 'New Tor circuit';
});

FilePilotAPI.registerStep('check', async (params, ctx) => {
  if (state.phase !== 'on') return { status: 'error', message: 'Tor is not on' };
  await checkAddress();
  if (state.isTor === null) return { status: 'error', message: state.note || 'Could not ask which address servers see' };
  if (!state.isTor) return { status: 'error', message: `Not going through Tor${state.ip ? ` (servers see ${state.ip})` : ''}` };
  await ctx.log(`Through Tor: servers see ${state.ip}`);
  return `Through Tor: ${state.ip}`;
});

FilePilotAPI.registerCheck(async () => {
  const lines = [];
  if (await FilePilotAPI.probeProxy(BROWSER_PORT)) lines.push(`Tor Browser’s Tor answers (port ${BROWSER_PORT}).`);
  if (await FilePilotAPI.probeProxy(SERVICE_PORT)) lines.push(`A Tor service answers (port ${SERVICE_PORT}).`);
  const set = ((await get('program')) || '').trim();
  const tor = await FilePilotAPI.findProgram(set ? [set] : TOR_PLACES[FilePilotAPI.platform] || TOR_PLACES.linux);
  if (tor) lines.push(`Tor program: ${tor.path}`);
  if (!lines.length) return { ok: false, message: 'No Tor found: install Tor Browser or the Tor Expert Bundle, or choose tor.exe above.' };
  return { message: 'Tor can be used.', details: lines };
});

// Tor was on when FilePilot closed: on again (the connections it carries wait for it meanwhile).
(async () => {
  if ((await get('on')) === 'true') await start();
})().catch(() => {
  /* the panel says what went wrong when it is opened */
});

if (typeof module !== 'undefined') module.exports = { newCircuit, bootstrap, torProblem, routeOf, TOR_PLACES };
