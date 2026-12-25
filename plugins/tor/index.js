// Tor: built by scripts/bundle.mjs from plugins/tor/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── plugins/tor/src/parse.js ──────────────────────────────────────────────────

// Reading what Tor says (how far it has started, what went wrong) and what FilePilot's own Tor is started with
// (exit countries, bridges); the route FilePilot sends connections on.

/** A new SOCKS user name: Tor gives it a circuit of its own, so a new exit address. */
function newCircuit() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `filepilot-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** How far Tor got, from its log lines: { percent, text, line } of the last "Bootstrapped" line. */
function bootstrap(lines) {
  let found = null;
  for (const raw of lines || []) {
    // (A line may keep Windows' \r: Tor writes \r\n there.)
    const line = String(raw).trimEnd();
    const m = /Bootstrapped (\d+)%(?: \([^)]*\))?:?\s*(.*)$/.exec(line);
    if (m) found = { percent: Number(m[1]), text: m[2].trim(), line: line.slice(line.indexOf('Bootstrapped')).trim() };
  }
  return found;
}

/** The stages of starting, as Tor's "Bootstrapped" percentages pass them: [{ label, state: done | now | next }]. */
function stagesOf(percent, own) {
  const p = Number(percent) || 0;
  const list = [
    ...(own ? [{ label: 'Starting FilePilot’s own Tor', done: true }] : []),
    { label: 'Reaching a first relay', done: p >= 15 },
    { label: 'Loading the list of relays', done: p >= 75 },
    { label: 'Building a circuit', done: p >= 100 },
  ];
  const at = list.findIndex((s) => !s.done);
  return list.map((s, i) => ({ label: s.label, state: s.done ? 'done' : i === at ? 'now' : 'next' }));
}

/** Why Tor stopped, from its last lines (its own words, the useful part). */
function torProblem(lines) {
  const bad = (lines || []).filter((l) => /\[(err|warn)\]/i.test(l)).map((l) => l.replace(/^.*\[(err|warn)\]\s*/i, ''));
  if (bad.some((l) => /Address already in use|Could not bind/i.test(l))) return 'The port is taken by another program: change the port in the settings.';
  if (bad.some((l) => /ClientTransportPlugin|managed proxy|pluggable transport/i.test(l))) return `The bridge program did not start: ${bad.slice(-1)[0]}`;
  return bad.slice(-2).join(' ') || (lines || []).slice(-1)[0] || 'Tor stopped.';
}

/**
 * The route FilePilot gets: all connections (but `except`, which go directly) or the chosen ones.
 * FilePilot before 0.9.1 knows no "except": there all go through Tor.
 */
function routeOf(port, circuit, scope, chosen, except = []) {
  const all = scope === 'all';
  return { label: 'Tor', host: '127.0.0.1', port, username: circuit, password: 'filepilot', all, connections: all ? [] : chosen, except: all ? except : [] };
}

// ── The map ───────────────────────────────────────────────────────────────

/** Time zones of South America (the Americas' others are taken as North and Central America). */
const SOUTH_AMERICA = /Sao_Paulo|Argentina|Buenos_Aires|Santiago|Lima|Bogota|Caracas|La_Paz|Montevideo|Asuncion|Guayaquil|Recife|Fortaleza|Bahia|Belem|Manaus|Cuiaba|Porto_Velho|Rio_Branco|Paramaribo|Cayenne|Guyana|Noronha|Maceio|Araguaina|Santarem|Campo_Grande|Boa_Vista|Punta_Arenas/;

/**
 * Roughly where this computer is on the map ({ x, y }: x = longitude + 180, y = 90 − latitude), from its
 * time zone alone: nothing is asked over the internet, which would give the person's address away. The
 * longitude follows the zone's standard offset from UTC (minutes, as getTimezoneOffset gives it), the
 * latitude its region.
 */
function homePoint(zone, standardOffset) {
  const lon = Math.max(-170, Math.min(175, -(Number(standardOffset) || 0) / 4));
  const z = String(zone || '');
  const region = z.split('/')[0];
  const lat = region === 'America' ? (SOUTH_AMERICA.test(z) ? -15 : 38) : { Europe: 50, Asia: 28, Africa: 5, Australia: -28, Pacific: -15, Atlantic: 30, Indian: -10 }[region] ?? 20;
  return { x: Math.round(lon + 180), y: Math.round(90 - lat) };
}

/** The curve from a to b, bowed upwards, and its points a third and two thirds along (where the relays are drawn). */
function arc(a, b) {
  const lift = Math.max(12, Math.hypot(b.x - a.x, b.y - a.y) * 0.3);
  const c = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - lift };
  const at = (t) => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y });
  const r = (n) => Math.round(n * 10) / 10;
  return { d: `M${r(a.x)} ${r(a.y)}Q${r(c.x)} ${r(c.y)} ${r(b.x)} ${r(b.y)}`, relays: [at(1 / 3), at(2 / 3)].map((p) => ({ x: r(p.x), y: r(p.y) })) };
}

// ── Exit countries ────────────────────────────────────────────────────────

/** Countries with many Tor exits, to choose from (two-letter codes). */
const COUNTRIES = ['at', 'au', 'be', 'bg', 'br', 'ca', 'ch', 'cz', 'de', 'dk', 'ee', 'es', 'fi', 'fr', 'gb', 'gr', 'hk', 'hr', 'hu', 'ie', 'il', 'in', 'is', 'it', 'jp', 'lt', 'lu', 'lv', 'md', 'nl', 'no', 'nz', 'pl', 'pt', 'ro', 'rs', 'se', 'sg', 'si', 'sk', 'ua', 'us', 'za'];

const REGIONS = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

/** A country's name from its code ("de" → Germany). */
function countryName(code) {
  const c = String(code || '').toUpperCase();
  try {
    return (REGIONS && REGIONS.of(c)) || c;
  } catch {
    return c;
  }
}

/** Codes kept: two letters each, once. */
const cleanCountries = (list) => [...new Set((Array.isArray(list) ? list : []).map((c) => String(c).toLowerCase()).filter((c) => /^[a-z]{2}$/.test(c)))];

/** Tor's words for exits in these countries only (Tor takes ExitNodes as a rule, not a wish). */
function exitArgs(countries) {
  const cc = cleanCountries(countries);
  return cc.length ? ['--ExitNodes', cc.map((c) => `{${c}}`).join(',')] : [];
}

// ── Bridges ───────────────────────────────────────────────────────────────

/**
 * The bridges Tor Browser has built in, as the Tor Project publishes them
 * (bridges.torproject.org/moat/circumvention/builtin, 2026-12-25). Read again
 * from there when it answers; these when it does not (where Tor is blocked).
 */
const BUILTIN_BRIDGES = {
  obfs4: [
    'obfs4 146.57.248.225:22 10A6CD36A537FCE513A322361547444B393989F0 cert=K1gDtDAIcUfeLqbstggjIw2rtgIKqdIhUlHp82XRqNSq/mtAjp1BIC9vHKJ2FAEpGssTPw iat-mode=0',
    'obfs4 45.145.95.6:27015 C5B7CD6946FF10C5B3E89691A7D3F2C122D2117C cert=TD7PbUO0/0k6xYHMPW3vJxICfkMZNdkRrb63Zhl5j9dW3iRGiCx0A7mPhe5T2EDzQ35+Zw iat-mode=0',
    'obfs4 209.148.46.65:443 74FAD13168806246602538555B5521A0383A1875 cert=ssH+9rP8dG2NLDN2XuFw63hIO/9MNNinLmxQDpVa+7kTOa9/m+tGWT1SmSYpQ9uTBGa6Hw iat-mode=0',
    'obfs4 51.222.13.177:80 5EDAC3B810E12B01F6FD8050D2FD3E277B289A08 cert=2uplIpLQ0q9+0qMFrK5pkaYRDOe460LL9WHBvatgkuRr/SL31wBOEupaMMJ6koRE6Ld0ew iat-mode=0',
  ],
  snowflake: [
    'snowflake 192.0.2.3:80 2B280B23E1107BB62ABFC40DDCC8824814F80A72 fingerprint=2B280B23E1107BB62ABFC40DDCC8824814F80A72 url=https://1098762253.rsc.cdn77.org/ fronts=app.datapacket.com,cdn.kde.org,www.phpmyadmin.net ice=stun:stun.epygi.com:3478,stun:stun.uls.co.za:3478,stun:stun.voipgate.com:3478,stun:stun.mixvoip.com:3478,stun:stun.telnyx.com:3478,stun:stun.hot-chilli.net:3478,stun:stun.fitauto.ru:3478,stun:stun.m-online.net:3478 utls-imitate=hellorandomizedalpn',
    'snowflake 192.0.2.4:80 8838024498816A039FCBBAB14E6F40A0843051FA fingerprint=8838024498816A039FCBBAB14E6F40A0843051FA url=https://1098762253.rsc.cdn77.org/ fronts=app.datapacket.com,cdn.kde.org,www.phpmyadmin.net ice=stun:stun.epygi.com:3478,stun:stun.uls.co.za:3478,stun:stun.voipgate.com:3478,stun:stun.mixvoip.com:3478,stun:stun.telnyx.com:3478,stun:stun.hot-chilli.net:3478,stun:stun.fitauto.ru:3478,stun:stun.m-online.net:3478 utls-imitate=hellorandomizedalpn',
  ],
};

const BRIDGE_KINDS = ['none', 'snowflake', 'obfs4', 'custom'];

/** A bridge line Tor takes: "[transport] address:port [fingerprint] [key=value…]", without "Bridge". */
const BRIDGE_LINE = /^(?:(obfs4|snowflake|webtunnel|meek_lite)\s+)?(?:\[[0-9a-fA-F:.]+\]|[0-9.]+):\d{1,5}(?:\s+\S+)*$/;

/** Bridge lines someone pasted (from bridges.torproject.org, or a friend): one a line; "Bridge " and comments left out, others refused. */
function parseBridges(text) {
  const lines = [];
  const bad = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const l = raw.trim().replace(/^Bridge\s+/i, '');
    if (!l || l.startsWith('#')) continue;
    (BRIDGE_LINE.test(l) ? lines : bad).push(l);
  }
  return { lines: [...new Set(lines)], bad };
}

/** The built-in lines from the Tor Project's list (its JSON), or null when it is not one. */
function builtinFrom(json) {
  try {
    const v = typeof json === 'string' ? JSON.parse(json) : json;
    const pick = (k) => [...new Set((Array.isArray(v && v[k]) ? v[k] : []).map(String).filter((l) => BRIDGE_LINE.test(l)))];
    const out = { obfs4: pick('obfs4'), snowflake: pick('snowflake') };
    return out.obfs4.length || out.snowflake.length ? out : null;
  } catch {
    return null;
  }
}

/** The bridge lines of a choice: none, the built-in Snowflake or obfs4 ones, or the person's own. */
function bridgeLines(kind, custom, builtin = BUILTIN_BRIDGES) {
  if (kind === 'snowflake' || kind === 'obfs4') return (builtin && builtin[kind] && builtin[kind].length ? builtin : BUILTIN_BRIDGES)[kind];
  if (kind === 'custom') return parseBridges(custom).lines;
  return [];
}

/**
 * Tor's words for bridges: UseBridges, each Bridge, and the transport program (lyrebird) for
 * obfs4, Snowflake, webtunnel and meek lines. `exec` is its path as Tor reads it: Tor splits it
 * at spaces, so FilePilot starts Tor in its own folder and gives the path from there.
 */
function bridgeArgs(lines, exec) {
  if (!lines.length) return [];
  const transports = lines.some((l) => /^(obfs4|snowflake|webtunnel|meek_lite)\s/.test(l));
  if (transports && !exec) throw new Error('Bridges need lyrebird, the bridge program that comes with Tor Browser and the Tor Expert Bundle: install one of them.');
  if (transports && /\s/.test(exec)) throw new Error(`Tor cannot start the bridge program from a folder whose path has a space (${exec}): move the Tor Expert Bundle to a folder without one.`);
  return ['--UseBridges', '1', ...(transports ? ['--ClientTransportPlugin', `meek_lite,obfs4,snowflake,webtunnel exec ${exec}`] : []), ...lines.flatMap((l) => ['--Bridge', l])];
}

/** `file`'s path from `dir` when it is inside it ("PluggableTransports\lyrebird.exe"), else its full path. */
function pathFrom(dir, file) {
  const d = String(dir).replace(/[\\/]+$/, '').toLowerCase();
  const f = String(file);
  return f.toLowerCase().startsWith(`${d}\\`) || f.toLowerCase().startsWith(`${d}/`) ? f.slice(d.length + 1) : f;
}

/** The folder a file is in. */
const folderOf = (path) => String(path).replace(/[\\/][^\\/]*$/, '');

// ── plugins/tor/src/world.js ──────────────────────────────────────────────────

// The Tor panel's dotted world, made by scripts/tor-world.mjs from Natural Earth's 1:110m land and countries
// (public domain, naturalearthdata.com). Make it again with that script; do not change it by hand.
// x = longitude + 180, y = 90 − latitude, from 84° N to 58° S.

const MAP_TOP = 6;
const MAP_HEIGHT = 142;

/** Land as 964 dots, 4° apart: one path of zero-length lines, drawn with round caps. */
const LAND = 'M90 8h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M70 12h0m28 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m36 0h0m4 0h0m4 0h0M58 16h0m4 0h0m24 0h0m40 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m80 0h0m32 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M18 20h0m4 0h0m4 0h0m4 0h0m4 0h0m16 0h0m16 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m12 0h0m4 0h0m4 0h0m4 0h0m16 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m48 0h0m4 0h0m4 0h0m40 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M2 24h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m16 0h0m4 0h0m4 0h0m16 0h0m4 0h0m4 0h0m4 0h0m16 0h0m4 0h0m32 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M18 28h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m16 0h0m4 0h0m28 0h0m52 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M46 32h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m20 0h0m4 0h0m4 0h0m80 0h0m12 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m20 0h0m4 0h0M50 36h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m56 0h0m12 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m24 0h0M54 40h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m72 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M58 44h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m68 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M58 48h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m64 0h0m4 0h0m4 0h0m12 0h0m8 0h0m4 0h0m8 0h0m8 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M58 52h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m72 0h0m4 0h0m16 0h0m8 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0M62 56h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m72 0h0m4 0h0m4 0h0m4 0h0m4 0h0m28 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m16 0h0M70 60h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m76 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M74 64h0m4 0h0m4 0h0m84 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M78 68h0m4 0h0m20 0h0m64 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m12 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M78 72h0m4 0h0m4 0h0m4 0h0m24 0h0m52 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m20 0h0m4 0h0m4 0h0m16 0h0m4 0h0m4 0h0m16 0h0M90 76h0m4 0h0m72 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m8 0h0m32 0h0m24 0h0m4 0h0m16 0h0M106 80h0m4 0h0m4 0h0m52 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m28 0h0m28 0h0M106 84h0m4 0h0m4 0h0m4 0h0m4 0h0m48 0h0m4 0h0m4 0h0m8 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m56 0h0M102 88h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m64 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m72 0h0M102 92h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m56 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m64 0h0m12 0h0m20 0h0m4 0h0M102 96h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m52 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m68 0h0m36 0h0m4 0h0m4 0h0M102 100h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m52 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m112 0h0M106 104h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m56 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m12 0h0m80 0h0m4 0h0m8 0h0M110 108h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m56 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m12 0h0m80 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m32 0h0M110 112h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m60 0h0m4 0h0m4 0h0m4 0h0m4 0h0m12 0h0m72 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m20 0h0M110 116h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m68 0h0m4 0h0m4 0h0m4 0h0m84 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M110 120h0m4 0h0m4 0h0m4 0h0m4 0h0m72 0h0m4 0h0m4 0h0m4 0h0m88 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0m4 0h0M110 124h0m4 0h0m4 0h0m4 0h0m4 0h0m76 0h0m96 0h0m20 0h0m4 0h0m4 0h0m4 0h0M110 128h0m4 0h0m4 0h0m4 0h0m200 0h0m4 0h0m32 0h0M106 132h0m4 0h0m4 0h0m212 0h0m28 0h0M106 136h0m4 0h0m240 0h0M106 140h0m4 0h0M110 144h0';

/** A point per country (its label point, two-letter code): "de189,39;fr182,43;…". */
const POINTS = 'ae235,67;af246,56;al200,49;am225,50;ao198,102;aq216,170;ar116,124;at194,42;au314,114;az227,50;ba198,46;bd270,66;be185,39;bf179,77;bg205,47;bi210,93;bj182,80;bn295,86;bo115,107;br130,102;bs103,64;bt270,62;bw204,112;by208,36;bz91,73;ca78,30;cd203,92;cf201,83;cg196,90;ch187,43;ci174,83;cl108,128;cm192,85;cn286,58;co107,87;cr96,80;cu102,69;cy213,55;cz195,40;de190,39;dj222,78;dk189,34;do109,71;dz183,63;ec102,91;ee206,31;eg209,64;eh167,66;er218,74;es177,50;et219,82;fi207,27;fj358,108;fk121,142;fr183,43;ga192,90;gb178,36;ge224,48;gh179,82;gl141,16;gm165,76;gn170,79;gq189,88;gr202,51;gt90,75;gw165,78;gy121,85;hn93,75;hr196,44;ht108,71;hu199,43;id282,91;ie172,37;il215,59;in259,67;iq223,57;ir235,58;is161,25;it191,45;jm103,72;jo216,59;jp318,54;ke218,89;kg255,48;kh285,77;kp306,50;kr308,54;kw227,61;kz249,41;la283,71;lb216,56;lk261,82;lr171,84;ls208,119;lt204,35;lu186,40;lv205,33;ly198,63;ma173,58;md208,43;me199,47;mg227,109;mk202,48;ml178,71;mm276,68;mn284,44;mr170,70;mw214,103;mx78,66;my294,87;mz218,104;na197,111;nc345,111;ne190,73;ng188,81;ni95,77;nl186,38;no190,29;np264,62;nz353,130;om237,68;pa100,81;pe107,103;pg324,96;ph302,79;pk249,61;pl199,38;pr114,72;ps215,58;pt172,50;py120,112;qa231,65;ro205,44;rs201,46;ru225,32;rw210,92;sa225,66;sb339,98;sd209,74;se199,24;si195,44;sk199,41;sl168,81;sn165,75;so225,86;sr124,86;ss210,83;sv91,76;sy218,55;sz211,117;td199,75;tf249,139;tg181,81;th281,75;tj253,52;tl306,99;tm239,50;tn189,56;tr215,51;tt119,79;tw301,66;tz215,96;ua212,40;ug213,88;us83,50;uy124,123;uz244,48;ve115,83;vn285,68;vu347,105;xk201,47;ye226,75;za204,120;zm206,105;zw210,109';

/** Where a country is on the map ({ x, y }), by its two-letter code, or null. */
function countryPoint(code) {
  const c = String(code || '').toLowerCase();
  const m = new RegExp(`(?:^|;)${c}(\\d+),(\\d+)(?:;|$)`).exec(/^[a-z]{2}$/.test(c) ? POINTS : '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

// ── shared/format.js (plural) ─────────────────────────────────────────────────

// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

// ── plugins/tor/src/tor.js ────────────────────────────────────────────────────

// Tor itself: finding one that runs (Tor Browser, a service) or starting our own, the route, a new address,
// watching that Tor still answers while it is on, the exit's country, other addresses for a server that refuses Tor.

const PANEL = 'tor';
const BROWSER_PORT = 9150;
const SERVICE_PORT = 9050;
const CHECK_URL = 'https://check.torproject.org/api/ip';
/** The Tor Project's list of relays: the exit's country and name (asked through Tor). */
const RELAYS_URL = 'https://onionoo.torproject.org/details';
/** The Tor Project's built-in bridges (asked through Tor only, never directly). */
const BRIDGES_URL = 'https://bridges.torproject.org/moat/circumvention/builtin';
/** How often Tor is asked whether it still answers: while on, and while connections wait for it. */
const WATCH_ON_MS = 30000;
const WATCH_WAITING_MS = 10000;
/** New circuits tried for a server that refuses Tor, a round. */
const TRIES = 3;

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

/**
 * phase: off, starting (FilePilot's own Tor getting ready), on, waiting (Tor stopped answering while on: the
 * connections it carries wait), error. exit: the exit relay servers see ({ countryName, nickname }).
 * tried: the last "try other addresses" ({ rounds: [{ ip, country }], results: { id: [ok…] }, names, errors, running }).
 */
const state = { phase: 'off', source: null, port: 0, percent: 0, text: '', line: '', ip: null, isTor: null, checked: 0, exit: null, problem: null, note: null, busy: false, lost: '', events: [], tried: null };

const get = async (/** @type {string} */ k) => FilePilotAPI.getSetting(k);
const save = (/** @type {string} */ k, /** @type {unknown} */ v) => FilePilotAPI.saveSetting(k, typeof v === 'string' ? v : JSON.stringify(v));

async function list(key) {
  try {
    const v = JSON.parse((await get(key)) || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

async function scope() {
  return (await get('scope')) === 'chosen' ? 'chosen' : 'all';
}
const chosen = () => list('chosen');
/** With all connections: those that go directly all the same (servers that refuse Tor). */
const except = () => list('except');
const exitCountries = async () => cleanCountries(await list('exitCountries'));

async function circuit() {
  let c = await get('circuit');
  if (!c) {
    c = newCircuit();
    await save('circuit', c);
  }
  return c;
}

/** FilePilot 0.9.1 and later: connections' states, trying one through Tor, and all but some. */
const canTry = () => typeof FilePilotAPI.tryConnection === 'function';

const refresh = () => FilePilotAPI.refreshPanel(PANEL);

function event(/** @type {string} */ text) {
  state.events = [{ at: Date.now(), text }, ...state.events].slice(0, 6);
}

async function applyRoute() {
  await FilePilotAPI.setRoute(routeOf(state.port, await circuit(), await scope(), await chosen(), await except()));
}

/** The saved connections the route carries now, with their names (FilePilot 0.9.1: open, failure). */
async function carried() {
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
async function checkAddress() {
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
async function torProgram() {
  const set = ((await get('program')) || '').trim();
  return { set, tor: await FilePilotAPI.findProgram(set ? [set] : TOR_PLACES[FilePilotAPI.platform] || TOR_PLACES.linux) };
}

/** The bridge program (lyrebird) for a tor in `dir`: next to it (Tor Browser, the Expert Bundle), or installed. */
async function lyrebird(dir) {
  const exe = FilePilotAPI.platform === 'windows' ? '.exe' : '';
  return FilePilotAPI.findProgram([near(dir, 'PluggableTransports', `lyrebird${exe}`), near(dir, 'pluggable_transports', `lyrebird${exe}`), near(dir, '..', 'pluggable_transports', `lyrebird${exe}`), ...LYREBIRD]);
}

/** FilePilot's own Tor: the program, its words (port, data, exit countries, bridges) and the folder it starts in. */
async function ownTor(port) {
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
async function start(use) {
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

async function stop() {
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
async function restartOwn() {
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
async function recheck() {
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
async function newAddress() {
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
async function changedScope() {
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
async function tryOthers(ids) {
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
async function goDirect(ids) {
  if ((await scope()) === 'all') {
    if (!canTry()) throw new Error('Letting one connection go directly while all go through Tor needs FilePilot 0.9.1 or later: switch All connections off and choose the others.');
    await save('except', [...new Set([...(await except()), ...ids])]);
  } else await save('chosen', (await chosen()).filter((id) => !ids.includes(id)));
  state.tried = null;
  await changedScope();
}

/** Back through Tor. */
async function backOnTor(id) {
  if ((await scope()) === 'all') await save('except', (await except()).filter((x) => x !== id));
  else await save('chosen', [...new Set([...(await chosen()), id])]);
  await changedScope();
}

// ── shared/html.js (esc, icon) ────────────────────────────────────────────────

// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** One of FilePilot's icons, by its Lucide name (e.g. "RefreshCw"). */
const icon = (name) => `<i data-icon="${name}"></i>`;

// ── plugins/tor/src/look.js ───────────────────────────────────────────────────

// The Tor panel's look: Tor's purple over FilePilot's own colours (light and dark), the onion, ripples, the map.

/**
 * The Tor Project's onion (Tor_Icon_Flat.svg, The Tor Project, CC BY 3.0 US), unaltered; only its editor's
 * notes left out. Tor and the onion logo are trademarks of The Tor Project; this plugin is not endorsed by it.
 */
const ONION = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjgiIGhlaWdodD0iMTkyIiB2aWV3Qm94PSIwIDAgMzMuODY2NjY2IDUwLjgiPjxnPjxnIHRyYW5zZm9ybT0ibWF0cml4KDAuMjY0NTg0MzMsMCwwLDAuMjY0NTgzMzQsLTUwLjY5NzUyNiwtMTYuMDI3MjA4KSIgc3R5bGU9ImRpc3BsYXk6aW5saW5lIj48Zz48cGF0aCBkPSJtIDI2NC41MTMsNzcuOTc3NzczIC00LjkxNywxOS41MjkwMDEgYyA2Ljk2NSwtMTMuNzkzMDAxIDE4LjAyNywtMjQuMTcyMDAxIDMwLjcyOSwtMzMuMzIzMDAxIC05LjI4NywxMC43ODkgLTE3Ljc1NCwyMS41NzkwMDEgLTIyLjk0NCwzMi4zNjgwMDEgOC43NDEsLTEyLjI5MjAwMSAyMC40ODYsLTE5LjEyMDAwMSAzMy43MzMsLTIzLjYyNzAwMSAtMTcuNjE4LDE1LjcwNjAwMSAtMzEuNjAyMjgsMzIuNTU5Mjc3IC00Mi4yNTUyOCw0OS40OTQyNzcgbCAtOC40NjcsLTMuNjg3IGMgMS41MDEsLTEzLjUyMSA2LjYwOTI4LC0yNy4zNjkyNzYgMTQuMTIxMjgsLTQwLjc1NDI3NyB6IiBzdHlsZT0iZmlsbDojYWJjZDAzIiAvPjxwYXRoIGQ9Im0gMjQxLjkwMTEzLDExNS4xNDE1MiAxNi4xMTYsNi42ODU5NCBjIDAsNC4wOTggLTAuMzMzMTMsMTYuNTk3MDMgMi4yMjkzOCwyMC4yODQwMyAyNi44MDI4OSwzNC41MTkxIDIyLjI5MzQ5LDEwMy43MTMyOSAtNS40Mjk1MSwxMDUuNDg4MjkgLTQyLjIxNjU2LDAgLTU4LjMxNywtMjguNjc5IC01OC4zMTcsLTU1LjAzODAxIDAsLTI0LjAzNyAyOC44MTYsLTQwLjAxNiA0Ni4wMjUsLTU0LjIxOSA0LjM3LC0zLjgyNCAzLjYxMTEzLC0xMi4yNzUyNSAtMC42MjM4NywtMjMuMjAxMjUgeiIgc3R5bGU9ImZpbGw6I2ZmZmNkYiIgLz48cGF0aCBkPSJtIDI1OC4wMjE5NywxMjEuNTg2OTUgNS44MDgwMywyLjk2MjgyIGMgLTAuNTQ2LDMuODIzIDAuMjczLDEyLjI5MiA0LjA5NiwxNC40NzYgMTYuOTM2LDEwLjUxNiAzMi45MTQsMjEuOTg4IDM5LjE5NywzMy40NiAyMi4zOTgsNDAuNDI2MDEgLTE1LjcwNiw3Ny44NDYwMSAtNDguNjIsNzQuMjk1MDEgMTcuODkxLC0xMy4yNDggMjMuMDgxLC00MC40MjUwMSAxNi4zODksLTcwLjA2MjAxIC0yLjczMSwtMTEuNjA5IC02Ljk2NiwtMjIuMTI1IC0xNC40NzgsLTM0LjAwNyAtMy4yNTQyMSwtNS44MzI0NiAtMi4xMTgwMywtMTMuMDY1ODIgLTIuMzkyMDMsLTIxLjEyNDgyIHoiIHN0eWxlPSJmaWxsOiM3ZDQ2OTgiIC8+PC9nPjxnIHN0eWxlPSJkaXNwbGF5OmlubGluZSI+PHBhdGggZD0ibSAyNTUuMjI2LDEyMC41ODg3NyAxMi4wMTgsMS42MzkgYyAtMy41NTEsMTEuNzQ1IDYuOTY2LDE5LjkzOSAxMC4zOCwyMS44NTIgNy42NDgwMSw0LjIzNCAxNS4wMjMwMSw4LjYwNCAyMC44OTYwMSwxMy45MyAxMS4wNjMsMTAuMTA2IDE3LjM0NSwyNC4zMSAxNy4zNDUsMzkuMzMzIDAsMTQuODg2IC02LjgyOSwyOS4yMjYgLTE4LjMwMSwzOC43ODYgLTEwLjc4OSw5LjAxNCAtMjUuNjc1MDEsMTIuODM4IC00MC4xNTIwMSwxMi44MzggLTkuMDE0LDAgLTE3LjA3MiwtMC40MDkgLTI1LjgxMiwtMy4yNzggLTE5LjkzOSwtNi42OTIgLTM0LjgyNiwtMjMuNzYzIC0zNi4wNTUsLTQ0LjI1IC0xLjA5MywtMTUuOTc5IDIuNDU4LC0yOC4xMzQgMTQuODg3LC00MC44MzUgNi40MTgsLTYuNjkyIDE5LjM5MywtMTQuMzQgMjguMjcxLC0yMC40ODYgNC4zNzEsLTMuMDA1IDkuMDE0LC0xMS40NzMgMC4xMzYsLTI3LjQ1MSBsIDEuNzc2LC0xLjM2NiAxMy4xNTY1OSw4LjgxMjAzIC0xMS4xMDc1OSwtNC41NzgwMyBjIDAuOTU2LDEuMzY2IDMuNTUxLDcuNTEyIDQuMDk4LDkuMjg3IDEuMjI5LDUuMDUzIDAuNjgzLDkuOTcxIC0wLjQxLDEyLjE1NSAtNS41OTksMTAuMTA3IC0xNS4xNTksMTIuODM4IC0yMi4xMjQsMTguNTc0IC0xMi4yOTIsMTAuMTA2IC0yNS42NzYsMTguMTY0IC0yNC4xNzQsNDUuODg4IDAuNjgzLDEzLjY1NyAxMS4zMzYsMzAuMzE5IDI3LjMxNCwzOC4xMDQgOS4wMTQsNC4zNzEgMTkuMzk0LDYuMTQ2IDI5LjkxLDYuNjkyIDkuNDIzLDAuNDEgMjcuNDUxMDEsLTUuMTkgMzcuMjg0MDEsLTEzLjM4NCAxMC41MTYsLTguNzQgMTYuMzg5LC0yMS45ODggMTYuMzg5LC0zNS41MDggMCwtMTMuNjU4IC01LjQ2MywtMjYuNjMyIC0xNS43MDYsLTM1Ljc4MyAtNS44NzMsLTUuMzI2IC0xNS41NjkwMSwtMTEuNzQ1IC0yMS41NzgwMSwtMTUuMTYgLTYuMDA5LC0zLjQxNCAtMTMuNTIxLC0xMi45NzQgLTExLjA2MywtMjIuMTI0IHoiIC8+PHBhdGggZD0ibSAyNTEuNTM5LDE0MC44MDE3NyBjIC0xLjIyOSw2LjI4MyAtMi41OTUsMTcuNjE4IC04LjA1OCwyMS44NTIgLTIuMzIyLDEuNjM4IC00LjY0NCwzLjI3OCAtNy4xMDIsNC45MTYgLTkuODMzLDYuNjkzIC0xOS42NjcsMTIuOTc0IC0yNC4xNzMsMjkuMDkgLTAuOTU2LDMuNDE1IC0wLjEzNiw3LjEwMiAwLjY4NCwxMC41MTYgMi40NTgsOS44MzMgOS40MjMsMjAuNDg2IDE0Ljg4NiwyNi43NjkgMCwwLjI3MyAxLjA5MywwLjk1NiAxLjA5MywxLjIyOSA0LjUwNyw1LjMyNyA1Ljg3Myw2LjgyOSAyMi45NDQsMTAuNjUyIGwgLTAuNDEsMS45MTMgYyAtMTAuMjQzLC0yLjczMSAtMTguNzEsLTUuMTg5IC0yNC4wMzcsLTExLjMzNiAwLC0wLjEzNiAtMC45NTYsLTEuMDkzIC0wLjk1NiwtMS4wOTMgLTUuNzM2LC02LjU1NiAtMTIuNzAyLC0xNy40ODEgLTE1LjI5NiwtMjcuNzI0IC0wLjk1NiwtNC4wOTggLTEuNzc1LC03LjIzOCAtMC42ODMsLTExLjQ3MyA0LjY0MywtMTYuNjYxIDE0Ljc1LC0yMy4yMTcgMjQuOTkzLC0zMC4xODIgMi4zMjIsLTEuNTAyIDUuMDUzLC0yLjg2OSA3LjIzOCwtNC42NDQgNC4yMzMsLTMuMTQgNi41NTQsLTEyLjcwMSA4Ljg3NywtMjAuNDg1IHoiIC8+PHBhdGggZD0ibSAyNTUuOTA2MjUsMTY2Ljc0OTUxIGMgMC4xMzcsNy4xMDIgLTAuNTU2MjUsMTAuNjY0NzUgMS4yMTg3NSwxNS43MTg3NSAxLjA5MiwzLjAwNCA0Ljc4Miw3LjEwMTUgNS44NzUsMTEuMDYyNSAxLjUwMiw1LjMyNyAzLjEzOCwxMS4xOTkwMSAzLDE0Ljc1MDAxIDAsNC4wOTc5OSAtMC4yNTYyNSwxMS43NDI0OSAtMi4wMzEyNSwxOS45Mzc0OSAtMS4zNTM2Miw2Ljc3MTA4IC00LjQ3MzIzLDEyLjU4MTUzIC05LjcxODc1LDE1Ljg3NSAtNS4zNzMyNywtMS4xMDY0NCAtMTEuNjgyMjQsLTIuOTk1MjEgLTE1LjQwNjI1LC02LjE4NzUgLTcuMjM4LC02LjI4MiAtMTMuNjQ4NzUsLTE2Ljc4NjUgLTE0LjQ2ODc1LC0yNS45Mzc1IC0wLjY4MiwtNy41MTA5OSA2LjI3Mjc1LC0xOC41ODg1IDE1Ljk2ODc1LC0yNC4xODc1IDguMTk0LC00Ljc4IDEwLjEsLTEwLjIyNzc1IDExLjg3NSwtMTguOTY4NzUgLTIuNDU4LDcuNjQ4IC00Ljc2NjUsMTQuMDU5MjUgLTEyLjY4NzUsMTguMTU2MjUgLTExLjQ3Miw2LjAwOSAtMTcuMzU4NSwxNi4wOTYyNiAtMTYuODEyNSwyNS42NTYyNSAwLjgxOSwxMi4yOTEgNS43NDE1LDIwLjYxOTUgMTUuNDM3NSwyNy4zMTI1IDQuMDk3LDIuODY4IDExLjc1MTI1LDUuODk4NzUgMTYuNTMxMjUsNi43MTg3NSB2IC0wLjYyNSBjIDMuNjI0OTMsLTAuNjc4ODggOC4zMTgxOCwtNi42MzI2NyAxMC42NTYyNSwtMTQuNjg3NSAyLjA0OSwtNy4yMzggMi44NTY3NSwtMTYuNTAyIDIuNzE4NzUsLTIyLjM3NDk5IC0wLjEzNywtMy40MTQgLTEuNjQzLC0xMC44MDgwMSAtNC4zNzUsLTE3LjUwMDAxIC0xLjUwMiwtMy42ODcgLTMuODA5NSwtNy4zNzM3NSAtNS4zMTI1LC05Ljk2ODc1IC0xLjYzNywtMi41OTcgLTEuNjQ4NzUsLTguMTk1IC0yLjQ2ODc1LC0xNC43NSB6IiAvPjxwYXRoIGQ9Im0gMjU1LjA5Mzc1LDE5My41MzA3NiBjIDAuMTM2LDQuNzggMi4wNTYsMTAuOTA0NTEgMi44NzUsMTcuMTg3NTEgMC42ODQsNC42NDM5OSAwLjM4Nyw5LjMwODI0IDAuMjUsMTMuNDA2MjQgLTAuMTM0OTUsNC43NDMyMyAtMS43MTUyLDEzLjI0MjE4IC0zLjg3NSwxNy4zNzUgLTIuMDM2NzMsLTAuOTM0MDMgLTIuODMyOTQsLTEuOTk5MjIgLTQuMTU2MjUsLTMuNzE4NzUgLTEuNjM4LC0yLjMyMiAtMi43NTA3NSwtNC42NDQgLTMuODQzNzUsLTcuMzc1IC0wLjgxOSwtMi4wNDkgLTEuNzc2NSwtNC4zOTQgLTIuMTg3NSwtNy4xMjUgLTAuNTQ2LC00LjA5NyAtMC4zOTMsLTEwLjUwNjUgNC4yNSwtMTcuMDYyNDkgMy41NTEsLTUuMTkwMDEgNC4zNjQ3NSwtNS41ODQ3NiA1LjU5Mzc1LC0xMS41OTM3NiAtMS42NCw1LjMyNiAtMi44NjI1LDUuODY5IC02LjY4NzUsMTAuMzc1MDEgLTQuMjMzLDQuOTE3IC00LjkzNzUsMTIuMTU5MjQgLTQuOTM3NSwxOC4wMzEyNCAwLDIuNDU5IDAuOTgwNSw1LjE4NzI1IDEuOTM3NSw3Ljc4MTI1IDEuMDkyLDIuNzMyIDIuMDI5MjUsNS40NTIgMy41MzEyNSw3LjUgMi4yNTc5NiwzLjMyMDgyIDUuMTQ3OTgsNS4yMDkyMiA2LjU2MjUsNS41NjI1IDAuMDA5LDAuMDAyIDAuMDIyLC0wLjAwMiAwLjAzMTIsMCAwLjAzMDMsMC4wMDcgMC4wNjQ5LDAuMDI1NSAwLjA5MzcsMC4wMzEyIHYgLTAuMTU2MjUgYyAyLjY0OTgyLC0yLjk1NDM3IDQuMjQ0NDQsLTUuODg5MzQgNC43ODEyNSwtOC44NDM3NSAwLjY4MywtMy41NTEgMC44NCwtNy4xMDk3NSAxLjI1LC0xMS4zNDM3NSAwLjQwOSwtMy41NTEgMC4xMTIyNSwtOC4zMzQgLTAuODQzNzUsLTEzLjI0OTk5IC0xLjM2NSwtNi4xNDYgLTMuNjY5LC0xMi40MTIyNiAtNC42MjUsLTE2Ljc4MTI2IHoiIC8+PHBhdGggZD0ibSAyNTUuNDk5LDEzNS4wNjU3NyBjIDAuMTM3LDcuMTAxIDAuNjgzLDIwLjM1IDIuNTk1LDI1LjUzOSAwLjU0NiwxLjc3NSA1LjU5OSw5LjU2IDkuMTQ5LDE4Ljk4MyAyLjQ1OSw2LjU1NiAzLjAwNSwxMi41NjUgMy40MTUsMTQuMzQgMS42MzksNy43ODUgLTAuNDEsMjAuODk2IC0zLjE0MiwzMy4zMjQgLTEuMzY1LDYuNjkyIC02LjAwOSwxNS4wMjMgLTExLjMzNSwxOC4zMDEgbCAtMS4wOTIsMS45MTIgYyAzLjAwNSwtMC4xMzcgMTAuMzc5LC03LjM3NSAxMi45NzQsLTE2LjM4OSA0LjM3MSwtMTUuMjk2IDYuMTQ2LC0yMi4zOTggNC4wOTgsLTM5LjMzMyAtMC4yNzMsLTEuNjQgLTAuOTU2LC03LjIzOCAtMy41NTEsLTEzLjI0OCAtMy44MjQsLTkuMTUxIC05LjI4NywtMTcuODkxIC05Ljk2OSwtMTkuNjY3IC0xLjIzLC0yLjg2NyAtMi44NjksLTE1LjI5NSAtMy4xNDIsLTIzLjc2MiB6IiAvPjxwYXRoIGQ9Im0gMjU4LjA2MTUxLDEyNS4zNTMwMyBjIC0wLjQwNTE1LDcuMjk4MTIgLTAuNTEzNTEsOS45ODU3NCAwLjg1MTQ5LDE1LjMxMTc0IDEuNTAyLDUuODczIDkuMTUxLDE0LjM0IDEyLjI5MiwyNC4wMzcgNi4wMDksMTguNTc0IDQuNTA3LDQyLjg4NCAwLjEzNiw2MS44NjcgLTEuNjM4LDYuNjkxIC05LjQyNCwxNi4zODkgLTE3LjIwOCwxOS41MjkgbCA1LjczNiwxLjM2NiBjIDMuMTQxLC0wLjEzNyAxMS4xOTgsLTcuNjQ4IDE0LjM0LC0xNi4yNTIgNS4wNTIsLTEzLjUyMSA2LjAwOSwtMjkuNjM2IDMuOTYsLTQ2LjU3MSAtMC4xMzcsLTEuNjM5IC0yLjg2OSwtMTYuMjUyIC01LjQ2MywtMjIuMzk4IC0zLjY4OCwtOS4xNSAtMTAuMjQ0LC0xNy4zNDUgLTEwLjkyNiwtMTkuMTE5IC0xLjIyOCwtMy4wMDUgLTMuOTI2NTEsLTkuMjQzNjIgLTMuNzE4NDksLTE3Ljc3MDc0IHoiIC8+PHJlY3Qgd2lkdGg9IjAuNTUwNDEyIiBoZWlnaHQ9IjEyNi4wMTg5MSIgeD0iMjUzLjcxOTU5IiB5PSIxMjAuMjE2ODYiIC8+PC9nPjwvZz48L2c+PC9zdmc+';

/** The onion, `h` px tall (it is 2 : 3). */
const onion = (h) => `<img src="${ONION}" alt="" aria-hidden="true" style="height:${h}px;width:${Math.round((h * 2) / 3)}px;flex:none">`;

/** The onion in a ring that ripples: purple while Tor connects, green once it is on. */
const ripple = (tone, size) =>
  `<span class="tor-ripple ${tone}" style="width:${size}px;height:${size}px" aria-hidden="true"><i></i><i></i><i></i><b>${onion(Math.round(size * 0.36))}</b></span>`;

/**
 * The dotted world with the way connections go: from you (roughly, by your time zone) through two relays to the
 * exit; the line draws itself in and its traffic flows. `exit` null: only you. `label`: the map in words.
 * Each point's details (`tips`) are on an HTML spot over it, as every tooltip of a panel is (hover or Tab).
 */
function worldMap(you, exit, label, tips = {}) {
  const way = exit ? arc(you, exit) : null;
  const dotAt = (p, cls, r) => `<circle class="${cls}" cx="${p.x}" cy="${p.y}" r="${r}"/>`;
  // A spot over a point, placed by its share of the map's width and height. Its tooltip (a card in FilePilot
  // 0.9.1): a title, a line under it, a colour, tags, then the part drawn for it (tipPart, hidden beside the map:
  // FilePilot shows a copy); older apps show the lines. Read out as one sentence.
  const spot = (p, tip, cls) =>
    tip
      ? `<span class="tor-spot ${cls.slice(0, 1)}" style="left:${((p.x / 360) * 100).toFixed(2)}%;top:${(((p.y - MAP_TOP) / MAP_HEIGHT) * 100).toFixed(2)}%" data-tip-title="${esc(tip.title)}"${
          tip.sub ? ` data-tip-sub="${esc(tip.sub)}"` : ''
        }${tip.tone ? ` data-tip-tone="${esc(tip.tone)}"` : ''}${(tip.tags || []).length ? ` data-tip-tags="${esc(tip.tags.join(', '))}"` : ''}${
          tip.draw ? ` data-tip-part="tor-tip-${cls}"` : ''
        } data-tip="${esc(tip.lines.join('\n'))}" tabindex="0" role="img" aria-label="${esc(
          [tip.title, tip.sub, (tip.tags || []).join(', '), ...tip.lines.map((l) => l.replace('\t', ': '))].filter(Boolean).join('. '),
        )}"></span>${tip.draw ? `<div hidden id="tor-tip-${cls}">${tipPart(tip.draw)}</div>` : ''}`
      : '';
  const svg = `<svg class="tor-map" viewBox="0 ${MAP_TOP} 360 ${MAP_HEIGHT}" role="img" aria-label="${label}"><path class="tor-land" d="${LAND}"/>${
    way
      ? `<path class="tor-way" d="${way.d}" pathLength="1"/><path class="tor-flow" d="${way.d}"/>${way.relays.map((r) => dotAt(r, 'tor-relay', 2.6)).join('')}<circle class="tor-pulse" cx="${exit.x}" cy="${exit.y}" r="3.2"/>${dotAt(exit, 'tor-exit', 3.2)}`
      : ''
  }${dotAt(you, 'tor-you', 3.2)}</svg>`;
  const spots = `${way ? way.relays.map((r, i) => spot(r, (tips.relays || [])[i], `r${i}`)).join('') + spot(exit, tips.exit, 'x') : ''}${spot(you, tips.you, 'y')}`;
  return `<div class="tor-mapbox">${svg}${spots}</div>`;
}

