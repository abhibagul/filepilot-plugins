// Reading what Tor says (how far it has started, what went wrong) and what FilePilot's own Tor is started with
// (exit countries, bridges); the route FilePilot sends connections on.

/** A new SOCKS user name: Tor gives it a circuit of its own, so a new exit address. */
export function newCircuit() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `filepilot-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** How far Tor got, from its log lines: { percent, text, line } of the last "Bootstrapped" line. */
export function bootstrap(lines) {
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
export function stagesOf(percent, own) {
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
export function torProblem(lines) {
  const bad = (lines || []).filter((l) => /\[(err|warn)\]/i.test(l)).map((l) => l.replace(/^.*\[(err|warn)\]\s*/i, ''));
  if (bad.some((l) => /Address already in use|Could not bind/i.test(l))) return 'The port is taken by another program: change the port in the settings.';
  if (bad.some((l) => /ClientTransportPlugin|managed proxy|pluggable transport/i.test(l))) return `The bridge program did not start: ${bad.slice(-1)[0]}`;
  return bad.slice(-2).join(' ') || (lines || []).slice(-1)[0] || 'Tor stopped.';
}

/**
 * The route FilePilot gets: all connections (but `except`, which go directly) or the chosen ones.
 * FilePilot before 0.9.1 knows no "except": there all go through Tor.
 */
export function routeOf(port, circuit, scope, chosen, except = []) {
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
export function homePoint(zone, standardOffset) {
  const lon = Math.max(-170, Math.min(175, -(Number(standardOffset) || 0) / 4));
  const z = String(zone || '');
  const region = z.split('/')[0];
  const lat = region === 'America' ? (SOUTH_AMERICA.test(z) ? -15 : 38) : { Europe: 50, Asia: 28, Africa: 5, Australia: -28, Pacific: -15, Atlantic: 30, Indian: -10 }[region] ?? 20;
  return { x: Math.round(lon + 180), y: Math.round(90 - lat) };
}

/** The curve from a to b, bowed upwards, and its points a third and two thirds along (where the relays are drawn). */
export function arc(a, b) {
  const lift = Math.max(12, Math.hypot(b.x - a.x, b.y - a.y) * 0.3);
  const c = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - lift };
  const at = (t) => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y });
  const r = (n) => Math.round(n * 10) / 10;
  return { d: `M${r(a.x)} ${r(a.y)}Q${r(c.x)} ${r(c.y)} ${r(b.x)} ${r(b.y)}`, relays: [at(1 / 3), at(2 / 3)].map((p) => ({ x: r(p.x), y: r(p.y) })) };
}

// ── Exit countries ────────────────────────────────────────────────────────

/** Countries with many Tor exits, to choose from (two-letter codes). */
export const COUNTRIES = ['at', 'au', 'be', 'bg', 'br', 'ca', 'ch', 'cz', 'de', 'dk', 'ee', 'es', 'fi', 'fr', 'gb', 'gr', 'hk', 'hr', 'hu', 'ie', 'il', 'in', 'is', 'it', 'jp', 'lt', 'lu', 'lv', 'md', 'nl', 'no', 'nz', 'pl', 'pt', 'ro', 'rs', 'se', 'sg', 'si', 'sk', 'ua', 'us', 'za'];

const REGIONS = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

/** A country's name from its code ("de" → Germany). */
export function countryName(code) {
  const c = String(code || '').toUpperCase();
  try {
    return (REGIONS && REGIONS.of(c)) || c;
  } catch {
    return c;
  }
}

/** Codes kept: two letters each, once. */
export const cleanCountries = (list) => [...new Set((Array.isArray(list) ? list : []).map((c) => String(c).toLowerCase()).filter((c) => /^[a-z]{2}$/.test(c)))];

/** Tor's words for exits in these countries only (Tor takes ExitNodes as a rule, not a wish). */
export function exitArgs(countries) {
  const cc = cleanCountries(countries);
  return cc.length ? ['--ExitNodes', cc.map((c) => `{${c}}`).join(',')] : [];
}

// ── Bridges ───────────────────────────────────────────────────────────────

/**
 * The bridges Tor Browser has built in, as the Tor Project publishes them
 * (bridges.torproject.org/moat/circumvention/builtin, 2026-12-25). Read again
 * from there when it answers; these when it does not (where Tor is blocked).
 */
export const BUILTIN_BRIDGES = {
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

export const BRIDGE_KINDS = ['none', 'snowflake', 'obfs4', 'custom'];

/** A bridge line Tor takes: "[transport] address:port [fingerprint] [key=value…]", without "Bridge". */
const BRIDGE_LINE = /^(?:(obfs4|snowflake|webtunnel|meek_lite)\s+)?(?:\[[0-9a-fA-F:.]+\]|[0-9.]+):\d{1,5}(?:\s+\S+)*$/;

/** Bridge lines someone pasted (from bridges.torproject.org, or a friend): one a line; "Bridge " and comments left out, others refused. */
export function parseBridges(text) {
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
export function builtinFrom(json) {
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
export function bridgeLines(kind, custom, builtin = BUILTIN_BRIDGES) {
  if (kind === 'snowflake' || kind === 'obfs4') return (builtin && builtin[kind] && builtin[kind].length ? builtin : BUILTIN_BRIDGES)[kind];
  if (kind === 'custom') return parseBridges(custom).lines;
  return [];
}

/**
 * Tor's words for bridges: UseBridges, each Bridge, and the transport program (lyrebird) for
 * obfs4, Snowflake, webtunnel and meek lines. `exec` is its path as Tor reads it: Tor splits it
 * at spaces, so FilePilot starts Tor in its own folder and gives the path from there.
 */
export function bridgeArgs(lines, exec) {
  if (!lines.length) return [];
  const transports = lines.some((l) => /^(obfs4|snowflake|webtunnel|meek_lite)\s/.test(l));
  if (transports && !exec) throw new Error('Bridges need lyrebird, the bridge program that comes with Tor Browser and the Tor Expert Bundle: install one of them.');
  if (transports && /\s/.test(exec)) throw new Error(`Tor cannot start the bridge program from a folder whose path has a space (${exec}): move the Tor Expert Bundle to a folder without one.`);
  return ['--UseBridges', '1', ...(transports ? ['--ClientTransportPlugin', `meek_lite,obfs4,snowflake,webtunnel exec ${exec}`] : []), ...lines.flatMap((l) => ['--Bridge', l])];
}

/** `file`'s path from `dir` when it is inside it ("PluggableTransports\lyrebird.exe"), else its full path. */
export function pathFrom(dir, file) {
  const d = String(dir).replace(/[\\/]+$/, '').toLowerCase();
  const f = String(file);
  return f.toLowerCase().startsWith(`${d}\\`) || f.toLowerCase().startsWith(`${d}/`) ? f.slice(d.length + 1) : f;
}

/** The folder a file is in. */
export const folderOf = (path) => String(path).replace(/[\\/][^\\/]*$/, '');
