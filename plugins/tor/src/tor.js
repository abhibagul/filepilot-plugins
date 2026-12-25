// Tor itself: finding one that runs (Tor Browser, a service) or starting our own, the route, a new address,
// watching that Tor still answers while it is on, the exit's country, other addresses for a server that refuses Tor.

import { plural } from '../../../shared/format.js';
import { BUILTIN_BRIDGES, bootstrap, bridgeArgs, bridgeLines, builtinFrom, cleanCountries, countryName, exitArgs, folderOf, newCircuit, pathFrom, routeOf, torProblem } from './parse.js';

export const PANEL = 'tor';
export const BROWSER_PORT = 9150;
export const SERVICE_PORT = 9050;
const CHECK_URL = 'https://check.torproject.org/api/ip';
/** The Tor Project's list of relays: the exit's country and name (asked through Tor). */
const RELAYS_URL = 'https://onionoo.torproject.org/details';
/** The Tor Project's built-in bridges (asked through Tor only, never directly). */
const BRIDGES_URL = 'https://bridges.torproject.org/moat/circumvention/builtin';
/** How often Tor is asked whether it still answers: while on, and while connections wait for it. */
export const WATCH_ON_MS = 30000;
export const WATCH_WAITING_MS = 10000;
/** New circuits tried for a server that refuses Tor, a round. */
export const TRIES = 3;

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

/**
 * phase: off, starting (FilePilot's own Tor getting ready), on, waiting (Tor stopped answering while on: the
 * connections it carries wait), error. exit: the exit relay servers see ({ countryName, nickname }).
 * tried: the last "try other addresses" ({ rounds: [{ ip, country }], results: { id: [ok…] }, names, errors, running }).
 */
export const state = { phase: 'off', source: null, port: 0, percent: 0, text: '', line: '', ip: null, isTor: null, checked: 0, exit: null, problem: null, note: null, busy: false, lost: '', events: [], tried: null };

export const get = async (/** @type {string} */ k) => FilePilotAPI.getSetting(k);
export const save = (/** @type {string} */ k, /** @type {unknown} */ v) => FilePilotAPI.saveSetting(k, typeof v === 'string' ? v : JSON.stringify(v));