/** Small line icons for the map's tooltips (24 px grid, drawn in the text's colour). */
const ICONS = {
  you: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  relay: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="3.4 3"/>',
  exit: '<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4M18 12H9"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="13" width="16" height="7" rx="1.5"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  blind: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  net: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 3 2.6 15 0 18M12 3c-2.6 3-2.6 15 0 18"/>',
};
const tipIcon = (name) => `<svg class="tt-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const HOPS = [
  ['you', 'You'],
  ['relay', '1st'],
  ['relay', '2nd'],
  ['exit', 'Exit'],
  ['server', 'Server'],
];
/** The way a connection goes, this point (`at`) lit: through Tor (purple) to the exit, then on to the server. */
const tipCircuit = (at) =>
  `<div class="tt-path">${HOPS.map(
    ([name, label], i) =>
      `${i ? `<span class="tt-ln${i === 4 ? ' out' : ''}"></span>` : ''}<span class="tt-n${i === at ? ' on' : ''}${i > 0 && i < 4 ? ' t' : ''}"><span class="tt-c">${tipIcon(name)}</span><small>${label}</small></span>`,
  ).join('')}</div>`;

/** A row of what a point knows (yes: it does, warn; no: it does not, ok; else plain). */
const fact = (name, label, value, tone = '') => `<div class="tt-see${tone ? ` ${tone}` : ''}">${tipIcon(name)}<span><small>${esc(label)}</small>${esc(value)}</span></div>`;

/** A figure with a bar under it (`share` 0..1). */
const stat = (label, value, unit, share, note = '') =>
  `<div class="tt-stat"><small>${esc(label)}</small><b>${esc(value)}<em>${esc(unit)}</em></b><span class="tt-bar"><i style="width:${Math.round(
    Math.max(0.04, Math.min(1, share)) * 100,
  )}%"></i></span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;

