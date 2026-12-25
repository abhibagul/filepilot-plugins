// Tor itself: finding one that runs (Tor Browser, a service) or starting our own, the route, a new address.

import { bootstrap, newCircuit, routeOf, torProblem } from './parse.js';

export const PANEL = 'tor';
export const BROWSER_PORT = 9150;
export const SERVICE_PORT = 9050;
const CHECK_URL = 'https://check.torproject.org/api/ip';

export const TOR_PLACES = {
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
export const state = { phase: 'off', source: null, port: 0, percent: 0, text: '', ip: null, isTor: null, checked: 0, problem: null, note: null, busy: false };

export const get = async (/** @type {string} */ k) => FilePilotAPI.getSetting(k);
export const save = (/** @type {string} */ k, /** @type {unknown} */ v) => FilePilotAPI.saveSetting(k, typeof v === 'string' ? v : JSON.stringify(v));

export async function scope() {
  return (await get('scope')) === 'chosen' ? 'chosen' : 'all';
}
export async function chosen() {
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
export async function checkAddress() {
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
export async function start() {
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

export async function stop() {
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
export async function newAddress() {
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
export async function changedScope() {
  if (state.phase === 'on' || state.phase === 'starting') {
    await applyRoute();
    if (state.phase === 'on') {
      const r = await FilePilotAPI.reconnect();
      if (r.failed.length) state.note = `Not reconnected: ${r.failed.join('; ')}`;
    }
  }
}