async function list(key) {
  try {
    const v = JSON.parse((await get(key)) || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

export async function scope() {
  return (await get('scope')) === 'chosen' ? 'chosen' : 'all';
}
export const chosen = () => list('chosen');
/** With all connections: those that go directly all the same (servers that refuse Tor). */
export const except = () => list('except');
export const exitCountries = async () => cleanCountries(await list('exitCountries'));

async function circuit() {
  let c = await get('circuit');
  if (!c) {
    c = newCircuit();
    await save('circuit', c);
  }
  return c;
}

/** FilePilot 0.9.1 and later: connections' states, trying one through Tor, and all but some. */
export const canTry = () => typeof FilePilotAPI.tryConnection === 'function';

export const refresh = () => FilePilotAPI.refreshPanel(PANEL);

function event(/** @type {string} */ text) {
  state.events = [{ at: Date.now(), text }, ...state.events].slice(0, 6);
}

async function applyRoute() {
  await FilePilotAPI.setRoute(routeOf(state.port, await circuit(), await scope(), await chosen(), await except()));
}

/** The saved connections the route carries now, with their names (FilePilot 0.9.1: open, failure). */
export async function carried() {
  const all = await FilePilotAPI.connections().catch(() => []);
  const sc = await scope();
  const ch = await chosen();
  const ex = await except();
  return all.filter((c) => c.routable && (sc === 'all' ? !ex.includes(c.id) : ch.includes(c.id)));
}

// ── The exit ─────────────────────────────────────────────────────────────

const exits = new Map();
const SHOWN_FLAGS = ['Fast', 'Stable', 'Guard'];
/** The relay at this exit address: { countryName, nickname, network, since, speed, flags, … }, from the Tor Project's list, or null. */
async function exitOf(ip) {
  if (!ip) return null;
  if (exits.has(ip)) return exits.get(ip);
  let found = null;
  try {
    const r = await FilePilotAPI.http(`${RELAYS_URL}?search=${encodeURIComponent(ip)}&fields=nickname,country,country_name,as,as_name,observed_bandwidth,first_seen,flags&limit=1`, { viaRoute: true });
    const relay = (JSON.parse(r.body || '{}').relays || [])[0];
    if (relay) {
      found = {
        countryName: String(relay.country_name || countryName(relay.country)),
        country: String(relay.country || ''),
        nickname: String(relay.nickname || ''),
        // Who runs its network, since when it is a relay, how fast it is (bytes a second): for the map's tooltip.
        network: String(relay.as_name || ''),
        as: String(relay.as || ''),
        since: (/^(\d{4})-/.exec(String(relay.first_seen || '')) || [])[1] || '',
        speed: Number(relay.observed_bandwidth) || 0,
        // What the directory says of it, the ones a person can read something into.
        flags: (Array.isArray(relay.flags) ? relay.flags : []).filter((f) => SHOWN_FLAGS.includes(f)),
      };
    }
  } catch {
    // Not known (yet): only the address is shown.
  }
  exits.set(ip, found);
  return found;
}

/** Which address do servers see through Tor, and which relay is it? */
export async function checkAddress() {
  try {
    const r = await FilePilotAPI.http(CHECK_URL, { viaRoute: true });
    const v = JSON.parse(r.body);
    state.ip = String(v.IP || '') || null;
    state.isTor = v.IsTor === true;
    state.checked = Date.now();
    state.exit = await exitOf(state.ip);
  } catch (e) {
    state.ip = null;
    state.isTor = null;
    state.exit = null;
    state.note = `Could not ask which address servers see: ${e instanceof Error ? e.message : String(e)}`;
  }
}

// ── Starting and stopping ────────────────────────────────────────────────

/** Tor is ready: open connections it carries move onto it, and it is watched from now on. */
async function ready() {
  state.phase = 'on';
  state.percent = 100;
  state.lost = '';
  event('Tor is on');
  await checkAddress();
  const r = await FilePilotAPI.reconnect().catch((e) => ({ reconnected: 0, failed: [e instanceof Error ? e.message : String(e)] }));
  state.note = r.failed.length ? `Not reconnected: ${r.failed.join('; ')}` : r.reconnected ? `${plural(r.reconnected, 'open connection')} moved onto Tor.` : state.note;
  refreshBuiltin();
  keepWatching();
  refresh();
}

let following = false;
/** Follow FilePilot's own Tor until it has a circuit (or stops). */
function follow() {
  if (following) return;
  following = true;
  // Whatever goes wrong in a tick, the following ends with it (else a later start would never be followed).
  const tick = () =>
    step().catch((e) => {
      following = false;
      state.phase = 'error';
      state.problem = `Tor stopped being followed: ${e instanceof Error ? e.message : String(e)}`;
      refresh();
    });
  const step = async () => {
    if (state.phase !== 'starting' || state.source !== 'own') {
      following = false;
      return;
    }
    const st = await FilePilotAPI.programStatus('tor').catch(() => null);
    const b = bootstrap(st && st.lines);
    if (b) {
      state.percent = b.percent;
      state.text = b.text;
      state.line = b.line;
    }
    if (!st || !st.running) {
      following = false;
      state.phase = 'error';
      state.problem = `Tor stopped: ${torProblem(st && st.lines)}`;
      refresh();
      return;
    }
    if (b && b.percent >= 100) {
      following = false;
      await ready();
      return;
    }
    refresh();
    setTimeout(tick, 1000);
  };
  setTimeout(tick, 600);
}

/** Where Tor's helpers may be, from the folder its tor.exe is in (Tor Browser, the Expert Bundle, a package). */
const near = (dir, ...parts) => [dir, ...parts].join(dir.includes('\\') ? '\\' : '/');

/** The bridge program (lyrebird) for FilePilot's own Tor: next to its tor, or installed. */
const LYREBIRD = ['lyrebird', '/usr/bin/lyrebird', '/usr/local/bin/lyrebird', '/opt/homebrew/bin/lyrebird'];

/** The bridges kept from the Tor Project's list (read again through Tor), else those this plugin has. */
async function builtin() {
  try {
    return builtinFrom(await get('builtinBridges')) || BUILTIN_BRIDGES;
  } catch {
    return BUILTIN_BRIDGES;
  }
}

/** With built-in bridges chosen: their list read again from the Tor Project, through Tor (never directly). */
function refreshBuiltin() {
  (async () => {
    const kind = await get('bridge');
    if (kind !== 'snowflake' && kind !== 'obfs4') return;
    const r = await FilePilotAPI.http(BRIDGES_URL, { viaRoute: true });
    const fresh = r && r.status === 200 ? builtinFrom(r.body) : null;
    if (fresh) await save('builtinBridges', fresh);
  })().catch(() => {
    /* the kept list stays */
  });
}

/** The tor FilePilot starts: the one set, else the one found (Tor Browser's, the Expert Bundle's, a package's). */
export async function torProgram() {
  const set = ((await get('program')) || '').trim();
  return { set, tor: await FilePilotAPI.findProgram(set ? [set] : TOR_PLACES[FilePilotAPI.platform] || TOR_PLACES.linux) };
}

/** The bridge program (lyrebird) for a tor in `dir`: next to it (Tor Browser, the Expert Bundle), or installed. */
export async function lyrebird(dir) {
  const exe = FilePilotAPI.platform === 'windows' ? '.exe' : '';
  return FilePilotAPI.findProgram([near(dir, 'PluggableTransports', `lyrebird${exe}`), near(dir, 'pluggable_transports', `lyrebird${exe}`), near(dir, '..', 'pluggable_transports', `lyrebird${exe}`), ...LYREBIRD]);
}

/** FilePilot's own Tor: the program, its words (port, data, exit countries, bridges) and the folder it starts in. */
export async function ownTor(port) {
  const { set, tor } = await torProgram();
  if (!tor) {
    throw new Error(set ? `The Tor program set in the settings is not there: ${set}` : 'Tor is not on this computer. Install Tor Browser (and open it), or the Tor Expert Bundle, or choose tor.exe in the settings.');
  }
  const folder = await FilePilotAPI.dataFolder();
  const dir = folderOf(tor.path);
  // Windows' own separators: Tor takes "C:/…" for a relative path (it works, with a warning).
  const data = FilePilotAPI.platform === 'windows' ? `${folder}\\tor-data`.replace(/\//g, '\\') : `${folder}/tor-data`;
  const args = ['--SocksPort', `127.0.0.1:${port}`, '--DataDirectory', data, '--ClientOnly', '1', '--Log', 'notice stdout', '--ignore-missing-torrc'];
  const countries = await exitCountries();
  if (countries.length) {
    // Countries need Tor's list of addresses by country (geoip): Tor Browser's, the Expert Bundle's, or a package's own.
    const geo = await FilePilotAPI.findProgram([near(dir, '..', 'Data', 'Tor', 'geoip'), near(dir, '..', 'data', 'geoip'), near(dir, 'geoip'), near(dir, '..', '..', 'Resources', 'TorBrowser', 'Tor', 'geoip')]);
    if (geo) {
      args.push('--GeoIPFile', geo.path);
      const geo6 = await FilePilotAPI.findProgram([`${geo.path}6`]);
      if (geo6) args.push('--GeoIPv6File', geo6.path);
    } else if (FilePilotAPI.platform !== 'linux') {
      throw new Error('Exit countries need Tor’s list of addresses by country (geoip), which is not next to this Tor: use the tor of Tor Browser or of the Tor Expert Bundle.');
    }
    args.push(...exitArgs(countries));
  }
  const kind = (await get('bridge')) || 'none';
  let cwd;
  if (kind !== 'none') {
    const lines = bridgeLines(kind, await get('bridgeLines'), await builtin());
    if (!lines.length) throw new Error('No bridge lines: paste yours in the Tor panel → FilePilot’s own Tor, or choose Snowflake or obfs4.');
    const ly = await lyrebird(dir);
    const exec = ly ? pathFrom(dir, ly.path) : '';
    // A path from Tor's own folder (it may hold no space; the full path often does): Tor starts there.
    if (ly && exec !== ly.path) cwd = dir;
    args.push(...bridgeArgs(lines, exec));
  }
  return { tor, args, cwd };
}

/** Find Tor: one already running (Tor Browser, a service), else start FilePilot's own (`use`: that one, whatever is set). */
export async function start(use) {
  if (state.busy) return;
  state.busy = true;
  state.problem = null;
  state.note = null;
  state.tried = null;
  try {
    const source = use || (await get('source')) || 'auto';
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
        const own = await ownTor(ownPort);
        await FilePilotAPI.startProgram('tor', own.tor.path, own.args, own.cwd ? { cwd: own.cwd } : undefined);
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
      state.line = '';
      follow();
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
    stopWatching();
    await FilePilotAPI.setRoute(null);
    await save('on', 'false');
    if (state.source === 'own') await FilePilotAPI.stopProgram('tor').catch(() => false);
    const r = await FilePilotAPI.reconnect().catch(() => ({ reconnected: 0 }));
    Object.assign(state, { phase: 'off', source: null, port: 0, percent: 0, ip: null, isTor: null, exit: null, problem: null, lost: '', tried: null });
    state.note = r.reconnected ? `${plural(r.reconnected, 'open connection')} now connect${r.reconnected === 1 ? 's' : ''} directly again.` : null;
  } finally {
    state.busy = false;
    refresh();
  }
}

/** FilePilot's own Tor with new settings (exit countries, bridges): started again when it runs. */
export async function restartOwn() {
  if (state.source !== 'own' || !['on', 'starting', 'waiting', 'error'].includes(state.phase)) return false;
  stopWatching();
  await FilePilotAPI.stopProgram('tor').catch(() => false);
  state.phase = 'off';
  await start('own');
  return true;
}

// ── Watching while it is on ──────────────────────────────────────────────

let watchTimer = null;
function stopWatching() {
  if (watchTimer) clearTimeout(watchTimer);
  watchTimer = null;
}
function keepWatching() {
  stopWatching();
  if (state.phase !== 'on' && state.phase !== 'waiting') return;
  watchTimer = setTimeout(() => {
    watchTimer = null;
    recheck().catch(() => keepWatching());
  }, state.phase === 'waiting' ? WATCH_WAITING_MS : WATCH_ON_MS);
  // (Never keeps a test run waiting.)
  if (watchTimer && typeof watchTimer.unref === 'function') watchTimer.unref();
}

/** Does the Tor in use still answer? Its port, and for FilePilot's own, its program too. */
async function answers() {
  if (state.source === 'own') {
    const st = await FilePilotAPI.programStatus('tor').catch(() => null);
    if (!st || !st.running) return false;
  }
  return FilePilotAPI.probeProxy(state.port).catch(() => false);
}

/** What stopped, in words. */
function lostText() {
  return { browser: 'Tor Browser was closed', service: 'The Tor service stopped', own: 'FilePilot’s own Tor stopped', there: `The Tor on port ${state.port} stopped` }[state.source] || 'Tor stopped';
}

/** Ask Tor now: stopped while on (connections wait; said once), or back (they carry on). */
export async function recheck() {
  if (state.phase !== 'on' && state.phase !== 'waiting') return;
  const ok = await answers();
  if (state.phase === 'on' && !ok) {
    state.phase = 'waiting';
    state.lost = lostText();
    event('Tor stopped answering');
    const n = (await carried()).filter((c) => c.open !== false).length;
    await FilePilotAPI.notify('Tor stopped', `${n ? `${plural(n, 'connection')} wait` : 'Connections through Tor wait'} for it, without going out with your own address. Open the Tor panel to start another Tor or turn it off.`).catch(() => {});
    event('Told you once (a notification)');
    refresh();
  } else if (state.phase === 'waiting' && ok) {
    state.phase = 'on';
    state.lost = '';
    event('Tor answers again');
    await checkAddress();
    const r = await FilePilotAPI.reconnect().catch(() => ({ reconnected: 0, failed: [] }));
    state.note = `Tor answers again${r.reconnected ? `: ${plural(r.reconnected, 'connection')} carried on` : ''}.`;
    refresh();
  }
  keepWatching();
}

// ── New address, which connections ───────────────────────────────────────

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
    (r.reconnected ? ` ${plural(r.reconnected, 'open connection')} moved onto it.` : '');
  refresh();
  return state.ip;
}

/** The connections it carries changed: the route follows, open ones move. */
export async function changedScope() {
  if (state.phase === 'on' || state.phase === 'starting' || state.phase === 'waiting') {
    await applyRoute();
    if (state.phase === 'on') {
      const r = await FilePilotAPI.reconnect();
      if (r.failed.length) state.note = `Not reconnected: ${r.failed.join('; ')}`;
    }
  }
}

/**
 * For servers that refuse Tor: up to TRIES new circuits, each tried on them (FilePilot 0.9.1: tryConnection,
 * open connections moved onto it). The circuit that worked for the most is kept at the end.
 */
export async function tryOthers(ids) {
  if (state.phase !== 'on') throw new Error('Turn Tor on first.');
  if (!canTry()) throw new Error('Trying other addresses needs FilePilot 0.9.1 or later.');
  const names = Object.fromEntries((await FilePilotAPI.connections()).map((c) => [c.id, c.name]));
  const want = [...new Set(ids)].filter((id) => names[id]);
  if (!want.length) throw new Error('No connection to try.');
  const tried = { rounds: [], results: {}, errors: {}, names, ids: want, running: true };
  state.tried = tried;
  refresh();
  const circuits = [];
  try {
    for (let round = 0; round < TRIES; round++) {
      const c = newCircuit();
      circuits.push(c);
      await save('circuit', c);
      await applyRoute();
      await FilePilotAPI.reconnect({ renew: true }).catch(() => null);
      await checkAddress();
      tried.rounds.push({ ip: state.ip, country: state.exit ? state.exit.countryName : '' });
      let all = true;
      for (const id of want) {
        const r = await FilePilotAPI.tryConnection(id).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
        tried.results[id] = [...(tried.results[id] || []), !!r.ok];
        if (!r.ok) {
          all = false;
          tried.errors[id] = r.error || 'refused';
        }
      }
      refresh();
      if (all) break;
    }
    // The circuit most of them worked on stays (the latest of equals).
    const worked = tried.rounds.map((_, i) => want.filter((id) => tried.results[id][i]).length);
    const best = worked.lastIndexOf(Math.max(...worked));
    if (best !== tried.rounds.length - 1 && worked[best] > 0) {
      await save('circuit', circuits[best]);
      await applyRoute();
      await FilePilotAPI.reconnect({ renew: true }).catch(() => null);
      await checkAddress();
    }
  } finally {
    tried.running = false;
    refresh();
  }
  return tried;
}

/** These connections go directly from now on (they refuse Tor); every other stays on it. */
export async function goDirect(ids) {
  if ((await scope()) === 'all') {
    if (!canTry()) throw new Error('Letting one connection go directly while all go through Tor needs FilePilot 0.9.1 or later: switch All connections off and choose the others.');
    await save('except', [...new Set([...(await except()), ...ids])]);
  } else await save('chosen', (await chosen()).filter((id) => !ids.includes(id)));
  state.tried = null;
  await changedScope();
}

/** Back through Tor. */
export async function backOnTor(id) {
  if ((await scope()) === 'all') await save('except', (await except()).filter((x) => x !== id));
  else await save('chosen', [...new Set([...(await chosen()), id])]);
  await changedScope();
}