/**
 * What a tooltip of the map draws: you ({ kind: 'you', zone }), a relay ({ kind: 'relay', at, knows, not }) or
 * the exit ({ kind: 'exit', ip, speed, since, network, as }).
 */
function tipPart(d, year = new Date().getFullYear()) {
  if (d.kind === 'you')
    return `<div class="tt">${tipCircuit(0)}${d.zone ? fact('clock', 'Placed by your time zone', d.zone) : ''}${fact('blind', 'Servers never see', 'your address', 'no')}<p class="tt-note">Roughly: your address is never looked up.</p></div>`;
  if (d.kind === 'relay')
    return `<div class="tt">${tipCircuit(d.at)}${fact('eye', 'Knows', d.knows, 'yes')}${fact('blind', 'Doesn’t know', d.not, 'no')}<p class="tt-note">Tor picks it and doesn’t say which, so it is drawn along the way.</p></div>`;
  const mb = d.speed / 1e6;
  const years = d.since ? Math.max(0, year - Number(d.since)) : null;
  const stats = [
    d.speed ? stat('Speed', mb >= 10 ? mb.toFixed(0) : mb.toFixed(1), 'MB/s', Math.log10(1 + mb) / Math.log10(201)) : '',
    years !== null ? stat('Relay for', years < 1 ? '<1' : String(years), years === 1 ? 'year' : 'years', years / 10, `since ${d.since}`) : '',
  ].join('');
  return `<div class="tt">${tipCircuit(3)}${d.ip ? `<div class="tt-ip"><small>Servers see</small><b>${esc(d.ip)}</b></div>` : ''}${stats ? `<div class="tt-stats">${stats}</div>` : ''}${
    d.network ? fact('net', `Network${d.as ? ` · ${d.as}` : ''}`, d.network) : ''
  }</div>`;
}

const dot = (tone) => `<span class="tor-dot ${tone}"></span>`;

/** A switch (a button: FilePilot sends its action). */
const sw = (on, label, action, disabled = false) => `<button class="tor-sw" role="switch" aria-checked="${on}" aria-label="${label}" data-action="${action}"${disabled ? ' disabled' : ''}></button>`;

const STYLE = `<style>
.tor { --tp: #7D4698; --tp-text: color-mix(in srgb, #9A63BC 62%, var(--fp-text)); --tp-tint: color-mix(in srgb, #7D4698 16%, var(--fp-card)); --tp-line: color-mix(in srgb, #7D4698 45%, var(--fp-border));
  --ok-tint: color-mix(in srgb, var(--fp-ok) 14%, var(--fp-card)); --warn-tint: color-mix(in srgb, var(--fp-warn) 12%, var(--fp-card)); --warn-line: color-mix(in srgb, var(--fp-warn) 45%, var(--fp-border));
  display: flex; flex-direction: column; gap: 14px; padding: 2px 0 8px; }
.tor h1 { margin: 0; font-size: 18px; font-weight: 700; flex: 1; }
.tor h2 { margin: 0; font-size: 15px; font-weight: 700; }
.tor-head { display: flex; align-items: center; gap: 10px; }
.tor-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: var(--fp-sunken); color: var(--fp-text-2); white-space: nowrap; }
.tor-pill.on { background: var(--ok-tint); color: var(--fp-ok); } .tor-pill.go { background: var(--tp-tint); color: var(--tp-text); } .tor-pill.wait { background: var(--warn-tint); color: var(--fp-warn); }
.tor-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--fp-muted); }
.tor-dot.ok { background: var(--fp-ok); } .tor-dot.warn { background: var(--fp-warn); } .tor-dot.go { background: var(--tp-text); } .tor-dot.off { background: var(--fp-border-2); }
.tor-card { background: var(--fp-card); border: 1px solid var(--fp-border); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.tor-card.warn { background: var(--warn-tint); border-color: var(--warn-line); }
.tor-hero { align-items: center; text-align: center; }
.tor-cap { margin: 0; font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--fp-text-2); font-weight: 600; }
.tor-soft { color: var(--fp-text-2); margin: 0; } .tor-small { font-size: 11.5px; color: var(--fp-muted); margin: 0; }
.tor .tor-go { width: 100%; height: 42px; border: 0; border-radius: 10px; background: var(--tp); color: #fff; font-size: 14px; font-weight: 700; justify-content: center; gap: 8px; }
.tor .tor-go:hover:not(:disabled) { background: color-mix(in srgb, #7D4698 85%, #fff); }
.tor .tor-alt { height: 36px; border-radius: 10px; justify-content: center; font-weight: 600; }
.tor-row { display: flex; align-items: center; gap: 8px; } .tor-row > .grow { flex: 1; min-width: 0; }
.tor-ip { font-family: 'Fira Code', ui-monospace, monospace; font-size: 18px; font-weight: 500; }
.tor-path { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 11px; color: var(--fp-text-2); }
.tor-path span { padding: 2px 6px; border-radius: 6px; background: var(--fp-sunken); } .tor-path span.t { background: var(--tp-tint); color: var(--tp-text); }
.tor-list { background: var(--fp-card); border: 1px solid var(--fp-border); border-radius: 12px; overflow: hidden; margin: 0; padding: 0; list-style: none; }
.tor-list > li { display: flex; align-items: center; gap: 10px; padding: 9px 12px; } .tor-list > li + li { border-top: 1px solid var(--fp-border); }
.tor-name { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.35; } .tor-name b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tor-name small { font-size: 11.5px; color: var(--fp-muted); } .tor-name small.warn { color: var(--fp-warn); }
.tor-link { border: 0; background: none; padding: 0; height: auto; color: var(--tp-text); font-weight: 600; font-size: 11.5px; cursor: pointer; }
.tor-sw { width: 36px; height: 20px; border-radius: 999px; border: 0; padding: 0; background: var(--fp-border-2); position: relative; flex: none; }
.tor-sw::after { content: ''; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: left .15s; }
.tor-sw[aria-checked="true"] { background: var(--tp); } .tor-sw[aria-checked="true"]::after { left: 19px; }
.tor-bar { height: 8px; border-radius: 999px; background: var(--fp-sunken); overflow: hidden; } .tor-bar i { display: block; height: 100%; border-radius: 999px; background: var(--tp); transition: width .4s; }
.tor-steps { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; } .tor-steps li { display: flex; align-items: center; gap: 10px; }
.tor-steps li.next { color: var(--fp-muted); } .tor-steps li.now { font-weight: 600; }
.tor-log { font-family: 'Fira Code', ui-monospace, monospace; font-size: 11px; color: var(--fp-text-2); background: var(--fp-sunken); border-radius: 8px; padding: 8px 10px; margin: 0; overflow-wrap: anywhere; }
.tor-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 4px 3px 10px; border-radius: 999px; background: var(--tp-tint); color: var(--tp-text); font-weight: 600; }
.tor-chip button { width: 20px; height: 20px; border: 0; border-radius: 50%; background: transparent; color: inherit; padding: 0; justify-content: center; }
.tor-opt { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--fp-border); cursor: pointer; }
.tor-opt.on { border-color: var(--tp); background: var(--tp-tint); } .tor-opt input { accent-color: #9A63BC; margin: 2px 0 0; }
.tor-ripple { position: relative; display: grid; place-items: center; flex: none; }
.tor-ripple i { position: absolute; inset: 25%; border-radius: 50%; border: 2px solid var(--rc); background: color-mix(in srgb, var(--rc) 10%, transparent); opacity: .3; transform: scale(1.3); animation: tor-rip 2.6s cubic-bezier(.2,.6,.35,1) infinite; }
.tor-ripple i:nth-child(2) { animation-delay: .87s; opacity: .18; transform: scale(1.6); } .tor-ripple i:nth-child(3) { animation-delay: 1.73s; opacity: .08; transform: scale(1.9); }
.tor-ripple b { position: relative; width: 50%; height: 50%; border-radius: 50%; display: grid; place-items: center; border: 2px solid var(--rc); background: var(--rb); }
.tor-ripple.go { --rc: #9A63BC; --rb: var(--tp-tint); } .tor-ripple.go b { animation: tor-breathe 2.6s ease-in-out infinite; }
.tor-ripple.on { --rc: var(--fp-ok); --rb: var(--ok-tint); } .tor-ripple.on i { animation-duration: 3.2s; }
.tor-map { display: block; width: 100%; height: auto; margin: -4px 0 -2px; overflow: visible; }
.tor-land { fill: none; stroke: color-mix(in srgb, var(--fp-text) 22%, transparent); stroke-width: 1.9; stroke-linecap: round; }
.tor-way { fill: none; stroke: color-mix(in srgb, var(--fp-ok) 55%, transparent); stroke-width: 1.4; stroke-dasharray: 1; stroke-dashoffset: 0; animation: tor-draw 1.1s ease-out; }
.tor-flow { fill: none; stroke: var(--fp-ok); stroke-width: 1.6; stroke-linecap: round; stroke-dasharray: 2 7; animation: tor-flow 1.1s linear infinite; }
.tor-relay { fill: var(--tp-text); stroke: color-mix(in srgb, #9A63BC 40%, transparent); stroke-width: 3; paint-order: stroke; }
.tor-you { fill: var(--fp-text); stroke: color-mix(in srgb, var(--fp-text) 35%, transparent); stroke-width: 3; paint-order: stroke; }
.tor-path i.d { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 4px; vertical-align: 1px; background: var(--fp-text); } .tor-path i.d.r { background: var(--tp-text); } .tor-path i.d.x { background: var(--fp-ok); }
.tor-exit { fill: var(--fp-ok); stroke: var(--fp-card); stroke-width: 1.4; }
.tor-mapbox { position: relative; margin: -4px 0 -2px; }
.tor-mapbox .tor-map { margin: 0; }
.tor-spot { position: absolute; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; cursor: help; outline: none; transition: box-shadow .15s; }
.tor-spot:hover, .tor-spot:focus-visible { box-shadow: 0 0 0 2px var(--rc, var(--fp-text)) inset; }
.tor-spot.r { --rc: #9A63BC; } .tor-spot.x { --rc: var(--fp-ok); }
.tor-pulse { fill: none; stroke: var(--fp-ok); stroke-width: 1.2; transform-box: fill-box; transform-origin: center; opacity: 0; animation: tor-pulse 2.2s ease-out infinite; }
/* The map's tooltips (drawn by tipPart; FilePilot shows a copy in its card, outside .tor: --tip-tone is the card's colour) */
.tt { display: flex; flex-direction: column; gap: 7px; }
.tt-i { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.tt-path { display: flex; align-items: flex-start; padding: 2px 0 4px; }
.tt-n { display: flex; flex-direction: column; align-items: center; gap: 3px; width: 34px; flex: none; }
.tt-n small { font-size: 9.5px; color: var(--fp-muted); line-height: 1; }
.tt-c { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; color: var(--fp-text-2); background: var(--fp-sunken); border: 1.5px solid var(--fp-border-2); }
.tt-n.t .tt-c { color: #B58AD2; border-color: color-mix(in srgb, #9A63BC 55%, var(--fp-border)); background: color-mix(in srgb, #7D4698 14%, var(--fp-sunken)); }
.tt-n.on .tt-c { color: var(--tip-tone); border-color: var(--tip-tone); background: color-mix(in srgb, var(--tip-tone) 20%, var(--fp-card)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--tip-tone) 22%, transparent); }
.tt-n.on small { color: var(--tip-tone); font-weight: 700; }
.tt-ln { flex: 1; height: 2px; margin: 12px -3px 0; border-radius: 2px; background: color-mix(in srgb, #9A63BC 70%, transparent); }
.tt-ln.out { background: repeating-linear-gradient(90deg, var(--fp-border-2) 0 4px, transparent 4px 7px); }
.tt-see { display: flex; align-items: center; gap: 9px; padding: 6px 9px; border-radius: 8px; background: var(--fp-sunken); }
.tt-see > .tt-i { width: 24px; height: 24px; padding: 5px; border-radius: 50%; color: var(--fp-text-2); background: color-mix(in srgb, var(--fp-text) 8%, transparent); }
.tt-see.yes > .tt-i { color: var(--fp-warn); background: color-mix(in srgb, var(--fp-warn) 16%, transparent); }
.tt-see.no > .tt-i { color: var(--fp-ok); background: color-mix(in srgb, var(--fp-ok) 16%, transparent); }
.tt-see span { display: flex; flex-direction: column; min-width: 0; font-weight: 600; font-size: 11.5px; line-height: 1.3; overflow-wrap: anywhere; }
.tt-see small, .tt-stat small, .tt-ip small { font-size: 10px; font-weight: 500; color: var(--fp-muted); }
.tt-ip { display: flex; flex-direction: column; padding: 6px 10px; border-radius: 8px; border-left: 3px solid var(--tip-tone); background: color-mix(in srgb, var(--tip-tone) 10%, var(--fp-sunken)); }
.tt-ip b { font: 600 15px/1.3 'Fira Code', ui-monospace, monospace; }
.tt-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.tt-stat { display: flex; flex-direction: column; gap: 3px; padding: 7px 9px; border-radius: 8px; background: var(--fp-sunken); }
.tt-stat b { font-size: 17px; font-weight: 700; line-height: 1.1; } .tt-stat b em { font-style: normal; font-size: 10px; font-weight: 600; color: var(--fp-text-2); margin-left: 3px; }
.tt-bar { height: 4px; border-radius: 4px; background: color-mix(in srgb, var(--fp-text) 10%, transparent); overflow: hidden; } .tt-bar i { display: block; height: 100%; border-radius: 4px; background: var(--tip-tone); }
.tt-note { margin: 0; font-size: 10.5px; color: var(--fp-muted); }
@keyframes tor-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes tor-flow { to { stroke-dashoffset: -9; } }
@keyframes tor-pulse { from { transform: scale(1); opacity: .8; } to { transform: scale(3.4); opacity: 0; } }
@keyframes tor-rip { from { transform: scale(.62); opacity: .7; } to { transform: scale(1.95); opacity: 0; } }
@keyframes tor-breathe { 50% { transform: scale(1.06); } }
@media (prefers-reduced-motion: reduce) { .tor-ripple i, .tor-ripple b, .tor-way, .tor-flow, .tor-pulse { animation: none !important; } }
</style>`;

// ── plugins/tor/src/panel.js ──────────────────────────────────────────────────

// The Tor side panel: off, connecting, on, waiting for Tor, a server that refuses Tor; FilePilot's own Tor's settings.

/** What the panel shows: the main view, or FilePilot's own Tor's settings (with what is changed, not saved yet). */
let view = 'main';
let draft = null;

const SOURCE_TEXT = {
  browser: 'Tor Browser’s Tor',
  service: 'The Tor service on this computer',
  own: 'FilePilot’s own Tor',
  there: 'A Tor that was already running',
};
const PROTOCOL = (p) => String(p || '').toUpperCase();
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** Where "you" are on the map: roughly, by this computer's time zone (its address is never looked up). */
const HOME = (() => {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const year = new Date().getFullYear();
    // Its standard time (not summer time): the larger offset of January's and July's.
    const standard = Math.max(new Date(year, 0, 1).getTimezoneOffset(), new Date(year, 6, 1).getTimezoneOffset());
    return { ...homePoint(zone, standard), zone };
  } catch {
    return { ...homePoint('', 0), zone: '' };
  }
})();

const TRADEMARK = '<p class="tor-small">Tor and the onion logo are trademarks of <a href="https://www.torproject.org">The Tor Project</a>. This plugin is not endorsed by it.</p>';

/** What is on this computer, for the "off" view (asked again after half a minute). */
let found = { at: 0, text: '' };
async function foundText() {
  if (Date.now() - found.at < 30000) return found.text;
  let text;
  if (await FilePilotAPI.probeProxy(BROWSER_PORT).catch(() => false)) text = 'Tor Browser is open: its Tor is used.';
  else if (await FilePilotAPI.probeProxy(SERVICE_PORT).catch(() => false)) text = 'A Tor service answers on port 9050: it is used.';
  else {
    const { tor } = await torProgram().catch(() => ({ tor: null }));
    text = tor ? `Found Tor${/Tor Browser/i.test(tor.path) ? ' in Tor Browser' : ''}, which FilePilot starts for you.` : 'No Tor found yet: install Tor Browser, or choose tor.exe in this plugin’s settings.';
  }
  found = { at: Date.now(), text };
  return text;
}

function head(pill) {
  return `<div class="tor-head">${onion(30)}<h1>Tor</h1>${pill}</div>`;
}
const pill = (tone, text) => `<span class="tor-pill ${tone}">${dot(tone === 'on' ? 'ok' : tone === 'wait' ? 'warn' : tone === 'go' ? 'go' : 'off')}${esc(text)}</span>`;

/** One saved connection: whether Tor carries it, and how it is doing. */
function connectionRow(c, sc, ch, ex, phase) {
  if (!c.routable) return `<li>${dot('off')}<span class="tor-name"><b>${esc(c.name)}</b><small>${esc(PROTOCOL(c.protocol))} · cannot go through Tor</small></span><span class="tor-small">Directly</span></li>`;
  const toggle = sc === 'all' ? '' : sw(ch.includes(c.id), esc(`${c.name} through Tor`), `conn:${esc(c.id)}`);
  if (sc === 'all' && ex.includes(c.id)) {
    return `<li>${dot('off')}<span class="tor-name"><b>${esc(c.name)}</b><small>Directly, after Tor was refused</small></span><button class="small" data-action="back:${esc(c.id)}">Back on Tor</button></li>`;
  }
  if (sc !== 'all' && !ch.includes(c.id)) return `<li>${dot('off')}<span class="tor-name"><b>${esc(c.name)}</b><small>${esc(PROTOCOL(c.protocol))} · directly</small></span>${toggle}</li>`;
  const live = phase === 'on' || phase === 'waiting' || phase === 'starting';
  if (live && c.failure) {
    const tryIt = phase === 'on' && canTry() ? `<button class="tor-link" data-action="try:${esc(c.id)}">Try other addresses</button>` : '';
    return `<li>${dot('warn')}<span class="tor-name"><b>${esc(c.name)}</b><small class="warn" title="${esc(c.failure)}">Refused through Tor</small></span>${tryIt}${toggle}</li>`;
  }
  const waits = phase === 'waiting' || phase === 'starting';
  const tone = !live ? 'off' : c.open ? (waits ? 'warn' : 'ok') : 'off';
  const sub = !live ? `${PROTOCOL(c.protocol)} · through Tor once it is on` : c.open ? (waits ? 'waiting for Tor' : `${PROTOCOL(c.protocol)} · open, through Tor`) : `${PROTOCOL(c.protocol)} · through Tor when opened`;
  return `<li>${dot(tone)}<span class="tor-name"><b>${esc(c.name)}</b><small class="${tone === 'warn' ? 'warn' : ''}">${esc(sub)}</small></span>${toggle}</li>`;
}

function connections(list, sc, ch, ex, phase) {
  const rows = list.map((c) => connectionRow(c, sc, ch, ex, phase)).join('');
  const count = sc === 'all' ? (ex.length ? `All but ${ex.length}` : 'All connections') : 'All connections';
  return `<section class="fp-stack" style="gap:8px">
    <div class="tor-row"><h3 class="tor-cap grow">Through Tor</h3><span class="tor-soft">${count}</span>${sw(sc === 'all', 'All connections through Tor', 'scope')}</div>
    ${list.length ? `<ul class="tor-list">${rows}</ul>` : '<p class="tor-small">No saved connections yet.</p>'}
    <p class="tor-small">${sc === 'all' ? 'Every connection goes through Tor while it is on, new ones too.' : 'Only the ones switched on here.'}</p>
  </section>`;
}

function offView(problem, foundLine, source) {
  const options = [
    ['auto', 'Automatic (the best found)'],
    ['browser', 'Tor Browser’s'],
    ['service', 'A Tor service (9050)'],
    ['own', 'FilePilot’s own'],
  ];
  return `<section class="tor-card tor-hero">
    ${onion(76)}
    <h2>Connect to Tor</h2>
    <p class="tor-soft">Servers see a Tor address instead of yours, for the connections you choose below.</p>
    ${problem}
    <button class="tor-go" data-action="on" ${state.busy ? 'disabled' : ''}>${icon('Power')} Connect</button>
    <label class="tor-row" style="width:100%;text-align:left"><span class="grow tor-soft">Which Tor</span>
      <select name="source" data-action="source" style="width:auto">${options.map(([v, l]) => `<option value="${v}" ${v === source ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <p class="tor-small">${esc(foundLine)} <button class="tor-link" data-action="own-settings">FilePilot’s own Tor…</button></p>
  </section>`;
}

async function connectingView() {
  const own = state.source === 'own';
  const steps = stagesOf(state.percent, own)
    .map((s) => `<li class="${s.state}">${s.state === 'done' ? `<span style="color:var(--fp-ok)">${icon('Check')}</span>` : s.state === 'now' ? `<span style="color:var(--tp-text)">${icon('LoaderCircle')}</span>` : `<span style="color:var(--fp-muted)">${icon('Circle')}</span>`}<span class="grow">${esc(s.label)}</span></li>`)
    .join('');
  const waiting = (await carriedOpen()).length;
  return `<section class="tor-card">
      <div style="align-self:center">${ripple('go', 132)}</div>
      <div class="tor-row"><h2 class="grow">Connecting to Tor</h2><span class="tor-ip" style="font-size:15px;color:var(--tp-text)">${state.percent}%</span></div>
      <div class="tor-bar" role="progressbar" aria-label="Connecting to Tor" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${state.percent}"><i style="width:${Math.max(3, state.percent)}%"></i></div>
      <ol class="tor-steps">${steps}</ol>
      ${state.line ? `<p class="tor-log">${esc(state.line)}</p>` : ''}
      <button class="tor-alt" data-action="off">Cancel</button>
    </section>
    ${waiting ? `<div class="tor-card" style="flex-direction:row;align-items:center;gap:10px;padding:12px">${dot('warn')}<span><b>${plural(waiting, 'connection')} wait${waiting === 1 ? 's' : ''} for Tor.</b> <span class="tor-soft">They do not go out with your own address meanwhile.</span></span></div>` : ''}
    <div class="tor-card" style="border-style:dashed;gap:6px;padding:12px"><b>Taking long?</b><span class="tor-soft">The network you are on may block Tor. A bridge reaches Tor in a way that is harder to block.</span><button class="tor-link" style="align-self:flex-start" data-action="own-settings">Use a bridge</button></div>`;
}

async function carriedOpen() {
  const all = await FilePilotAPI.connections().catch(() => []);
  const sc = await scope();
  const ch = await chosen();
  const ex = await except();
  return all.filter((c) => c.routable && c.open !== false && (sc === 'all' ? !ex.includes(c.id) : ch.includes(c.id)));
}

function onView(carriedCount) {
  const exit = state.exit;
  const since = state.events.find((e) => e.text === 'Tor is on');
  return `<div class="tor-row" style="gap:14px">${ripple('on', 84)}<span class="tor-name"><b style="font-size:14px;white-space:normal">Your connections go through Tor</b><small>${since ? `Since ${esc(clock(since.at))} · ` : ''}${plural(carriedCount, 'connection')}</small></span></div>
    <section class="tor-card">
      <p class="tor-cap">Servers see</p>
      ${worldMap(HOME, exit ? countryPoint(exit.country) : null, esc(`Map: from you (placed by your time zone${HOME.zone ? `, ${HOME.zone}` : ''}) through 2 Tor relays to the exit${exit ? ` in ${exit.countryName}` : ''}`), mapTips(exit))}
      <div class="fp-stack" style="gap:2px"><span class="tor-ip">${esc(state.ip || '…')}</span>
        <span class="tor-soft">${state.isTor === false ? '<b style="color:var(--fp-error)">Not a Tor address!</b>' : exit ? `${esc(exit.countryName)}${exit.nickname ? ` · exit relay <b>${esc(exit.nickname)}</b>` : ''}` : 'A Tor exit'}</span></div>
      <div class="tor-path"><span title="Placed on the map by your computer’s time zone: your address is never looked up"><i class="d"></i>You</span>${icon('ArrowRight')}<span class="t"><i class="d r"></i>2 relays</span>${icon('ArrowRight')}<span class="t"><i class="d x"></i>${exit ? `Exit in ${esc(exit.countryName)}` : 'Exit'}</span>${icon('ArrowRight')}<span>Servers</span></div>
      <div class="tor-row"><button class="tor-go grow" style="height:38px;font-size:13px" data-action="new" ${state.busy ? 'disabled' : ''}>${icon('RefreshCw')} New address</button><button class="tor-alt" data-action="check">Check</button></div>
      <div class="tor-row" style="border-top:1px solid var(--fp-border);padding-top:10px"><span class="grow tor-small">${esc(SOURCE_TEXT[state.source] || 'Tor')}${state.checked ? ` · checked ${esc(clock(state.checked))}` : ''}</span><button class="tor-link" data-action="own-settings">Exit country</button></div>
    </section>`;
}

/**
 * What each point of the map says on hover or focus: a title, a line under it, a colour, tags, then rows
 * ("Label\tvalue"; a line without a tab is a note). The exit's from the Tor Project's list of relays.
 */
function mapTips(exit) {
  const drawn = 'Tor chose it and does not say which, so it is drawn on the way.';
  const relay = '#9A63BC';
  return {
    you: {
      title: 'You',
      sub: 'Where your connection starts',
      tone: 'info',
      draw: { kind: 'you', zone: HOME.zone },
      lines: [HOME.zone && `Placed by\t${HOME.zone}`, 'Roughly, by your time zone. Your address is never looked up, and servers never see it.'].filter(Boolean),
    },
    relays: [
      { title: '1st relay', sub: 'Guard · the way in', tone: relay, draw: { kind: 'relay', at: 1, knows: 'your address', not: 'where you connect' }, lines: ['Knows\tyour address', 'Doesn’t know\twhere you connect', drawn] },
      { title: '2nd relay', sub: 'Middle · in between', tone: relay, draw: { kind: 'relay', at: 2, knows: 'only the relays beside it', not: 'you, or where you connect' }, lines: ['Knows\tonly the relays beside it', 'Doesn’t know\tyour address, where you connect', drawn] },
    ],
    exit: exit
      ? {
          title: exit.nickname || 'Exit relay',
          sub: `Exit relay · ${exit.countryName}`,
          tone: 'ok',
          tags: exit.flags || [],
          draw: { kind: 'exit', ip: state.ip, speed: exit.speed, since: exit.since, network: exit.network, as: exit.as },
          lines: [
            state.ip && `Address\t${state.ip}`,
            exit.network && `Network\t${exit.network}${exit.as ? ` (${exit.as})` : ''}`,
            exit.since && `Relay since\t${exit.since}`,
            exit.speed && `Speed\t${(exit.speed / 1e6).toFixed(1)} MB/s`,
            'Servers see this address.',
          ].filter(Boolean),
        }
      : null,
  };
}

async function waitingView(problem) {
  const open = (await carriedOpen()).length;
  const what = state.lost || (problem ? 'Tor is not running' : 'Tor stopped');
  const events = state.events.map((e) => `<li><span class="tor-ip" style="font-size:11.5px;color:var(--fp-muted)">${esc(clock(e.at))}</span><span class="grow">${esc(e.text)}</span></li>`).join('');
  return `<section class="tor-card warn">
      <div class="tor-row" style="align-items:flex-start;gap:10px"><span style="color:var(--fp-warn)">${icon('TriangleAlert')}</span><span class="fp-stack" style="gap:4px"><h2>${esc(what)}</h2>
        <p class="tor-soft">${problem ? `${esc(problem)} ` : state.port ? `It stopped answering on port ${state.port}. ` : ''}<b>${open ? plural(open, 'connection') : 'The connections it carries'} wait${open === 1 ? 's' : ''}</b>: they do not go out with your own address.</p></span></div>
      <button class="tor-go" data-action="own" ${state.busy ? 'disabled' : ''}>${state.source === 'own' ? 'Start FilePilot’s own Tor again' : 'Start FilePilot’s own Tor'}</button>
      <button class="tor-alt" data-action="off" ${state.busy ? 'disabled' : ''}>Turn Tor off: connect directly</button>
      <p class="tor-small">${state.source === 'browser' ? 'Or open Tor Browser again: FilePilot notices within 10 seconds and the connections carry on. ' : 'FilePilot asks Tor again every 10 seconds. '}<button class="tor-link" data-action="recheck">Check now</button></p>
    </section>
    ${events ? `<section class="fp-stack" style="gap:8px"><h3 class="tor-cap">What happened</h3><ul class="tor-list">${events}</ul></section>` : ''}`;
}

/** What "Try other addresses" found: each address tried, and each server's answer. */
function triedView(t) {
  const rounds = t.rounds
    .map((r, i) => {
      const ok = t.ids.filter((id) => t.results[id] && t.results[id][i]).length;
      const said = t.ids.length === 1 ? (ok ? '<b style="color:var(--fp-ok)">worked</b>' : '<b style="color:var(--fp-error)">refused</b>') : `${ok} of ${t.ids.length} worked`;
      return `<li><span class="tor-ip" style="font-size:12px;width:118px">${esc(r.ip || '?')}</span><span class="grow tor-soft">${esc(r.country || '')}</span><span>${said}</span></li>`;
    })
    .join('');
  const refused = t.ids.filter((id) => (t.results[id] || []).length && !t.results[id].some(Boolean));
  const worked = t.ids.filter((id) => (t.results[id] || []).some(Boolean));
  const names = (ids) => ids.map((id) => t.names[id]).join(', ');
  const verdict = refused.length
    ? `<div class="fp-stack" style="gap:6px;border-top:1px solid var(--fp-border);padding-top:12px">
        <h2>${esc(names(refused))} ${refused.length === 1 ? 'refuses' : 'refuse'} Tor</h2>
        <p class="tor-soft">${refused.length === 1 ? 'Its host' : 'Their hosts'} most likely block${refused.length === 1 ? 's' : ''} Tor addresses, as many shared hosts do. An unusual port (an SSH port like 65002) is also allowed by fewer Tor exits.</p>
        ${t.errors[refused[0]] ? `<p class="tor-small">${esc(t.errors[refused[0]])}</p>` : ''}
      </div>
      <button class="tor-go" data-action="direct">Let ${refused.length === 1 ? 'it' : 'them'} connect directly</button>
      <p class="tor-small" style="margin-top:-4px">With your own address. Every other connection stays on Tor, new ones too.</p>
      <div class="tor-row"><button class="tor-alt grow" data-action="try-more">Try ${TRIES} more</button><button class="tor-alt grow" data-action="keep">Keep ${refused.length === 1 ? 'it' : 'them'} on Tor</button></div>`
    : '';
  const fine = worked.length ? `<p class="tor-soft">${icon('Check')} ${esc(names(worked))} worked through Tor${t.rounds.length > 1 && worked.length === 1 ? `, on the ${ordinal(firstOk(t, worked[0]) + 1)} address` : ''}.</p>` : '';
  return `<section class="tor-card">
    <p class="tor-cap">${t.running ? 'Trying other Tor addresses…' : `Tried ${plural(t.rounds.length, 'Tor address', 'Tor addresses')}`}</p>
    <ul class="tor-steps" style="gap:6px">${rounds || '<li class="next">Asking Tor for a new address…</li>'}</ul>
    ${t.running ? '' : fine + verdict}
    ${!t.running && !refused.length ? '<button class="tor-alt" data-action="keep">Done</button>' : ''}
  </section>`;
}
const firstOk = (t, id) => (t.results[id] || []).findIndex(Boolean);
const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

async function mainView() {
  const sc = await scope();
  const ch = await chosen();
  const ex = await except();
  const list = await FilePilotAPI.connections().catch(() => []);
  // Tor failed while it was on: the route stays (its connections wait), so it can still be turned off.
  const held = state.phase === 'error' && (await get('on')) === 'true';
  const problem = state.problem && !held ? `<div class="fp-notice error" style="text-align:left">${icon('CircleAlert')}<div>${esc(state.problem)}${/not on this computer|Tor Browser is not open/.test(state.problem) ? ' <a href="https://www.torproject.org/download/">torproject.org/download</a>' : ''}</div></div>` : '';
  const note = state.note ? `<div class="fp-notice info">${icon('Info')}<div>${esc(state.note)}</div></div>` : '';
  let top;
  let pillHtml;
  if (state.phase === 'on') {
    pillHtml = pill('on', 'Connected');
    const carriedCount = list.filter((c) => c.routable && (sc === 'all' ? !ex.includes(c.id) : ch.includes(c.id))).length;
    top = `${onView(carriedCount)}${state.tried ? triedView(state.tried) : ''}`;
  } else if (state.phase === 'starting') {
    pillHtml = pill('go', 'Connecting');
    top = await connectingView();
  } else if (state.phase === 'waiting' || held) {
    pillHtml = pill('wait', held ? 'Not running' : 'Waiting for Tor');
    top = await waitingView(held ? state.problem : '');
  } else {
    pillHtml = pill('', 'Off');
    top = offView(problem, await foundText(), (await get('source')) || 'auto');
  }
  const foot =
    state.phase === 'on'
      ? `<div class="tor-row"><span class="grow tor-small">FilePilot asks every 30 s that Tor still answers.</span><button class="tor-alt" style="padding:0 14px" data-action="off" ${state.busy ? 'disabled' : ''}>${icon('Power')} Turn off</button></div>`
      : state.phase === 'off' || (state.phase === 'error' && !held)
        ? `<div class="tor-card" style="flex-direction:row;gap:10px;padding:12px"><span style="color:var(--tp-text)">${icon('Lock')}</span><span class="tor-soft">While Tor is on, these never go out without it: if Tor stops, they wait.</span></div>${TRADEMARK}`
        : '';
  return `${head(pillHtml)}${note}${top}${connections(list, sc, ch, ex, state.phase === 'error' && held ? 'waiting' : state.phase)}${foot}`;
}

// ── FilePilot's own Tor: exit countries and bridges ──────────────────────

async function ownView() {
  const d = draft;
  const running = state.source === 'own' && state.phase !== 'off';
  const chips = d.countries.map((c) => `<span class="tor-chip">${esc(countryName(c))}<button data-action="country-rm:${esc(c)}" aria-label="${esc(`Remove ${countryName(c)}`)}">×</button></span>`).join('');
  const left = COUNTRIES.filter((c) => !d.countries.includes(c)).sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const add = `<select name="country" data-action="country-add" aria-label="Add a country" style="width:auto;border-radius:999px"><option value="">+ Add a country</option>${left.map((c) => `<option value="${c}">${esc(countryName(c))}</option>`).join('')}</select>`;
  const { tor } = await torProgram().catch(() => ({ tor: null }));
  const ly = tor ? await lyrebird(folderOf(tor.path)).catch(() => null) : null;
  const kinds = {
    none: ['None', 'Straight to the Tor network'],
    snowflake: ['Snowflake', 'Built in; looks like a video call'],
    obfs4: ['obfs4', 'Built-in bridges; looks like random data'],
    custom: ['My bridges', 'Lines from bridges.torproject.org, or from someone you trust'],
  };
  const radios = BRIDGE_KINDS.map(
    (k) => `<label class="tor-opt${d.bridge === k ? ' on' : ''}"><input type="radio" name="bridge" value="${k}" data-action="bridge" ${d.bridge === k ? 'checked' : ''}><span class="tor-name"><b>${kinds[k][0]}</b><small>${esc(kinds[k][1])}</small></span></label>`,
  ).join('');
  const bad = d.bridge === 'custom' ? parseBridges(d.lines).bad : [];
  return `<div class="tor-head"><button class="tor-link" data-action="main" style="font-size:13px">${icon('ChevronLeft')} Tor</button><h1 style="text-align:right">FilePilot’s own Tor</h1></div>
    <p class="tor-soft">These apply to the Tor FilePilot starts. Tor Browser’s Tor keeps its own settings.</p>
    ${state.note ? `<div class="fp-notice info">${icon('Info')}<div>${esc(state.note)}</div></div>` : ''}
    <section class="tor-card">
      <h2>Exit country</h2>
      <div class="tor-row" style="flex-wrap:wrap;gap:6px">${chips}${add}</div>
      <p class="tor-small">${d.countries.length ? 'Only exits in these countries are used. The fewer, the slower Tor gets, and the easier to tell apart.' : 'Any country: Tor chooses.'}</p>
    </section>
    <section class="tor-card">
      <h2>Bridges</h2>
      <p class="tor-soft">For networks that block Tor. Slower: use one only when Tor does not connect without it.</p>
      <fieldset style="border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:8px"><legend class="tor-cap" style="margin-bottom:4px">Bridge</legend>${radios}</fieldset>
      ${d.bridge === 'custom' ? `<textarea name="bridgeLines" rows="4" placeholder="obfs4 192.0.2.10:443 FINGERPRINT cert=… iat-mode=0" aria-label="Your bridge lines, one a line" style="font-family:'Fira Code',ui-monospace,monospace;font-size:11px">${esc(d.lines)}</textarea>${bad.length ? `<p class="tor-small" style="color:var(--fp-error)">Not bridge lines: ${esc(bad.slice(0, 2).join(' · '))}</p>` : ''}` : ''}
      ${d.bridge !== 'none' ? `<p class="tor-small">${ly ? `${icon('Check')} Uses the bridge program that came with Tor (lyrebird).` : `${icon('CircleAlert')} The bridge program (lyrebird) is not next to this Tor: install Tor Browser or the Tor Expert Bundle.`}</p>` : ''}
    </section>
    <div class="tor-row"><span class="grow tor-small">${running ? 'Tor starts again with these when you save.' : 'Used the next time FilePilot starts its own Tor.'}</span><button class="tor-go" style="width:auto;padding:0 18px;height:38px" data-action="own-save">Save</button></div>`;
}

async function openOwn() {
  draft = { countries: await exitCountries(), bridge: BRIDGE_KINDS.includes(await get('bridge')) ? await get('bridge') : 'none', lines: (await get('bridgeLines')) || '' };
  view = 'own';
}

FilePilotAPI.registerPanel(PANEL, {
  title: 'Tor',
  icon: 'Waypoints',
  render: async () => `${STYLE}<div class="tor">${view === 'own' && draft ? await ownView() : await mainView()}</div>`,
  onAction: async (action, values) => {
    state.note = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    try {
      if (draft && typeof values.bridgeLines === 'string') draft.lines = values.bridgeLines;
      if (action === 'on') await start();
      else if (action === 'off') await stop();
      else if (action === 'own') {
        if (state.source === 'own' || state.phase === 'error') await FilePilotAPI.stopProgram('tor').catch(() => false);
        state.phase = 'off';
        await start('own');
      } else if (action === 'new') await newAddress();
      else if (action === 'check') await checkAddress();
      else if (action === 'recheck') await recheck();
      else if (action === 'source') {
        await save('source', ['auto', 'browser', 'service', 'own'].includes(String(values.source)) ? String(values.source) : 'auto');
        found.at = 0;
      } else if (action === 'scope') {
        await save('scope', (await scope()) === 'all' ? 'chosen' : 'all');
        await changedScope();
      } else if (verb === 'conn') {
        const list = await chosen();
        await save('chosen', list.includes(arg) ? list.filter((x) => x !== arg) : [...list, arg]);
        await changedScope();
      } else if (verb === 'try') await tryOthers([arg]);
      else if (action === 'try-more' && state.tried) await tryOthers(state.tried.ids.filter((id) => !state.tried.results[id].some(Boolean)));
      else if (action === 'keep') state.tried = null;
      else if (action === 'direct' && state.tried) {
        const ids = state.tried.ids.filter((id) => !state.tried.results[id].some(Boolean));
        const names = ids.map((id) => state.tried.names[id]).join(', ');
        await goDirect(ids);
        state.note = `${names} ${ids.length === 1 ? 'connects' : 'connect'} directly now, with your own address. Every other connection stays on Tor.`;
      } else if (verb === 'back') await backOnTor(arg);
      else if (action === 'own-settings') await openOwn();
      else if (action === 'main') view = 'main';
      else if (verb === 'country-add' && draft) draft.countries = cleanCountries([...draft.countries, String(values.country || '')]);
      else if (verb === 'country-rm' && draft) draft.countries = draft.countries.filter((c) => c !== arg);
      else if (action === 'bridge' && draft) draft.bridge = BRIDGE_KINDS.includes(String(values.bridge)) ? String(values.bridge) : 'none';
      else if (action === 'own-save' && draft) {
        if (draft.bridge === 'custom' && !parseBridges(draft.lines).lines.length) throw new Error('Paste at least one bridge line, or choose Snowflake or obfs4.');
        await save('exitCountries', draft.countries);
        await save('bridge', draft.bridge);
        await save('bridgeLines', draft.lines);
        view = 'main';
        draft = null;
        const again = await restartOwn();
        state.note = again ? 'Saved: FilePilot’s own Tor starts again with these.' : 'Saved: used the next time FilePilot starts its own Tor.';
      }
    } catch (e) {
      state.note = e instanceof Error ? e.message : String(e);
    }
  },
});

// ── plugins/tor/src/main.js ───────────────────────────────────────────────────

// Tor for FilePilot: send the connections you choose (or all) through Tor,
// so servers see a Tor address instead of yours, with a new address when you
// ask. It uses Tor Browser's Tor when it is open (or a Tor service), else it
// starts its own Tor while FilePilot runs (exit countries and bridges are
// its own). While Tor is on, the connections it carries never connect
// without it: FilePilot refuses them until Tor answers, and this plugin
// watches that Tor still answers. A server that refuses Tor gets other
// addresses tried, or goes directly while every other stays on Tor.
// New address: Tor gives each SOCKS user name its own circuit.
// Tor and the onion logo are trademarks of The Tor Project; this plugin is
// not endorsed by it.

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

if (typeof module !== 'undefined') module.exports = { newCircuit, bootstrap, torProblem, routeOf, TOR_PLACES, stagesOf, exitArgs, countryName, parseBridges, bridgeLines, bridgeArgs, builtinFrom, pathFrom, homePoint, arc, countryPoint };
