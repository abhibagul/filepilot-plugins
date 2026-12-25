// Containers for Docker: built by scripts/bundle.mjs from plugins/docker/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── shared/html.js (esc, btn, notice) ─────────────────────────────────────────

// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** A button that runs an action of the panel. `label` is HTML. */
const btn = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;

/** A note at the top of a panel: { kind: 'error' | 'ok' | 'warn' | 'info', text }, or nothing. */
const notice = (n) => (n ? `<div class="fp-notice ${n.kind === 'error' ? 'error' : n.kind === 'ok' ? 'ok' : n.kind === 'warn' ? 'warn' : ''}">${esc(n.text)}</div>` : '');

// ── shared/format.js (plural) ─────────────────────────────────────────────────

// Numbers and sizes in words.

/** "1 file", "2,500 files"; `many` for words that do not just take an s. */
const plural = (n, one, many = one + 's') => `${Number(n).toLocaleString('en')} ${n === 1 ? one : many}`;

// ── plugins/docker/src/words.js ───────────────────────────────────────────────

// Sizes, times and states in words.

const UNITS = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };

/** "1.703MiB", "456MB", "12.3kB", "0B" → bytes. */
function parseSize(s) {
  const m = String(s || '')
    .trim()
    .match(/^([\d.]+)\s*([kmgt]?i?b?)$/i);
  if (!m) return 0;
  let u = (m[2] || 'b').toLowerCase();
  if (!u.endsWith('b')) u += 'b';
  return Number(m[1]) * (UNITS[u] || 1);
}

/** Bytes for people: "456 MB", "9.6 MB", "114 kB". */
function human(n) {
  if (!(n > 0)) return '0 B';
  const u = ['B', 'kB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) {
    n /= 1000;
    i++;
  }
  return `${n >= 100 || i === 0 ? Math.round(n) : Number(n.toFixed(1))} ${u[i]}`;
}

/** A length of time in words: "6 minutes", "2 days". */
function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return plural(s, 'second');
  const m = Math.round(s / 60);
  if (m < 60) return plural(m, 'minute');
  const h = Math.round(m / 60);
  if (h < 48) return plural(h, 'hour');
  const d = Math.round(h / 24);
  if (d < 60) return plural(d, 'day');
  if (d < 730) return plural(Math.round(d / 30), 'month');
  return plural(Math.round(d / 365), 'year');
}

/** Nanoseconds (Docker's health check times) as "5 s" or "2 min". */
function nsText(ns) {
  const s = Math.round(Number(ns || 0) / 1e9);
  if (!s) return '';
  return s < 120 ? `${s} s` : `${Math.round(s / 60)} min`;
}

const two = (n) => String(n).padStart(2, '0');
/** A date as this computer's clock: "10:38:01", with the day when not today. */
function clock(d, withSeconds = true) {
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  const t = `${two(x.getHours())}:${two(x.getMinutes())}${withSeconds ? ':' + two(x.getSeconds()) : ''}`;
  const now = new Date();
  return x.toDateString() === now.toDateString() ? t : `${x.toLocaleString('en', { month: 'short' })} ${x.getDate()} ${t}`;
}

/** What is wrong with a container, if anything. */
function problemOf(c) {
  if (c.health === 'unhealthy') return { kind: 'unhealthy', label: 'unhealthy', tone: 'bad' };
  if (c.state === 'restarting') return { kind: 'restarting', label: 'restarting', tone: 'warn' };
  if (c.state === 'dead') return { kind: 'dead', label: 'dead', tone: 'bad' };
  // Stopped by docker stop (0, or 137 / 143 when killed after its time) is not a problem.
  if (c.state === 'exited' && c.exitCode !== null && ![0, 130, 137, 143].includes(c.exitCode)) return { kind: 'failed', label: `exited (${c.exitCode})`, tone: 'bad' };
  return null;
}

/** A container's colour: ok, warn, bad or off. */
function toneOf(c) {
  const p = problemOf(c);
  if (p) return p.tone;
  if (c.state === 'running') return 'ok';
  if (c.state === 'paused' || c.health === 'starting') return 'warn';
  return 'off';
}

/** A container's state in a few words: "healthy · 4 min", "up 2 h", "exited (0) · 2 h ago". */
function shortState(c) {
  const p = problemOf(c);
  if (p) return p.label;
  if (c.state === 'paused') return 'paused';
  const short = (s) =>
    s
      .replace(/^About an? /i, '1 ')
      .replace(/^Less than a second/i, '0 s')
      .replace(/ seconds?/, ' s')
      .replace(/ minutes?/, ' min')
      .replace(/ hours?/, ' h')
      .replace(/ days?/, ' d')
      .replace(/ weeks?/, ' wk')
      .replace(/ months?/, ' mo');
  if (c.state === 'running') {
    const up = /^Up (.+?)(?: \(|$)/i.exec(c.status);
    const t = up ? short(up[1]) : '';
    return c.health === 'healthy' ? `healthy${t ? ` · ${t}` : ''}` : `up${t ? ` ${t}` : ''}`;
  }
  const ago = /\)\s+(.+?) ago/.exec(c.status);
  return `${c.exitCode !== null ? `exited (${c.exitCode})` : c.state}${ago ? ` · ${short(ago[1])} ago` : ''}`;
}

// ── plugins/docker/src/parse.js ───────────────────────────────────────────────

// Reading what docker prints: JSON lines, containers, projects, logs, processes, events, disk use, a dry run, file listings.

/** `s` as one word for a POSIX shell. */
function sh(s) {
  const t = String(s);
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(t) ? t : `'${t.replace(/'/g, `'\\''`)}'`;
}

/**
 * A command line as words, as a shell splits it ('…' and "…" keep spaces, \ takes the next sign as it is):
 * for the command of `docker run`, so each word goes to the container and nothing of it runs on the server.
 */
function shellWords(s) {
  const out = [];
  let cur = '';
  let word = false;
  let q = '';
  const t = String(s || '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q === "'") {
      if (c === "'") q = '';
      else cur += c;
    } else if (q === '"') {
      if (c === '"') q = '';
      else if (c === '\\' && '"\\$`'.includes(t[i + 1] || '')) cur += t[++i];
      else cur += c;
    } else if (c === "'" || c === '"') {
      q = c;
      word = true;
    } else if (c === '\\' && i + 1 < t.length) {
      cur += t[++i];
      word = true;
    } else if (/\s/.test(c)) {
      if (word) out.push(cur);
      cur = '';
      word = false;
    } else {
      cur += c;
      word = true;
    }
  }
  if (q) throw new Error(`A ${q === '"' ? 'double' : 'single'} quote in the command is not closed`);
  if (word) out.push(cur);
  return out;
}

/** Lines of `docker … --format '{{json .}}'` as objects (other lines, e.g. warnings, left out). */
function jsonLines(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      /* not JSON */
    }
  }
  return out;
}

/** The JSON array or object in a command's output (docker compose ls, docker inspect). */
function jsonValue(text) {
  const s = String(text || '');
  const i = s.search(/[[{]/);
  if (i < 0) return null;
  try {
    return JSON.parse(s.slice(i));
  } catch {
    return null;
  }
}

/** The exit code in "Exited (1) 2 minutes ago" or "Restarting (1) 3 seconds ago". */
function exitCodeOf(status) {
  const m = /^(?:Exited|Restarting) \((-?\d+)\)/i.exec(String(status || ''));
  return m ? Number(m[1]) : null;
}

/** A container from `docker ps --format '{{json .}}'`. */
function toContainer(o) {
  const status = String(o.Status || '');
  const state = String(o.State || (/^Up/i.test(status) ? (/Paused/i.test(status) ? 'paused' : 'running') : /^Restarting/i.test(status) ? 'restarting' : /^Exited/i.test(status) ? 'exited' : /^Created/i.test(status) ? 'created' : 'unknown')).toLowerCase();
  const labels = {};
  for (const kv of String(o.Labels || '').split(',')) {
    const i = kv.indexOf('=');
    if (i > 0) labels[kv.slice(0, i)] = kv.slice(i + 1);
  }
  const health = /\(healthy\)/i.test(status) ? 'healthy' : /\(unhealthy\)/i.test(status) ? 'unhealthy' : /health: starting/i.test(status) ? 'starting' : null;
  return {
    id: String(o.ID || ''),
    name: String(o.Names || '').split(',')[0],
    image: String(o.Image || ''),
    state,
    status,
    health,
    exitCode: exitCodeOf(status),
    ports: String(o.Ports || ''),
    mounts: String(o.Mounts || '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean),
    created: String(o.RunningFor || o.CreatedAt || ''),
    project: labels['com.docker.compose.project'] || null,
    service: labels['com.docker.compose.service'] || null,
    workdir: labels['com.docker.compose.project.working_dir'] || null,
    configFiles: labels['com.docker.compose.project.config_files'] || null,
  };
}

/** Published ports, short: "0.0.0.0:8080->80/tcp, :::8080->80/tcp" → ["8080→80"]. */
function shortPorts(ports) {
  const seen = new Set();
  for (const p of String(ports || '').split(',')) {
    const m = p.trim().match(/:(\d+)->(\d+)\/(\w+)/);
    if (m) seen.add(`${m[1]}→${m[2]}${m[3] === 'udp' ? '/udp' : ''}`);
  }
  return [...seen];
}

/** Compose projects from `docker compose ls -a --format json`. */
function toProjects(list) {
  return (Array.isArray(list) ? list : []).map((p) => ({
    name: String(p.Name || ''),
    status: String(p.Status || ''),
    files: String(p.ConfigFiles || '')
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean),
    running: /running\((\d+)\)/i.test(String(p.Status || '')) ? Number(RegExp.$1) : 0,
  }));
}

/** The compose command for a project: its files (-f) and name (-p). */
function composeCmd(project, args) {
  const files = (project.files || []).map((f) => `-f ${sh(f)}`).join(' ');
  return `docker compose ${files} -p ${sh(project.name)} ${args}`.replace(/\s+/g, ' ').trim();
}

/** "Permission denied … docker.sock" and other failures, in words. */
function explain(err) {
  const m = String((err && err.message) || err || '');
  if (/command not found|docker: not found|No such file or directory.*docker/i.test(m)) return { kind: 'missing', text: 'Docker is not installed on this server (or not on its PATH).' };
  if (/permission denied.*docker(\.sock|_engine)|Got permission denied/i.test(m)) return { kind: 'denied', text: 'Your user may not use Docker on this server: add it to the docker group (sudo usermod -aG docker $USER, then sign in again), or allow sudo for docker.' };
  if (/Cannot connect to the Docker daemon|Is the docker daemon running/i.test(m)) return { kind: 'stopped', text: 'Docker is installed, but its service is not running (sudo systemctl start docker).' };
  if (/a password is required|sudo: a terminal is required/i.test(m)) return { kind: 'sudo', text: 'sudo asks for a password here: FilePilot can only use sudo when it needs none for docker.' };
  if (/docker: 'compose' is not a docker command|unknown command "compose"/i.test(m)) return { kind: 'nocompose', text: 'Docker Compose v2 (docker compose) is not installed on this server.' };
  return { kind: 'error', text: m.replace(/^Command failed:\s*/, '').trim() };
}

/** Bind mounts and volumes of `docker inspect`: [{ type, source, destination, rw }]. */
function mountsOf(inspect) {
  const c = Array.isArray(inspect) ? inspect[0] : inspect;
  return ((c && c.Mounts) || []).map((m) => ({ type: String(m.Type || ''), name: m.Name || null, source: String(m.Source || ''), destination: String(m.Destination || ''), rw: m.RW !== false }));
}

const SECRET = /pass|secret|token|key|auth|credential|private|pwd/i;

/** Environment of `docker inspect`; values of secret-looking names hidden unless `shown` has the name. */
function envOf(inspect, shown) {
  const c = Array.isArray(inspect) ? inspect[0] : inspect;
  return ((c && c.Config && c.Config.Env) || []).map((kv) => {
    const i = String(kv).indexOf('=');
    const k = i < 0 ? String(kv) : String(kv).slice(0, i);
    const v = i < 0 ? '' : String(kv).slice(i + 1);
    const secret = SECRET.test(k) && !!v;
    return { key: k, value: secret && !(shown && shown.has(k)) ? '••••••' : v, secret };
  });
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

function checkName(name, what = 'container') {
  const n = String(name || '').trim();
  if (!NAME.test(n) && !/^[0-9a-f]{12,64}$/.test(n)) throw new Error(`“${name}” is not a ${what} name`);
  return n;
}

/** Warnings and errors in log lines. */
function levelOf(line) {
  if (/\b(error|fatal|crit(ical)?|panic|exception|emerg)\b|\[(E|ERR|ERROR)\]|level=(error|fatal)/i.test(line)) return 'error';
  if (/\bwarn(ing)?\b|\[W\]|level=warn/i.test(line)) return 'warn';
  return '';
}

/** A log line that starts with its own date and time: "2026-12-25 10:38:01", "[2026/12/25 4:13:59]" (MariaDB pads the hour with a space). */
const OWN_TIME = /^\[?\d{4}[-/]\d\d[-/]\d\d[ T]+\d{1,2}:\d\d/;

/** `docker logs --timestamps` lines: { at, text, level }; a line with its own date and time is not given Docker's. */
function parseLog(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .filter((l) => l)
    .map((l) => {
      const m = l.match(/^(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d))\s(.*)$/);
      const text = m ? m[2] : l;
      const own = OWN_TIME.test(text);
      return { at: m && !own ? clock(m[1]) : '', text, level: levelOf(text), code: httpCode(text) };
    });
}

/** The processes of `docker top`: { head, rows } (the last column, the command, keeps its spaces). */
function parseTop(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (!lines.length) return { head: [], rows: [] };
  const head = lines[0].trim().split(/\s+/);
  const rows = lines.slice(1).map((l) => {
    const parts = l.trim().split(/\s+/);
    return [...parts.slice(0, head.length - 1), parts.slice(head.length - 1).join(' ')];
  });
  return { head, rows };
}

/** `ls -lA` in a container: [{ name, dir, link, size, when, perms }]. */
function parseLs(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 8 || !/^[-dlcbps][rwxsStT-]{9}/.test(p[0])) continue;
    // A device has "major, minor" where a file has its size.
    const dev = /^[cb]/.test(p[0]) && /,$/.test(p[4]);
    const at = dev ? 6 : 5;
    const rest = p.slice(at + 3).join(' ');
    const [name, link] = p[0][0] === 'l' ? rest.split(' -> ') : [rest, null];
    if (!name || name === '.' || name === '..') continue;
    out.push({ name, dir: p[0][0] === 'd', link: link || null, size: dev ? 0 : Number(p[4]) || 0, when: p.slice(at, at + 3).join(' '), perms: p[0] });
  }
  return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

/** `docker stats` lines by container name. */
function toStats(list) {
  const out = {};
  for (const s of list) {
    const [used, limit] = String(s.MemUsage || '').split('/');
    out[String(s.Name || s.Container)] = { cpu: parseFloat(s.CPUPerc) || 0, mem: parseSize(used), limit: parseSize(limit), net: String(s.NetIO || ''), block: String(s.BlockIO || ''), pids: String(s.PIDs || '') };
  }
  return out;
}

/** An event of `docker events` in words: { at, who, what, tone }. */
function describeEvent(e) {
  const a = (e.Actor && e.Actor.Attributes) || {};
  // An image without a name is called by its id: the first 12 of its sha256.
  const raw = String(a.name || (e.Actor && e.Actor.ID) || '');
  const who = /^sha256:[0-9a-f]+$/.test(raw) || /^[0-9a-f]{64}$/.test(raw) ? raw.replace(/^sha256:/, '').slice(0, 12) : raw;
  const act = String(e.Action || e.status || '');
  const at = Number(e.time) * 1000 || Date.now();
  if (e.Type === 'image') return { at, who, kind: 'image', what: act === 'pull' ? 'image pulled' : act === 'delete' ? 'image removed' : `image: ${act}`, tone: act === 'pull' ? 'info' : 'off' };
  if (act.startsWith('health_status')) {
    const st = act.split(':').slice(1).join(':').trim();
    return { at, who, kind: 'container', what: `health check: ${st}`, tone: st === 'healthy' ? 'ok' : 'bad' };
  }
  const code = a.exitCode;
  const words = { create: ['made', 'info'], start: ['started', 'ok'], die: [code && code !== '0' ? `stopped with exit code ${code}` : 'stopped', code && !['0', '137', '143'].includes(code) ? 'warn' : 'off'], pause: ['paused', 'warn'], unpause: ['resumed', 'ok'], oom: ['ran out of memory', 'bad'], destroy: ['removed', 'off'], rename: [`renamed${a.oldName ? ` (was ${String(a.oldName).replace(/^\//, '')})` : ''}`, 'info'], update: ['settings changed', 'info'] }[act] || [act, 'off'];
  return { at, who, kind: 'container', what: words[0], tone: words[1] };
}

/** Events, newest first, the same thing in a row said once with how many times. */
function groupEvents(list) {
  const out = [];
  for (const e of [...list].sort((a, b) => b.at - a.at)) {
    const same = out.find((x) => x.who === e.who && x.what === e.what);
    if (same) same.times += 1;
    else out.push({ ...e, times: 1 });
  }
  return out;
}

const EVENT_FILTER = ['create', 'start', 'die', 'pause', 'unpause', 'oom', 'destroy', 'rename', 'health_status', 'update', 'pull', 'delete'].map((e) => `--filter event=${e}`).join(' ');

/**
 * Disk use by type ({ Images: { count, active, size, free } … }) from `docker system df -v`, worked out item
 * by item: Docker 29's own "reclaimable" counts every image as reclaimable even when containers use them all.
 */
function dfOfVerbose(all) {
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  const size = (x) => parseSize(String(x.Size || '').split(' ')[0]);
  const images = all.Images || [];
  const conts = all.Containers || [];
  const vols = all.Volumes || [];
  const cache = all.BuildCache || [];
  const usedImg = (m) => Number(m.Containers) > 0;
  const running = (c) => /running|paused|restarting/i.test(String(c.State || c.Status || ''));
  const usedVol = (v) => Number(v.Links) > 0;
  return {
    Images: { count: images.length, active: images.filter(usedImg).length, size: sum(images, size), free: sum(images.filter((m) => !usedImg(m)), size) },
    Containers: { count: conts.length, active: conts.filter(running).length, size: sum(conts, size), free: sum(conts.filter((c) => !running(c)), size) },
    'Local Volumes': { count: vols.length, active: vols.filter(usedVol).length, size: sum(vols, size), free: sum(vols.filter((v) => !usedVol(v)), size) },
    'Build Cache': { count: cache.length, active: cache.filter((b) => b.InUse === true || b.InUse === 'true').length, size: sum(cache, size), free: sum(cache.filter((b) => !(b.InUse === true || b.InUse === 'true')), size) },
  };
}

/** The status code of a web server's access log line, or 0: "GET / HTTP/1.1" 404 … */
function httpCode(text) {
  const m = String(text).match(/"[A-Z]{3,7} [^"]*" (\d{3}) /) || String(text).match(/\bstatus[=:] ?(\d{3})\b/i);
  return m ? Number(m[1]) : 0;
}

/** "1.3kB / 126B" (docker stats) as [1300, 126]. */
function ioPair(text) {
  const [a, b] = String(text || '').split('/');
  return [parseSize(a), parseSize(b)];
}

/**
 * What `compose up -d --dry-run` says it would do, in words: "Applying it makes web again; db and cache
 * stay as they are." Lines: " DRY-RUN MODE -  Container shop-web-1  Recreate".
 */
function dryRunPlan(text, members) {
  const did = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/Container\s+(\S+)\s+(Recreate|Recreating|Recreated|Create|Creating|Created|Running|Start|Starting|Started|Stop|Stopping|Stopped|Remove|Removing|Removed)\b/);
    if (m) {
      const was = did.get(m[1]);
      const verb = /^Recreat/.test(m[2]) ? 'again' : /^Creat/.test(m[2]) ? 'new' : /^Start/.test(m[2]) ? 'start' : /^(Stop|Remov)/.test(m[2]) ? 'gone' : 'stays';
      // The strongest of what is said about a container counts.
      const rank = { stays: 0, start: 1, new: 2, again: 3, gone: 4 };
      if (!was || rank[verb] > rank[was]) did.set(m[1], verb);
    }
  }
  const pulls = [...String(text || '').matchAll(/-\s+(\S+)\s+Pulling\b/g)].map((m) => m[1]);
  const nameOf = (full) => {
    const c = (members || []).find((x) => x.name === full);
    return c && c.service ? c.service : full;
  };
  const by = (v) => [...did].filter(([, x]) => x === v).map(([n]) => nameOf(n));
  const list = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  const parts = [];
  if (by('again').length) parts.push(`makes ${list(by('again'))} again${pulls.some((p) => by('again').includes(p)) ? ' (new image)' : ''}`);
  if (by('new').length) parts.push(`makes ${list(by('new'))}`);
  if (by('start').length) parts.push(`starts ${list(by('start'))}`);
  if (by('gone').length) parts.push(`removes ${list(by('gone'))}`);
  const stay = by('stays');
  if (!parts.length) return did.size ? 'Applying it changes nothing that runs.' : '';
  return `Applying it ${list(parts)}${stay.length ? `; ${list(stay)} ${stay.length === 1 ? 'stays' : 'stay'} as ${stay.length === 1 ? 'it is' : 'they are'}` : ''}.`;
}

/** How many lines of `text` are not in `base` (the yaml's header: "2 lines changed"). */
function linesChanged(base, text) {
  const left = new Map();
  for (const l of String(base || '').split('\n')) left.set(l, (left.get(l) || 0) + 1);
  let n = 0;
  for (const l of String(text || '').split('\n')) {
    const k = left.get(l) || 0;
    if (k) left.set(l, k - 1);
    else n += 1;
  }
  return n;
}

/**
 * The folder listing the container connection reads (one line a file): "d|4096|1739487851|drwxr-xr-x|root|root|apk".
 * Type d (a folder, or a link to one), l (a link) or f.
 */
function parseEntries(text, dir) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^([dlf])\|(\d+)\|(\d+)\|([^|]*)\|([^|]*)\|([^|]*)\|(.+)$/);
    if (!m) continue;
    const name = m[7];
    if (name === '.' || name === '..' || name.includes('/')) continue;
    const isDir = m[1] === 'd';
    out.push({
      name,
      path: `${dir === '/' ? '' : dir.replace(/\/+$/, '')}/${name}`,
      entry_type: isDir ? 'directory' : m[1] === 'l' ? 'symlink' : 'file',
      size: isDir ? null : Number(m[2]),
      modified: Number(m[3]) ? new Date(Number(m[3]) * 1000).toISOString() : null,
      permissions: m[4].length === 10 ? m[4].slice(1) : m[4],
      owner: m[5],
      group: m[6],
    });
  }
  return out;
}

/** Base64 text (from the server) as bytes. */
function fromB64(s) {
  const bin = atob(String(s || '').replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Text as base64 (UTF-8), to write files on the server without quoting. */
const b64 = (s) => bytesB64(new TextEncoder().encode(String(s)));

/** A .env file: [{ k, v }] (comments and blank lines left out, quotes taken off). */
function parseEnvFile(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out.push({ k: m[1], v });
  }
  return out;
}

// ── plugins/docker/src/docker.js ──────────────────────────────────────────────

// Running docker on the server (with sudo when it needs it), and what was read lately, kept for a few seconds.

/** Per server: whether docker runs with sudo -n. */
const useSudo = new Map();

const serverKey = (ctx) => (ctx && ctx.connection && (ctx.connection.id || ctx.connection.name)) || (ctx && ctx.server) || 'server';

/**
 * Run docker on the server: `args` after "docker", or a function given the docker command (with sudo -n
 * when needed) that writes the whole command line, for several docker commands in one SSH call.
 */
async function docker(ctx, args) {
  const key = serverKey(ctx);
  const mode = (await FilePilotAPI.getSetting('sudo')) || 'auto';
  const sudo = mode === 'always' || (mode === 'auto' && useSudo.get(key) === true);
  const line = (d) => (typeof args === 'function' ? args(d) : `${d} ${args}`);
  try {
    return await ctx.ssh(line(sudo ? 'sudo -n docker' : 'docker'));
  } catch (err) {
    const why = explain(err);
    if (mode === 'auto' && !sudo && why.kind === 'denied') {
      // Try once with sudo (no password): it may be allowed for docker.
      try {
        const out = await ctx.ssh(line('sudo -n docker'));
        useSudo.set(key, true);
        return out;
      } catch {
        useSudo.set(key, false);
      }
    }
    throw err;
  }
}

/** A command's output cut at markers: parts(out, 2) → [before the 1st, between, after the 2nd]. */
function parts(out, n) {
  const res = [];
  let rest = String(out || '');
  for (let i = 1; i <= n; i++) {
    const at = rest.indexOf(`__FP_${i}__`);
    if (at < 0) {
      res.push(rest);
      rest = '';
      continue;
    }
    res.push(rest.slice(0, at));
    // The marker's own line ends with echo's newline: not part of what follows.
    rest = rest.slice(at + `__FP_${i}__`.length).replace(/^\r?\n/, '');
  }
  res.push(rest);
  return res;
}

async function projects(ctx) {
  try {
    return toProjects(jsonValue(await docker(ctx, 'compose ls -a --format json')));
  } catch (err) {
    if (explain(err).kind === 'nocompose') return null;
    throw err;
  }
}

/** Between the containers and the Compose projects in one SSH call's output. */
const SPLIT = '__FILEPILOT_COMPOSE__';
const ABOUT = '__FILEPILOT_ABOUT__';

/** The server's Docker, its user and how long it is up: from one call's lines. */
function toAbout(text) {
  const a = { version: '', cpus: 0, mem: 0, os: '', compose: '', user: '', groups: [], uptime: 0 };
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line.startsWith('compose:')) a.compose = line.slice(8).trim().replace(/^v/, '').replace(/[+-].*$/, '');
    else if (line.startsWith('id:')) {
      const [, u, g] = line.split(':');
      a.user = (u || '').trim();
      a.groups = String(g || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    } else if (line.startsWith('up:')) a.uptime = Number(line.slice(3)) || 0;
    else if (line.includes('|')) {
      const [v, c, m, ...os] = line.split('|');
      a.version = v.trim();
      a.cpus = Number(c) || 0;
      a.mem = Number(m) || 0;
      a.os = os.join('|').trim();
    }
  }
  return a;
}

/** A server's containers and Compose projects, read a few seconds ago: clicks that change nothing ask no more. */
const kept = new Map();
const KEEP_MS = 4000;
const aboutKept = new Map();
const ABOUT_MS = 5 * 60 * 1000;
/** The overview's extras (CPU and memory, problems, what happened, disk), and the Images tab's. */
const extraKept = new Map();
const EXTRA_MS = 15000;
const storeKept = new Map();
/** Per server: the last readings of CPU, memory and disk, for the small lines (while FilePilot runs). */
const hist = new Map();
const HIST_N = 40;
function record(k, stats, df) {
  const h = hist.get(k) || { cpu: [], mem: [], disk: [], per: {} };
  const push = (a, x) => {
    a.push(x);
    if (a.length > HIST_N) a.shift();
  };
  const all = Object.entries(stats || {});
  push(h.cpu, all.reduce((a, [, x]) => a + x.cpu, 0));
  push(h.mem, all.reduce((a, [, x]) => a + x.mem, 0));
  if (df) push(h.disk, Object.values(df).reduce((a, d) => a + d.size, 0));
  for (const [n, x] of all) {
    const p = h.per[n] || (h.per[n] = { cpu: [], mem: [] });
    push(p.cpu, x.cpu);
    push(p.mem, x.mem);
  }
  hist.set(k, h);
  return h;
}
const forget = (ctx) => {
  const k = serverKey(ctx);
  kept.delete(k);
  extraKept.delete(k);
  storeKept.delete(k);
};

/** A server's state as the side panel and the tab show it: problem (why Docker can't be used) or the lists. */
async function snapshot(ctx, maxAge = KEEP_MS) {
  const k = serverKey(ctx);
  const have = kept.get(k);
  if (have && Date.now() - have.at < maxAge) return have.value;
  const a = aboutKept.get(k);
  const needAbout = !a || Date.now() - a.at > ABOUT_MS;
  let value;
  try {
    // One SSH call: the containers, then the Compose projects (none when Compose is not there), then (now and then) the server.
    const out = String(
      await docker(
        ctx,
        (d) =>
          `${d} ps -a --no-trunc --format '{{json .}}' && echo ${SPLIT} && { ${d} compose ls -a --format json 2>&1 || true; }` +
          (needAbout ? ` && echo ${ABOUT} && { ${d} info --format '{{.ServerVersion}}|{{.NCPU}}|{{.MemTotal}}|{{.OperatingSystem}}' 2>/dev/null; echo "compose:$(${d} compose version --short 2>/dev/null)"; echo "id:$(id -un):$(id -nG)"; echo "up:$(cut -d' ' -f1 /proc/uptime 2>/dev/null)"; true; }` : ''),
      ),
    );
    const at = out.indexOf(SPLIT);
    const ab = out.indexOf(ABOUT);
    const tail = at < 0 ? '' : out.slice(at + SPLIT.length, ab < 0 ? undefined : ab);
    const list = jsonLines(at < 0 ? out : out.slice(0, at)).map(toContainer);
    if (ab >= 0) aboutKept.set(k, { at: Date.now(), value: toAbout(out.slice(ab + ABOUT.length)) });
    const noCompose = explain(tail).kind === 'nocompose';
    value = { list, projects: noCompose ? null : /[[{]/.test(tail) ? toProjects(jsonValue(tail)) : [], problem: null };
  } catch (err) {
    value = { list: [], projects: null, problem: explain(err) };
  }
  value.about = (aboutKept.get(k) || {}).value || null;
  if (!value.problem) kept.set(k, { at: Date.now(), value });
  return value;
}

/** For the overview: CPU and memory, the containers that need a look (inspected), what happened, disk. */
async function extras(ctx, o) {
  const k = serverKey(ctx);
  const have = extraKept.get(k);
  if (have && Date.now() - have.at < EXTRA_MS) return have.value;
  const probs = o.list.filter((c) => problemOf(c)).slice(0, 8);
  const out = await docker(ctx, (d) =>
    [
      `${d} stats --no-stream --format '{{json .}}' 2>/dev/null`,
      'echo __FP_1__',
      ...(probs.length ? [`${d} inspect ${probs.map((c) => sh(c.name)).join(' ')} 2>/dev/null`] : []),
      'echo __FP_2__',
      ...probs.map((c) => `echo "@@${c.name}"; ${d} logs --tail 1 ${sh(c.name)} 2>&1 | tail -n 1 | cut -c1-300`),
      'echo __FP_3__',
      `${d} events --since 1h --until "$(date +%s)" ${EVENT_FILTER} --format '{{json .}}' 2>/dev/null | tail -n 400`,
      'echo __FP_4__',
      `${d} system df -v --format '{{json .}}' 2>/dev/null`,
      'true',
    ].join('; '),
  );
  const [st, insp, last, ev, df] = parts(out, 4);
  const inspected = {};
  for (const c of Array.isArray(jsonValue(insp)) ? jsonValue(insp) : []) inspected[String(c.Name || '').replace(/^\//, '')] = c;
  const lastLine = {};
  let who = null;
  for (const line of last.split(/\r?\n/)) {
    if (line.startsWith('@@')) who = line.slice(2);
    else if (who && line.trim()) lastLine[who] = line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s/, '');
  }
  const value = { at: Date.now(), stats: toStats(jsonLines(st)), inspected, lastLine, events: jsonLines(ev).map(describeEvent), df: dfOfVerbose(jsonValue(df) || {}) };
  extraKept.set(k, { at: Date.now(), value });
  record(k, value.stats, value.df);
  return value;
}

/** For the Images tab: images, volumes and their sizes, networks with their containers, the disk. */
async function storage(ctx) {
  const k = serverKey(ctx);
  const have = storeKept.get(k);
  if (have && Date.now() - have.at < EXTRA_MS) return have.value;
  const out = await docker(ctx, (d) => [`${d} system df -v --format '{{json .}}'`, 'echo __FP_1__', 'true', 'echo __FP_2__', `${d} network ls -q | xargs -r ${d} network inspect --format '{{json .}}' 2>/dev/null`, 'true'].join('; '));
  const [v, , nets] = parts(out, 2);
  const all = jsonValue(v) || {};
  const value = {
    images: (all.Images || []).map((m) => ({ repo: String(m.Repository || '<none>'), tag: String(m.Tag || '<none>'), id: String(m.ID || '').replace(/^sha256:/, ''), size: parseSize(m.Size), made: String(m.CreatedSince || ''), uses: Number(m.Containers) || 0 })),
    volumes: (all.Volumes || []).map((x) => ({ name: String(x.Name || ''), links: Number(x.Links) || 0, size: parseSize(x.Size), driver: String(x.Driver || 'local'), project: /com\.docker\.compose\.project=([^,]+)/.test(String(x.Labels || '')) ? RegExp.$1 : '' })),
    cache: (all.BuildCache || []).length,
    df: dfOfVerbose(all),
    networks: jsonLines(nets).map((n) => ({ name: String(n.Name || ''), driver: String(n.Driver || ''), scope: String(n.Scope || ''), id: String(n.Id || '').slice(0, 12), internal: !!n.Internal, subnet: ((n.IPAM && n.IPAM.Config) || []).map((c) => c.Subnet).filter(Boolean).join(', '), members: Object.values(n.Containers || {}).map((c) => ({ name: String(c.Name || ''), ip: String(c.IPv4Address || '').replace(/\/\d+$/, '') })) })),
  };
  storeKept.set(k, { at: Date.now(), value });
  return value;
}

// ── plugins/docker/src/kit.js ─────────────────────────────────────────────────

// Drawing pieces used everywhere: icons, dots, charts, cards for when Docker can't be used; production servers confirm changes.

/** A small line of the last readings, scaled from 0 (or the lowest below it) to the highest. */
function spark(values, { w = 120, h = 30, tone = 'info' } = {}) {
  const v = (values || []).filter((x) => Number.isFinite(x));
  if (v.length < 2) return `<svg class="dk-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline class="${tone} flat" points="0,${h - 2} ${w},${h - 2}"/></svg>`;
  const top = Math.max(...v);
  const low = Math.min(0, ...v);
  const range = top - low || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - low) / range) * (h - 5)).toFixed(1)}`).join(' ');
  return `<svg class="dk-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline class="${tone}" points="${pts}"/></svg>`;
}

/** Small drawings, as the mockups have them (stroke follows the text colour). */
const SVG = {
  whale:
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 13h18c0 4-3.5 7-8.5 7S2 17 2 13z"/><path d="M5 10h3v3H5zM8 10h3v3H8zM11 10h3v3h-3zM8 7h3v3H8zM11 7h3v3h-3zM11 4h3v3h-3z"/></svg>',
  layers: (s = 15) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true" style="color:var(--fp-info);flex:none"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/></svg>`,
  refresh: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  stop: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
  pause: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  play: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5v14l12-7z"/></svg>',
  shell: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m5 8 4 4-4 4M12 16h7"/></svg>',
  lines: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  down: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  right: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  warn: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="color:var(--fp-error)"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  disk: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
  clock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  folder: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  pull: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="color:var(--fp-muted)"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"/></svg>',
};

const toneDot = (tone) => `<span class="dk-dot ${esc(tone)}"></span>`;

/** "running for 6 minutes", "exited (0) 3 minutes ago", … from ps's Status. */
function stateWords(c) {
  const s = c.status;
  if (/^Up /i.test(s)) {
    const t = s
      .replace(/^Up /i, '')
      .replace(/\s*\((healthy|unhealthy|Paused|health: starting)\)/gi, '')
      .trim();
    return c.state === 'paused' ? `paused, up ${t}` : `running for ${t.replace(/^About an? /i, 'about a ')}`;
  }
  return s.charAt(0).toLowerCase() + s.slice(1);
}

// ── Production: changes are confirmed first ───────────────────────────────

const CHANGES = /^(start|stop|restart|pause|unpause|kill|remove|p-(up|update|restart|stop|down|pull)|svc-restart|prune|img-rm|vol-rm|net-rm|yaml-save|yaml-apply|run-go|settings-save|pull)\b/;

function guardProduction(html) {
  return html.replace(/<button data-action="([^"]+)"([^>]*)>([\s\S]*?)<\/button>/g, (whole, action, attrs, label) => {
    if (!CHANGES.test(action) || /\bdisabled\b/.test(attrs)) return whole;
    const said = 'This is a production server.';
    const m = attrs.match(/data-confirm="([^"]*)"/);
    if (m) return m[1].includes('production') ? whole : whole.replace(m[0], `data-confirm="${m[1]} ${said}"`);
    const what = label.replace(/<[^>]*>/g, '').trim() || action.split(':')[0];
    return `<button data-action="${action}"${attrs} data-confirm="${esc(`${what}: ${said} Go ahead?`)}" data-confirm-label="${esc(what)}">${label}</button>`;
  });
}

// ── When Docker can't be used ─────────────────────────────────────────────

const ICONS = {
  download: 'M12 3v12m0 0-4-4m4 4 4-4M5 21h14',
  lock: 'M12 15v2m-6 4h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2zm10-10V7a4 4 0 0 0-8 0v4',
  power: 'M18.4 6.6a9 9 0 1 1-12.8 0M12 2v10',
  lines: 'M4 7h16M4 12h16M4 17h10',
  plus: 'M12 5v14M5 12h14',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
};

function stateCard({ tone, path, title, text, cmd, main, second }) {
  return `<section class="dk-state"><div class="ic ${tone}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg></div>
    <b>${esc(title)}</b><span>${esc(text)}</span>${cmd ? `<code>${esc(cmd)}</code>` : ''}
    <div class="dk-acts">${main || ''}${second || ''}</div></section>`;
}

/** What is wrong, in words, and the one thing that fixes it. */
function problemCard(problem, server, user) {
  const again = btn('refresh', 'Read again');
  if (problem.kind === 'missing')
    return stateCard({ tone: 'info', path: ICONS.download, title: 'Docker is not installed here', text: `${server} has no docker command (or it is not on the PATH of your SSH user). Install it, then read again.`, cmd: 'curl -fsSL https://get.docker.com | sudo sh', main: btn('term:install', 'Install in the terminal', 'class="primary"'), second: again });
  if (problem.kind === 'denied')
    return stateCard({ tone: 'warn', path: ICONS.lock, title: 'Your user may not use Docker', text: `Docker refused ${user || 'your user'}. Add it to the docker group (then sign in again), or let FilePilot use sudo for docker: Plugins → Containers for Docker → Settings.`, cmd: `sudo usermod -aG docker ${user || '$USER'}`, main: btn('term:group', 'Run it in the terminal', 'class="primary"'), second: again });
  if (problem.kind === 'stopped') return stateCard({ tone: 'bad', path: ICONS.power, title: 'Docker is not running', text: 'It is installed, but its service is stopped: no container can start until it runs.', cmd: 'sudo systemctl start docker', main: btn('term:start', 'Start it in the terminal', 'class="primary"'), second: again });
  if (problem.kind === 'sudo') return stateCard({ tone: 'warn', path: ICONS.lock, title: 'sudo asks for a password', text: 'FilePilot can use sudo for docker only when it needs no password. Add your user to the docker group instead, or allow docker in sudoers without a password.', cmd: `sudo usermod -aG docker ${user || '$USER'}`, main: btn('term:group', 'Run it in the terminal', 'class="primary"'), second: again });
  return stateCard({ tone: 'bad', path: ICONS.alert, title: 'Docker could not be read', text: problem.text, cmd: '', main: again, second: '' });
}

const noSsh = () =>
  stateCard({ tone: 'off', path: ICONS.lines, title: 'This connection has no SSH', text: 'Docker is reached over SSH. Open the server with an SFTP connection to see its containers.', cmd: '', main: '', second: '' });

const noContainers = (where) =>
  stateCard({ tone: 'ok', path: ICONS.plus, title: 'No containers yet', text: 'Docker runs here, with nothing in it. Run one from an image, or start a Compose project from its folder.', cmd: '', main: btn(where === 'side' ? 'go:run' : 'tool:run', 'Run a container', 'class="primary"'), second: '' });

// ── plugins/docker/src/run.js ─────────────────────────────────────────────────

// Run a container: the form, and the docker run command it makes.

const RESTARTS = [
  ['no', 'No'],
  ['on-failure', 'When it fails'],
  ['unless-stopped', 'Unless I stop it'],
  ['always', 'Always'],
];

/**
 * Run a container: the form as `docker run` arguments, the environment for an
 * --env-file (so passwords are not on the command line), and the command as shown.
 */
function runSpec(f) {
  const image = String(f.image || '').trim();
  if (!/^[a-z0-9][\w./:@-]*$/i.test(image)) throw new Error('Write an image, e.g. postgres:17 or ghcr.io/owner/app:1.2');
  const args = ['-d'];
  const shown = ['docker run -d'];
  const name = String(f.name || '').trim();
  if (name) {
    checkName(name);
    args.push(`--name ${sh(name)}`);
    shown.push(`--name ${sh(name)}`);
  }
  for (const p of f.ports || []) {
    const host = String(p.host || '').trim();
    const cont = String(p.cont || '').trim();
    if (!host && !cont) continue;
    if (!/^\d{1,5}$/.test(host) || Number(host) < 1 || Number(host) > 65535) throw new Error(`“${host}” is not a port of the server (1 to 65535)`);
    if (!/^\d{1,5}(\/(tcp|udp))?$/.test(cont) || Number(cont.split('/')[0]) < 1 || Number(cont.split('/')[0]) > 65535) throw new Error(`“${cont}” is not a port in the container (e.g. 80 or 53/udp)`);
    const v = `-p ${p.ip === '0.0.0.0' ? '' : '127.0.0.1:'}${host}:${cont}`;
    args.push(v);
    shown.push(v);
  }
  const env = [];
  for (const e of f.env || []) {
    const k = String(e.k || '').trim();
    const v = String(e.v ?? '');
    if (!k && !v) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(k)) throw new Error(`“${k}” is not a name for an environment value`);
    if (/[\r\n]/.test(v)) throw new Error(`The value of ${k} has a line break: Docker takes one line`);
    env.push(`${k}=${v}`);
    shown.push(`-e ${sh(`${k}=${SECRET.test(k) && v ? '••••••' : v}`)}`);
  }
  for (const d of f.dirs || []) {
    const src = String(d.src || '').trim();
    const dst = String(d.dst || '').trim();
    if (!src && !dst) continue;
    if (d.kind === 'bind') {
      if (!src.startsWith('/') || /[:\r\n]/.test(src)) throw new Error(`“${src}” is not a full path of a folder on the server`);
    } else checkName(src, 'volume');
    if (!dst.startsWith('/') || /[:\r\n]/.test(dst)) throw new Error(`“${dst}” is not a full path in the container`);
    const v = `-v ${sh(`${src}:${dst}${d.ro ? ':ro' : ''}`)}`;
    args.push(v);
    shown.push(v);
  }
  const restart = RESTARTS.some(([v]) => v === f.restart) ? f.restart : 'no';
  if (restart !== 'no') {
    args.push(`--restart ${restart}`);
    shown.push(`--restart ${restart}`);
  }
  const network = String(f.network || '').trim();
  if (network) {
    checkName(network, 'network');
    args.push(`--network ${sh(network)}`);
    shown.push(`--network ${sh(network)}`);
  }
  args.push(sh(image));
  shown.push(sh(image));
  // The command's words, each quoted: it runs in the container (for && or a pipe there, write sh -c "…").
  const words = shellWords(String(f.command || '').replace(/[\r\n]+/g, ' '));
  if (words.length) {
    const command = words.map(sh).join(' ');
    args.push(command);
    shown.push(command);
  }
  return { image, args: args.join(' '), env: env.length ? env.join('\n') + '\n' : '', preview: shown.join(' \\\n  ') };
}

// ── Run a container ───────────────────────────────────────────────────────

const freshRun = () => ({ image: '', name: '', ports: [{ host: '', cont: '', ip: '127.0.0.1' }], env: [{ k: '', v: '' }], dirs: [{ kind: 'volume', src: '', dst: '', ro: false }], restart: 'unless-stopped', network: '', command: '', envPath: null, have: {} });

/** The form's inputs into ws.run. */
function readRun(f, v) {
  if (typeof v.image === 'string') f.image = v.image.trim();
  if (typeof v.cname === 'string') f.name = v.cname.trim();
  f.ports = f.ports.map((p, k) => ({ host: String(v[`ph${k}`] ?? p.host), cont: String(v[`pc${k}`] ?? p.cont), ip: String(v[`pi${k}`] ?? p.ip) }));
  f.env = f.env.map((e, k) => ({ k: String(v[`ek${k}`] ?? e.k), v: String(v[`ev${k}`] ?? e.v) }));
  f.dirs = f.dirs.map((d, k) => ({ kind: String(v[`dk${k}`] ?? d.kind), src: String(v[`ds${k}`] ?? d.src), dst: String(v[`dd${k}`] ?? d.dst), ro: typeof v[`dr${k}`] === 'boolean' ? v[`dr${k}`] : d.ro }));
  if (typeof v.restart === 'string') f.restart = v.restart;
  if (typeof v.network === 'string') f.network = v.network;
  if (typeof v.command === 'string') f.command = v.command;
  if (typeof v.envPath === 'string') f.envPath = v.envPath;
}

async function drawRun(ctx, ws, o) {
  void o;
  const f = ws.run || (ws.run = freshRun());
  const s = await storage(ctx).catch(() => null);
  // Is the image here already? Asked once per image written.
  let have = '';
  if (f.image && /^[a-z0-9][\w./:@-]*$/i.test(f.image)) {
    if (!(f.image in f.have)) f.have[f.image] = await docker(ctx, `image inspect --format '{{.Id}}' ${sh(f.image)} 2>/dev/null || true`).then((x) => /sha256:|^[0-9a-f]{12}/.test(String(x).trim())).catch(() => false);
    have = f.have[f.image] ? 'Here already.' : 'Not here yet: it is pulled first.';
  }
  let preview = '';
  let bad = '';
  try {
    preview = runSpec(f).preview;
  } catch (err) {
    bad = err.message;
  }
  const port = (p, k) => `<div class="dk-line"><input class="w90" name="ph${k}" value="${esc(p.host)}" placeholder="8080" aria-label="Port on the server" inputmode="numeric"><span>on the server, to</span><input class="w90" name="pc${k}" value="${esc(p.cont)}" placeholder="80" aria-label="Port in the container"><span>in the container</span><select name="pi${k}" aria-label="Who may reach it"><option value="127.0.0.1" ${p.ip !== '0.0.0.0' ? 'selected' : ''}>Only this server (127.0.0.1)</option><option value="0.0.0.0" ${p.ip === '0.0.0.0' ? 'selected' : ''}>Everyone who reaches the server</option></select>${btn(`run-rm:ports:${k}`, '×', 'class="dk-sq" aria-label="Remove this port"')}</div>`;
  const env = (e, k) => `<div class="dk-line"><input class="w220 dk-mono" name="ek${k}" value="${esc(e.k)}" placeholder="NAME" aria-label="Name"><input class="grow" name="ev${k}" value="${esc(e.v)}" ${SECRET.test(e.k) ? 'type="password"' : ''} placeholder="value" aria-label="Value">${btn(`run-rm:env:${k}`, '×', 'class="dk-sq" aria-label="Remove this value"')}</div>`;
  const vols = s ? s.volumes.map((v) => v.name).filter((n) => n.length < 40) : [];
  const dir = (d, k) => `<div class="dk-line"><select name="dk${k}" aria-label="Kind"><option value="volume" ${d.kind !== 'bind' ? 'selected' : ''}>Volume</option><option value="bind" ${d.kind === 'bind' ? 'selected' : ''}>Server folder</option></select><input class="grow ${d.kind === 'bind' ? 'dk-mono' : ''}" name="ds${k}" value="${esc(d.src)}" placeholder="${d.kind === 'bind' ? '/srv/app/data' : vols[0] || 'app-data'}" aria-label="Volume or server folder" list="dk-vols"><span>at</span><input class="grow dk-mono" name="dd${k}" value="${esc(d.dst)}" placeholder="/var/lib/data" aria-label="Path in the container"><label class="fp-check"><input type="checkbox" name="dr${k}" ${d.ro ? 'checked' : ''}> Read only</label>${btn(`run-rm:dirs:${k}`, '×', 'class="dk-sq" aria-label="Remove this folder"')}</div>`;
  const nets = s ? s.networks.map((n) => n.name).filter((n) => !['host', 'none'].includes(n)) : ['bridge'];
  const envFile =
    f.envPath !== null
      ? `<div class="dk-line"><input class="grow dk-mono" name="envPath" value="${esc(f.envPath)}" placeholder="/srv/app/.env" aria-label="Path of the .env file on the server" data-submit="run-envfile" data-autofocus>${btn('run-envfile', 'Read it')}${btn('run-envfile-x', '×', 'class="dk-sq" aria-label="Cancel"')}</div>`
      : '';
  return `<div class="dk-run"><div class="dk-runmain">
    <div><h1>Run a container</h1><span style="color:var(--fp-muted);font-size:12.5px">On ${esc(ctx.connection.name)}. For several containers that work together, a Compose project is easier to keep.</span></div>
    <div class="dk-grid2"><label class="dk-field">Image<input name="image" value="${esc(f.image)}" placeholder="postgres:17" class="dk-mono" data-submit="run-check" list="dk-imgs">${have ? `<small>${esc(have)}</small>` : '<small>From Docker Hub or another registry (press Enter to check).</small>'}</label><label class="dk-field">Name<input name="cname" value="${esc(f.name)}" placeholder="Docker picks one"></label></div>
    <datalist id="dk-imgs">${s ? s.images.filter((m) => m.repo !== '<none>').map((m) => `<option value="${esc(`${m.repo}:${m.tag}`)}">`).join('') : ''}</datalist><datalist id="dk-vols">${vols.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
    <section class="dk-sec"><div class="dk-sh">Ports <small>· what the server answers on, sent into the container</small></div><div class="dk-pad">${f.ports.map(port).join('')}${btn('run-add:ports', '+ Add a port', 'class="dk-add"')}</div></section>
    <section class="dk-sec"><div class="dk-sh"><span class="grow">Environment</span>${btn('run-envpath', 'Read a .env file on the server…', 'style="height:26px"')}</div><div class="dk-pad">${envFile}${f.env.map(env).join('')}${btn('run-add:env', '+ Add a value', 'class="dk-add"')}</div></section>
    <section class="dk-sec"><div class="dk-sh">Folders <small>· kept when the container is made again</small></div><div class="dk-pad">${f.dirs.map(dir).join('')}${btn('run-add:dirs', '+ Add a folder', 'class="dk-add"')}</div></section>
    <div class="dk-grid3"><label class="dk-field">Start again by itself<select name="restart">${RESTARTS.map(([v, l]) => `<option value="${v}" ${v === f.restart ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="dk-field">Network<select name="network"><option value="" ${!f.network ? 'selected' : ''}>bridge (default)</option>${nets.filter((n) => n !== 'bridge').map((n) => `<option value="${esc(n)}" ${n === f.network ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label><label class="dk-field">Command<input name="command" value="${esc(f.command)}" placeholder="The image’s own" class="dk-mono" title="Runs in the container. For &amp;&amp; or a pipe there: sh -c &quot;…&quot;"></label></div>
  </div><aside class="dk-runside">
    <section class="dk-sec"><div class="dk-sh"><span class="grow">What FilePilot runs</span>${btn('run-check', SVG.refresh, 'class="dk-ib" style="width:26px;height:26px" title="Show it with what you typed" aria-label="Show it again"')}</div>${bad ? `<div class="dk-pad"><span class="bad">${esc(bad)}</span></div>` : `<pre class="dk-cmd">${esc(preview)}</pre>`}</section>
    ${btn('run-go', f.image && !f.have[f.image] ? 'Pull and run it' : 'Run it', 'class="primary dk-big"')}
    <span style="font-size:12px;color:var(--fp-muted);line-height:1.5">Then its tab opens on its log. Environment values go to Docker in a file only your user can read, removed right after: never on the command line, never kept by FilePilot.</span>
    ${btn('run-reset', 'Start over', 'class="dk-link" style="align-self:flex-start;color:var(--fp-muted);font-weight:500"')}
  </aside></div>`;
}

// ── plugins/docker/src/style.js ───────────────────────────────────────────────

// The look of the tab and the side panel.

const STYLE = `<style>
.dk { flex: 1; min-height: 0; min-width: 0; display: flex; background: var(--fp-bg); position: relative; }
.dk-whale { width: 34px; height: 34px; flex: none; border-radius: 9px; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--fp-info) 15%, transparent); color: var(--fp-info); }
.dk-ht { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dk-ht b { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-ht span { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.dk-ib { width: 30px; height: 30px; padding: 0; justify-content: center; flex: none; }
small.bad, span.bad { color: var(--fp-error) !important; } small.warn, span.warn { color: var(--fp-warn) !important; } small.ok, span.ok { color: var(--fp-ok) !important; }
.dk-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; background: var(--fp-border-2); }
.dk-dot.ok { background: var(--fp-ok); } .dk-dot.warn { background: var(--fp-warn); } .dk-dot.bad { background: var(--fp-error); } .dk-dot.info { background: var(--fp-info); } .dk-dot.off { background: var(--fp-muted); }
.dk-main { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; container-name: dkmain; }
.dk-tabs { position: relative; display: flex; align-items: flex-end; gap: 2px; height: 42px; padding: 0 10px; background: var(--fp-tabbar); flex: none; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.dk-tabs::-webkit-scrollbar { display: none; }
.dk-tabs::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--fp-border); min-width: 100%; }
.dk-tab { position: relative; z-index: 1; display: flex; align-items: center; gap: 2px; height: 33px; padding: 0 4px 0 10px; border: 1px solid transparent; border-bottom: 0; border-radius: 10px 10px 0 0; color: var(--fp-text-2); flex: none; max-width: 240px; }
.dk-tab:hover:not(.on) { background: color-mix(in srgb, var(--fp-hover) 70%, transparent); }
.dk-tab.on { background: var(--fp-bg); border-color: var(--fp-border); color: var(--fp-text); height: 34px; box-shadow: 0 1px 0 var(--fp-bg); }
.dk-tab.on::before { content: ''; position: absolute; left: 0; right: 0; top: -1px; height: 2px; border-radius: 10px 10px 0 0; background: var(--fp-brand); }
.dk-tab button { border: 0; background: transparent; height: 26px; padding: 0 4px; color: inherit; font-weight: 500; min-width: 0; gap: 7px; }
.dk-tab.on button { font-weight: 600; }
.dk-tab button:first-child span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-tab .dk-x { width: 20px; padding: 0; color: var(--fp-muted); }
.dk-tab.solo { padding-right: 10px; }
.dk-body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.dk-note { margin: 10px 20px 0; }
.dk-mono, .dk-body code, .dk-side code { font-family: 'Fira Code', ui-monospace, monospace; font-size: 11.5px; }
.dk-body code, .dk-side code, .dks code { background: none; border: 0; padding: 0; border-radius: 0; color: inherit; }
.dk-line input.w90 { width: 90px !important; flex: none; } .dk-line input.w220 { width: 220px !important; flex: none; }
.dk-line input.grow { flex: 1; width: auto !important; min-width: 120px; }
.dk-storebar input { width: 320px !important; max-width: 100%; flex: none; }
table.dk-t td.nw, table.dk-t td .two, table.dk-t.nwall td { white-space: nowrap; }
.dk-scroll { flex: 1; min-height: 0; overflow: auto; padding: 24px 28px; display: flex; flex-direction: column; gap: 20px; }
.dk-scroll > * { flex-shrink: 0; }
.dk-hero { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.dk-hero > div { flex: 1; min-width: 260px; }
.dk-eyebrow { font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-muted); }
.dk-hero h1 { margin: 2px 0; font-size: 22px; }
.dk-hero > div > span { color: var(--fp-muted); font-size: 12.5px; }
@container dkmain (max-width: 760px) { .dk-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.dk-sec { border: 1px solid var(--fp-border); border-radius: 12px; overflow: hidden; background: var(--fp-card); min-width: 0; }
.dk-sh { display: flex; align-items: center; gap: 8px; min-height: 42px; box-sizing: border-box; padding: 6px 10px 6px 14px; border-bottom: 1px solid var(--fp-border); background: var(--fp-sunken); font-weight: 600; }
.dk-sh .grow { flex: 1; min-width: 0; }
.dk-sh small { font-weight: 400; font-size: 11.5px; color: var(--fp-muted); }
.dk-sec.bad { border-color: color-mix(in srgb, var(--fp-error) 45%, var(--fp-border)); background: color-mix(in srgb, var(--fp-error) 3%, var(--fp-card)); }
.dk-sec.bad > .dk-sh { background: color-mix(in srgb, var(--fp-error) 9%, var(--fp-card)); border-color: color-mix(in srgb, var(--fp-error) 25%, var(--fp-border)); }
.dk-sec.bad > .dk-sh.red { color: var(--fp-error); }
.dk-li { display: flex; align-items: center; gap: 12px; padding: 11px 14px; min-width: 0; }
.dk-li + .dk-li { border-top: 1px solid var(--fp-border); }
.dk-li > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dk-li .why { font-size: 12px; color: var(--fp-text-2); }
.dk-li code { color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-li > .dk-dot { width: 10px; height: 10px; }
.dk-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
@container dkmain (max-width: 900px) { .dk-two { grid-template-columns: minmax(0, 1fr); } }
.dk-track { height: 8px; border-radius: 4px; background: var(--fp-sunken); overflow: hidden; display: block; min-width: 30px; }
.dk-track i { display: block; height: 100%; border-radius: 4px; background: var(--fp-info); }
.dk-track.thin { height: 6px; }
.dk-ev { display: flex; gap: 12px; padding: 9px 14px; font-size: 12.5px; }
.dk-ev + .dk-ev { border-top: 1px solid var(--fp-border); }
.dk-ev time { width: 44px; flex: none; color: var(--fp-muted); font: 11.5px 'Fira Code', ui-monospace, monospace; }
.dk-ev time.long { width: 96px; }
.dk-ev .dk-dot { margin-top: 5px; }
.dk-ev > span:last-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dk-ev small { color: var(--fp-muted); }
.dk-empty { padding: 14px; color: var(--fp-muted); font-size: 12.5px; }
.dk-chead { flex: none; padding: 16px 20px 12px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; border-bottom: 1px solid var(--fp-border); }
.dk-ring { width: 12px; height: 12px; border-radius: 50%; flex: none; background: currentColor; box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 20%, transparent); color: var(--fp-muted); }
.dk-ring.ok { color: var(--fp-ok); } .dk-ring.warn { color: var(--fp-warn); } .dk-ring.bad { color: var(--fp-error); }
.dk-badge { width: 36px; height: 36px; border-radius: 9px; flex: none; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--fp-info) 15%, transparent); color: var(--fp-info); }
.dk-ttl { flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 1px; }
.dk-ttl h1 { margin: 0; font-size: 19px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dk-ttl > span { font-size: 12px; color: var(--fp-muted); }
.dk-tag { font-size: 11.5px; font-weight: 600; border-radius: 10px; padding: 2px 8px; }
.dk-tag.bad { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 14%, transparent); }
.dk-tag.warn { color: var(--fp-warn); background: color-mix(in srgb, var(--fp-warn) 16%, transparent); }
.dk-tag.ok { color: var(--fp-ok); background: color-mix(in srgb, var(--fp-ok) 14%, transparent); }
button.dk-link { height: auto; min-height: 0; padding: 0; border: 0; background: transparent; color: var(--fp-info); font-weight: 600; font-size: inherit; }
button.dk-link:hover { text-decoration: underline; background: transparent; }
.dk-acts { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
details.dk-menu { position: relative; }
details.dk-menu > summary { list-style: none; height: 30px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--fp-border); background: var(--fp-card); font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 6px; cursor: pointer; }
details.dk-menu > summary::-webkit-details-marker { display: none; }
details.dk-menu > summary::before { display: none; }
details.dk-menu > div { position: absolute; right: 0; top: 34px; z-index: 20; min-width: 210px; padding: 5px; border-radius: 10px; border: 1px solid var(--fp-border); background: var(--fp-card); box-shadow: 0 12px 32px rgba(0,0,0,.3); display: flex; flex-direction: column; }
details.dk-menu > div button { justify-content: flex-start; border: 0; background: transparent; font-weight: 400; height: 30px; }
details.dk-menu > div button:hover { background: var(--fp-hover); }
.dk-segbar { flex: none; display: flex; align-items: center; gap: 10px; padding: 10px 20px; flex-wrap: wrap; }
.dk-seg { display: inline-flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); flex-wrap: wrap; }
.dk-seg button { height: 28px; padding: 0 13px; border: 0; border-radius: 6px; background: transparent; color: var(--fp-text-2); font-weight: 400; }
.dk-seg button[aria-selected="true"] { background: var(--fp-card); color: var(--fp-text); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.18); }
.dk-cbody { flex: 1; min-height: 0; display: flex; gap: 16px; padding: 0 20px 20px; }
.dk-cbody.scroll { overflow: auto; align-items: flex-start; }
.dk-cbody.scroll > * { flex-shrink: 0; }
@container dkmain (max-width: 900px) { .dk-cbody { flex-direction: column; overflow: auto; } .dk-cbody > .dk-aside { width: auto !important; } .dk-cbody > .dk-logcol { min-height: 420px; } }
.dk-logcol { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.dk-cbody.scroll > .dk-logcol { flex-shrink: 1; }
.dk-logbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dk-logbar input[type=search] { flex: 1; min-width: 170px; }
.dk-logbar select { width: auto; }
button.dk-follow.on { border-color: color-mix(in srgb, var(--fp-ok) 60%, transparent); background: color-mix(in srgb, var(--fp-ok) 12%, transparent); color: var(--fp-text); }
button.dk-pill { height: 26px; padding: 0 10px; border-radius: 13px; font-weight: 400; font-size: 12px; }
button.dk-pill[aria-pressed="true"] { background: var(--fp-text); color: var(--fp-bg); border-color: var(--fp-text); }
.dk-log { flex: 1; min-height: 160px; overflow: auto; display: flex; flex-direction: column-reverse; border: 1px solid var(--fp-border); border-radius: 10px; background: var(--fp-sunken); }
.dk-log > div { padding: 8px 0; font: 12px/1.65 'Fira Code', ui-monospace, monospace; }
.dk-ln { display: flex; gap: 12px; padding: 0 12px; }
.dk-ln time { color: var(--fp-muted); flex: none; }
.dk-ln span { white-space: pre-wrap; word-break: break-word; min-width: 0; }
.dk-ln .svc { flex: none; width: 70px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.dk-ln.warn { background: color-mix(in srgb, var(--fp-warn) 12%, transparent); }
.dk-ln.error { background: color-mix(in srgb, var(--fp-error) 12%, transparent); }
.dk-wait { padding: 6px 12px; color: var(--fp-muted); }
.dk-aside { width: 300px; flex: none; display: flex; flex-direction: column; gap: 12px; min-height: 0; overflow: auto; }
.dk-aside > * { flex-shrink: 0; }
.dk-aside.wide { width: 340px; }
.dk-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; padding: 12px 14px; }
.dk-facts > div { display: flex; flex-direction: column; min-width: 0; }
.dk-facts span { color: var(--fp-muted); font-size: 11.5px; }
.dk-facts b { font-weight: 600; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-pad { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; font-size: 12px; }
.dk-pad .dk-hint { color: var(--fp-muted); line-height: 1.45; }
.dk-meter .dk-track { margin-top: 4px; }
.dk-kv { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 8px 14px; padding: 12px 14px; font-size: 12.5px; }
.dk-kv > span:nth-child(odd) { color: var(--fp-muted); }
.dk-kv code { overflow-wrap: anywhere; }
.dk-env { display: flex; align-items: center; gap: 12px; padding: 7px 14px; border-top: 1px solid var(--fp-border); min-width: 0; }
.dk-env code:first-child { width: 230px; flex: none; color: var(--fp-text-2); overflow: hidden; text-overflow: ellipsis; }
.dk-env code:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-env button { height: 24px; font-size: 11.5px; padding: 0 8px; }
.dk-mounts { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; font-size: 12px; }
.dk-mounts > div { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dk-mounts > div > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dk-mounts small { color: var(--fp-muted); }
.dk-mounts button { height: 26px; }
.dk-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--fp-text-2); font-weight: 500; min-width: 0; }
.dk-field small { font-weight: 400; color: var(--fp-muted); }
.dk-field input, .dk-field select { width: 100%; box-sizing: border-box; }
.dk-row2 { display: flex; gap: 8px; } .dk-row2 > * { flex: 1; }
table.dk-t { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.dk-t th { text-align: left; padding: 7px 10px; font-size: 10.5px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); background: var(--fp-sunken); border-bottom: 1px solid var(--fp-border); white-space: nowrap; }
table.dk-t td { padding: 8px 10px; border-bottom: 1px solid var(--fp-border); vertical-align: middle; }
table.dk-t tbody tr:last-child td { border-bottom: 0; }
table.dk-t tbody tr:hover td { background: var(--fp-hover); }
table.dk-t td.r, table.dk-t th.r { text-align: right; }
table.dk-t td.acts { white-space: nowrap; text-align: right; width: 1%; }
table.dk-t td.acts button + button { margin-left: 4px; }
table.dk-t td.acts button { height: 26px; }
table.dk-t .two { display: flex; flex-direction: column; }
table.dk-t .two small { color: var(--fp-muted); font-size: 11px; }
.dk-tw { overflow-x: auto; }
.dk-foot { padding: 10px 14px; border-top: 1px solid var(--fp-border); font-size: 12px; color: var(--fp-muted); }
.dk-danger { border: 1px solid color-mix(in srgb, var(--fp-error) 50%, transparent); border-radius: 12px; overflow: hidden; background: color-mix(in srgb, var(--fp-error) 4%, var(--fp-card)); }
.dk-danger > .dk-sh { color: var(--fp-error); background: color-mix(in srgb, var(--fp-error) 9%, var(--fp-card)); border-color: color-mix(in srgb, var(--fp-error) 25%, transparent); }
.dk-danger .dk-li span { color: var(--fp-muted); font-size: 12px; }
.dk-big { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.dk-proj { flex: 1; min-height: 0; display: flex; gap: 16px; padding: 16px 20px 20px; }
.dk-pcol { flex: 1.25 1 0; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.dk-pcol > .dk-sec.grow { flex: 1; min-height: 200px; display: flex; flex-direction: column; }
.dk-pcol > .dk-sec.grow > .dk-log { border: 0; border-radius: 0; }
.dk-yaml { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
.dk-yaml fp-code { flex: 1; min-height: 260px; display: block; }
.dk-yfoot { padding: 10px 14px; border-top: 1px solid var(--fp-border); background: var(--fp-sunken); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dk-yfoot > span { flex: 1; min-width: 200px; font-size: 12px; }
@container dkmain (max-width: 1000px) { .dk-proj { flex-direction: column; overflow: auto; } .dk-proj > * { flex: none !important; } .dk-pcol > .dk-sec.grow { height: 320px; } .dk-yaml fp-code { height: 360px; flex: none; } }
.dk-storebar { flex: none; padding: 14px 20px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dk-store { flex: 1; min-height: 0; overflow: auto; padding: 0 20px 20px; display: flex; gap: 16px; align-items: flex-start; }
.dk-store > .dk-sec { flex: 1; min-width: 0; }
@container dkmain (max-width: 900px) { .dk-store { flex-direction: column; align-items: stretch; } .dk-store > .dk-aside { width: auto; } }
.dk-uses { display: flex; gap: 4px; flex-wrap: wrap; }
.dk-uses span { font-size: 11.5px; padding: 1px 7px; border-radius: 10px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dk-sizebar { display: flex; align-items: center; gap: 8px; min-width: 150px; }
.dk-sizebar .dk-track { flex: 1; height: 7px; }
.dk-sizebar code { width: 64px; text-align: right; }
.dk-run { flex: 1; min-height: 0; overflow: auto; padding: 20px 24px; display: flex; gap: 20px; align-items: flex-start; }
.dk-runmain { flex: 1; min-width: 0; max-width: 780px; display: flex; flex-direction: column; gap: 16px; }
.dk-runmain h1 { margin: 0 0 2px; font-size: 20px; }
.dk-runside { width: 370px; flex: none; position: sticky; top: 0; display: flex; flex-direction: column; gap: 12px; }
@container dkmain (max-width: 1000px) { .dk-run { flex-direction: column; align-items: stretch; } .dk-runside { width: auto; position: static; } }
.dk-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.dk-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.dk-line { display: flex; align-items: center; gap: 8px; font-size: 12px; flex-wrap: wrap; }
.dk-line > span { color: var(--fp-muted); }
.dk-line .w90 { width: 90px; } .dk-line .w220 { width: 220px; } .dk-line .grow { flex: 1; min-width: 120px; }
.dk-line select { width: auto; }
button.dk-sq { width: 30px; padding: 0; justify-content: center; flex: none; }
button.dk-add { height: 28px; padding: 0 10px; border: 1px dashed var(--fp-border-2); background: transparent; font-weight: 400; font-size: 12px; color: var(--fp-text-2); align-self: flex-start; }
pre.dk-cmd { margin: 0; padding: 12px 14px; font: 11.5px/1.7 'Fira Code', ui-monospace, monospace; white-space: pre-wrap; word-break: break-all; background: var(--fp-sunken); }
button.dk-big { height: 38px; justify-content: center; font-size: 13.5px; }
.dk-states { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
.dk-state { background: var(--fp-card); border: 1px solid var(--fp-border); border-radius: 14px; padding: 20px; display: flex; flex-direction: column; gap: 10px; max-width: 560px; }
.dk-state .ic { width: 40px; height: 40px; border-radius: 10px; display: flex; align-items: center; justify-content: center; }
.dk-state .ic.info { background: color-mix(in srgb, var(--fp-info) 15%, transparent); color: var(--fp-info); }
.dk-state .ic.warn { background: color-mix(in srgb, var(--fp-warn) 16%, transparent); color: var(--fp-warn); }
.dk-state .ic.bad { background: color-mix(in srgb, var(--fp-error) 14%, transparent); color: var(--fp-error); }
.dk-state .ic.ok { background: color-mix(in srgb, var(--fp-ok) 14%, transparent); color: var(--fp-ok); }
.dk-state .ic.off { background: var(--fp-sunken); color: var(--fp-text-2); }
.dk-state b { font-size: 14.5px; }
.dk-state > span { color: var(--fp-text-2); line-height: 1.5; }
.dk-state code { display: block; padding: 8px 10px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); overflow-wrap: anywhere; }
.dk-state .dk-acts { margin-top: auto; padding-top: 6px; }
.dks { display: flex; flex-direction: column; gap: 12px; }
.dks-head { display: flex; align-items: center; gap: 9px; }
.dks-box { border: 1px solid var(--fp-border); border-radius: 10px; overflow: hidden; background: var(--fp-card); }
.dks-box.bad { border-color: color-mix(in srgb, var(--fp-error) 40%, var(--fp-border)); background: color-mix(in srgb, var(--fp-error) 4%, var(--fp-card)); }
.dks-title { padding: 8px 10px; font-weight: 600; color: var(--fp-error); }
.dks-r { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 6px 4px 10px; border-top: 1px solid var(--fp-border); }
.dks-box > .dks-r:first-child { border-top: 0; }
.dks-r > .t { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
.dks-r > .t > span:first-child { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-r > .t small { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button.dks-ib { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; justify-content: center; color: var(--fp-text-2); flex: none; }
button.dks-ib:hover { background: var(--fp-hover); color: var(--fp-text); }
.dks-cap { font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fp-muted); padding: 0 2px; margin-bottom: -6px; }
.dks-cap small { font-weight: 500; letter-spacing: 0; text-transform: none; }
.dks .dk-state { padding: 14px; }
/* v2: the tab's own tools, overview figures, cards, timeline */
.dk-tabtools { margin-left: auto; display: flex; align-items: center; gap: 2px; padding-left: 12px; align-self: center; position: relative; z-index: 1; flex: none; }
button.dk-tt { height: 28px; padding: 0 9px; border: 0; background: transparent; font-weight: 500; font-size: 12px; color: var(--fp-text-2); gap: 6px; }
button.dk-tt:hover { background: var(--fp-hover); color: var(--fp-text); }
@container dkmain (max-width: 820px) { button.dk-tt span { display: none; } }
.dk-facts1 { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.dk-facts1 span { font-size: 11.5px; color: var(--fp-text-2); padding: 2px 9px; border-radius: 10px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dk-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
@container dkmain (max-width: 900px) { .dk-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.dk-kpi { padding: 14px 16px 12px; border: 1px solid var(--fp-border); border-radius: 12px; background: var(--fp-card); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dk-kpi .lbl { font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--fp-muted); }
.dk-kpi .val { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.dk-kpi .val b { font-size: 22px; white-space: nowrap; }
.dk-kpi .val small { color: var(--fp-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dk-kpi .sub { font-size: 11.5px; color: var(--fp-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-kpi .dk-spark { height: 30px; }
.dk-stack { display: flex; height: 10px; border-radius: 5px; overflow: hidden; background: var(--fp-sunken); margin: 10px 0; gap: 2px; }
.dk-stack i { display: block; height: 100%; }
.dk-stack i.ok { background: var(--fp-ok); } .dk-stack i.bad { background: var(--fp-error); } .dk-stack i.warn { background: var(--fp-warn); } .dk-stack i.off { background: var(--fp-border-2); }
svg.dk-spark { display: block; width: 100%; overflow: visible; }
svg.dk-spark polyline { fill: none; stroke-width: 1.8; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
svg.dk-spark .info { stroke: var(--fp-info); } svg.dk-spark .ok { stroke: var(--fp-ok); } svg.dk-spark .violet { stroke: #8b5cf6; } svg.dk-spark .bad { stroke: var(--fp-error); } svg.dk-spark .muted { stroke: var(--fp-muted); }
svg.dk-spark .flat { stroke-dasharray: 3 4; opacity: .55; }
.dk-shead2 { display: flex; align-items: center; gap: 8px; margin-bottom: -8px; font-size: 13.5px; }
.dk-shead2 small { color: var(--fp-muted); font-size: 12px; }
.dk-probs { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
.dk-prob { border: 1px solid var(--fp-border); border-radius: 12px; padding: 14px 16px; display: flex; flex-direction: column; gap: 9px; background: var(--fp-card); min-width: 0; }
.dk-prob.bad { border-color: color-mix(in srgb, var(--fp-error) 40%, var(--fp-border)); background: color-mix(in srgb, var(--fp-error) 5%, var(--fp-card)); }
.dk-prob.warn { border-color: color-mix(in srgb, var(--fp-warn) 45%, var(--fp-border)); background: color-mix(in srgb, var(--fp-warn) 6%, var(--fp-card)); }
.dk-prob .top { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dk-prob .top b { font-size: 14px; }
.dk-prob .top code { margin-left: auto; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-prob p { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--fp-text-2); }
.dk-prob code.last { display: block; padding: 6px 8px; border-radius: 7px; background: var(--fp-sunken); border: 1px solid var(--fp-border); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-hist { display: flex; align-items: center; gap: 10px; font-size: 11.5px; color: var(--fp-muted); }
.dk-hist .sq, .dk-sqs { display: inline-flex; gap: 3px; flex-wrap: wrap; }
.dk-hist i, .dk-sqs i { width: 12px; height: 12px; border-radius: 3px; display: block; background: var(--fp-border-2); }
.dk-hist i.ok, .dk-sqs i.ok { background: var(--fp-ok); } .dk-hist i.bad, .dk-sqs i.bad { background: var(--fp-error); }
.dk-two.wide { grid-template-columns: minmax(0, 1fr) 340px; }
@container dkmain (max-width: 1000px) { .dk-two.wide { grid-template-columns: minmax(0, 1fr); } }
.dk-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; padding: 12px; }
.dk-cards > .dk-empty { grid-column: 1 / -1; }
button.dk-card { display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; gap: 6px; height: auto; padding: 11px 12px; border: 1px solid var(--fp-border); border-radius: 10px; background: var(--fp-card); text-align: left; font-weight: 400; color: var(--fp-text); min-width: 0; white-space: normal; }
button.dk-card:hover { border-color: var(--fp-border-2); background: var(--fp-hover); }
button.dk-card.bad { border-color: color-mix(in srgb, var(--fp-error) 45%, var(--fp-border)); } button.dk-card.warn { border-color: color-mix(in srgb, var(--fp-warn) 50%, var(--fp-border)); }
.dk-card .top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dk-card .top b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-card .grp { font-size: 10.5px; padding: 0 6px; border-radius: 8px; background: color-mix(in srgb, var(--fp-info) 12%, transparent); color: var(--fp-info); flex: none; }
.dk-card .top small { margin-left: auto; font-size: 11px; color: var(--fp-muted); white-space: nowrap; flex: none; }
.dk-card .img { font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-card .port { color: var(--fp-info); }
.dk-card .foot { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 10px; align-items: center; font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); }
.dk-card .dk-spark { height: 18px; }
.dk-tl { display: flex; flex-direction: column; padding: 6px 0; }
.dk-tli { display: flex; gap: 10px; padding: 7px 14px; font-size: 12.5px; position: relative; }
.dk-tli time { width: 40px; flex: none; color: var(--fp-muted); font: 11.5px 'Fira Code', ui-monospace, monospace; }
.dk-tli .dk-dot { margin-top: 5px; box-shadow: 0 0 0 3px var(--fp-card); position: relative; z-index: 1; }
.dk-tli::before { content: ''; position: absolute; left: 67.5px; top: 0; bottom: 0; width: 1px; background: var(--fp-border); }
.dk-tli:first-child::before { top: 12px; }
.dk-tli.more::before { display: none; }
.dk-tli > span:last-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dk-tli small { color: var(--fp-muted); }
.dk-tli.more { padding-left: 64px; }
/* v2: a container */
.dk-lives { flex: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 12px 20px 0; }
@container dkmain (max-width: 820px) { .dk-lives { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.dk-live { display: flex; align-items: flex-end; gap: 10px; padding: 10px 12px; border: 1px solid var(--fp-border); border-radius: 10px; background: var(--fp-card); min-width: 0; }
.dk-live > div { display: flex; flex-direction: column; min-width: 0; flex: none; max-width: 60%; }
.dk-live span { font-size: 10.5px; color: var(--fp-muted); font-weight: 600; text-transform: uppercase; letter-spacing: .05em; }
.dk-live b { font-size: 17px; white-space: nowrap; }
.dk-live small { font-size: 11px; color: var(--fp-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dk-live .dk-spark { flex: 1; height: 34px; min-width: 40px; }
button.dk-files { border-color: color-mix(in srgb, var(--fp-info) 45%, var(--fp-border)); color: var(--fp-info); }
.dk-log.dark { background: #0f1720; border-color: #1f2a36; color: #d4dde6; }
.dk-log.dark .dk-ln time { color: #6f8291; }
.dk-log.dark .dk-ln.warn { background: rgba(245, 182, 92, .12); }
.dk-log.dark .dk-ln.error { background: rgba(248, 113, 113, .14); }
.dk-log.dark .dk-wait { color: #6f8291; }
.dk-log.dark .dk-wait.live { color: #7fd4a6; }
.dk-ln b.code { flex: none; font-weight: 600; color: #7fd4a6; }
.dk-ln b.code.e4 { color: #f5b65c; } .dk-ln b.code.e5 { color: #f87171; }
.dk-mounts > div > span small { color: var(--fp-muted); }
/* v2: a Compose project's services */
.dk-svcbar { flex: none; padding: 14px 20px 0; }
.dk-svcs { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.dk-svc { border: 1px solid var(--fp-border); border-left: 3px solid var(--svc); border-radius: 10px; padding: 10px 12px; background: var(--fp-card); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dk-svc .top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dk-svc .top b { font-weight: 600; }
.dk-svc .top small { color: var(--fp-muted); font-size: 11px; white-space: nowrap; }
.dk-svc .top .port { margin-left: auto; color: var(--fp-info); }
.dk-svc .img { font-size: 11px; color: var(--fp-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk-svc .mid { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 10px; align-items: center; font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); }
.dk-svc .dk-spark { height: 22px; }
.dk-svc .dk-acts button { height: 26px; padding: 0 8px; font-size: 12px; }
.dk-svc.bad, .dk-svc.warn { background: color-mix(in srgb, var(--fp-error) 4%, var(--fp-card)); }
.dk-yaml .dk-sh small { font-weight: 400; color: var(--fp-warn); }
/* v2: the Docker panel beside the files */
.dks .dk-whale { width: 30px; height: 30px; border-radius: 8px; }
.dks-head .dk-ht { min-width: 0; }
.dks-head button.dks-name { height: auto; min-height: 0; padding: 0; border: 0; background: transparent; justify-content: flex-start; font-size: 13.5px; color: var(--fp-text); min-width: 0; max-width: 100%; }
.dks-head button.dks-name:hover { text-decoration: underline; background: transparent; }
.dks-head button.dks-name b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-find { display: flex; flex-direction: column; gap: 8px; }
.dks-find input { width: 100%; box-sizing: border-box; }
.dks-filters { display: flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--fp-sunken); border: 1px solid var(--fp-border); }
.dks-filters button { flex: 1; height: 26px; padding: 0 4px; border: 0; border-radius: 6px; background: transparent; font-weight: 400; font-size: 12px; color: var(--fp-text-2); justify-content: center; gap: 4px; min-width: 0; }
.dks-filters button small { color: var(--fp-muted); }
.dks-filters button[aria-pressed="true"] { background: var(--fp-card); color: var(--fp-text); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.15); }
.dks-list { display: flex; flex-direction: column; gap: 12px; }
.dks-group { display: flex; flex-direction: column; gap: 4px; }
.dks-group .dks-cap { margin: 0; padding: 2px 4px 0; }
.dks-group button.dks-gh { height: 26px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; justify-content: flex-start; gap: 6px; font-weight: 600; font-size: 12.5px; color: var(--fp-text); }
.dks-group button.dks-gh:hover, .dks-group button.dks-gh.on { background: var(--fp-hover); }
.dks-group button.dks-gh small { margin-left: auto; font-weight: 500; font-size: 11px; color: var(--fp-muted); }
.dks-title { display: flex; align-items: center; gap: 6px; }
.dks-r { position: relative; }
.dks-r.on { background: var(--fp-selected); box-shadow: inset 2px 0 0 var(--fp-brand); }
.dks-r > button.t { flex: 1; min-width: 0; height: auto; min-height: 0; padding: 2px 0; border: 0; background: transparent; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 0; text-align: left; font-weight: 500; color: var(--fp-text); line-height: 1.3; }
.dks-r > button.t > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-r > button.t > small { font-size: 11px; font-weight: 400; color: var(--fp-muted); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-r > button.t:hover { background: transparent; }
.dks-r > button.t:hover > span { text-decoration: underline; }
.dks-r .mem { font: 11px 'Fira Code', ui-monospace, monospace; color: var(--fp-text-2); flex: none; }
.dks-r .acts { display: none; flex: none; }
.dks-r:hover .acts, .dks-r.on .acts, .dks-r:focus-within .acts { display: flex; }
.dks-r:hover .mem, .dks-r.on .mem, .dks-r:focus-within .mem { display: none; }
.dks-tools { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.dks-tools button.dks-tool { display: flex; height: auto; min-height: 0; padding: 7px 10px; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 1px; border: 1px solid var(--fp-border); border-radius: 8px; background: var(--fp-card); font-weight: 600; font-size: 12.5px; text-align: left; min-width: 0; }
.dks-tools button.dks-tool small { font-weight: 400; font-size: 11px; color: var(--fp-muted); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dks-tools button.dks-tool:hover { background: var(--fp-hover); }
.dks-tools button.dks-tool.on { border-color: var(--fp-brand); }
button.dks-run { height: 34px; justify-content: center; }
.dks-empty { padding: 8px 4px; color: var(--fp-muted); font-size: 12px; }
</style>`;

// ── plugins/docker/src/workspace.js ───────────────────────────────────────────

// The workspace of a server's tab: its tabs, kept between restarts, and following what changes.

/** Per server: its open tabs (containers, projects, tools), the one in front, what to say. */
const spaces = new Map();
/** Where the side panel asked the tab to go (before it opens or comes to the front). */
const pending = new Map();

function wsOf(ctx) {
  const k = serverKey(ctx);
  if (!spaces.has(k)) spaces.set(k, { key: k, tabs: [], active: 'overview', note: null, restored: false, collapsed: {}, run: null, since: '1h', lastDraw: null, busy: false });
  return spaces.get(k);
}

const tabOf = (ws, id) => ws.tabs.find((t) => t.id === id) || null;

function openTab(ws, id) {
  let t = tabOf(ws, id);
  if (!t) {
    if (id.startsWith('c:')) t = { id, kind: 'container', name: id.slice(2), view: 'log', follow: true, tail: 300, level: 'all', shown: new Set(), path: '/', file: null, samples: [] };
    else if (id.startsWith('p:')) t = { id, kind: 'project', name: id.slice(2), follow: true, yaml: null, base: null, file: null, said: null };
    else if (id === 'storage') t = { id, kind: 'storage', seg: 'images', pullRef: '' };
    else if (id === 'run') t = { id, kind: 'run' };
    else if (id === 'activity') t = { id, kind: 'activity', since: '1h' };
    else return null;
    ws.tabs.push(t);
  }
  ws.active = id;
  return t;
}

function closeTab(ws, id) {
  const at = ws.tabs.findIndex((t) => t.id === id);
  if (at < 0) return;
  ws.tabs.splice(at, 1);
  if (ws.active === id) ws.active = (ws.tabs[Math.min(at, ws.tabs.length - 1)] || {}).id || 'overview';
}

async function saveWs(ws) {
  const text = JSON.stringify({ tabs: ws.tabs.map((t) => t.id), active: ws.active });
  if (text === ws.savedText) return;
  ws.savedText = text;
  await FilePilotAPI.saveSetting(`ws:${ws.key}`, text).catch(() => {});
}

async function restoreWs(ws) {
  ws.restored = true;
  try {
    const saved = JSON.parse((await FilePilotAPI.getSetting(`ws:${ws.key}`)) || 'null');
    if (!saved || !Array.isArray(saved.tabs)) return;
    for (const id of saved.tabs.map(String).slice(0, 30)) openTab(ws, id);
    ws.active = saved.tabs.includes(saved.active) ? String(saved.active) : 'overview';
    ws.savedText = JSON.stringify({ tabs: ws.tabs.map((t) => t.id), active: ws.active });
  } catch {
    /* nothing kept */
  }
}

// Following: the tab in front is drawn again every few seconds while it shows a log or CPU and memory.
const FOLLOW_MS = 5000;
let timer = null;
let tickAt = 0;
// The overview is read again every 15 s (its CPU and memory lines grow).
const OVERVIEW_MS = 15000;
const following = (ws) => {
  if (ws.active === 'overview') return true;
  const t = tabOf(ws, ws.active);
  return !!(t && t.follow && (t.kind === 'project' || (t.kind === 'container' && t.view === 'log')));
};
function keepFollowing() {
  const on = [...spaces.values()].filter(following);
  if (timer || !on.length) return;
  const wait = on.some((ws) => ws.active !== 'overview') ? FOLLOW_MS : OVERVIEW_MS;
  timer = setTimeout(() => {
    timer = null;
    tickAt = Date.now();
    FilePilotAPI.refreshPanel('docker');
  }, wait);
}

// ── plugins/docker/src/overview.js ────────────────────────────────────────────

// The overview: containers, CPU, memory and disk over time, what needs a look, every container, what happened.

/** Why a container needs a look, what it last said, and the one button that fixes it. */
function whyOf(c, ex) {
  const p = problemOf(c);
  const i = ex && ex.inspected[c.name];
  const st = (i && i.State) || {};
  const h = st.Health || {};
  const hc = (i && i.Config && i.Config.Healthcheck) || {};
  const test = (hc.Test || []).slice(1).join(' ');
  if (p.kind === 'unhealthy') {
    const l = (h.Log || []).slice(-1)[0];
    return {
      why: `Its health check${test ? ` (${test})` : ''} has failed ${h.FailingStreak ? `${h.FailingStreak} times in a row` : 'again and again'}${hc.Interval ? `, every ${nsText(hc.Interval)}` : ''}. The container still runs; only the check fails.`,
      last: l && l.Output && l.Output.trim() ? `it said: ${l.Output.trim().slice(0, 160)}` : '',
      fix: btn(`restart:${c.name}`, 'Restart', 'class="primary"'),
    };
  }
  if (p.kind === 'restarting')
    return {
      why: `Exits with code ${st.ExitCode ?? c.exitCode ?? '?'} a moment after it starts; Docker has restarted it ${i ? plural(i.RestartCount || 0, 'time') : 'again and again'}.`,
      last: ex && ex.lastLine[c.name] ? `last log line: ${ex.lastLine[c.name]}` : '',
      fix: btn(`stop:${c.name}`, 'Stop it', 'class="primary"'),
    };
  if (p.kind === 'failed')
    return {
      why: `Stopped with exit code ${c.exitCode}${st.FinishedAt ? `, ${span(Date.now() - Date.parse(st.FinishedAt))} ago` : ''}.`,
      last: ex && ex.lastLine[c.name] ? `last log line: ${ex.lastLine[c.name]}` : '',
      fix: btn(`start:${c.name}`, 'Start', 'class="primary"'),
    };
  return { why: 'Docker could not stop or remove it cleanly (dead).', last: '', fix: btn(`remove:${c.name}`, 'Remove', `class="danger" data-confirm="Remove the container ${esc(c.name)}? Its volumes stay." data-confirm-label="Remove"`) };
}

/** The last health checks (Docker keeps 5), or the last times it stopped this hour: squares. */
function historyOf(c, ex) {
  const p = problemOf(c);
  const i = ex && ex.inspected[c.name];
  if (p && p.kind === 'unhealthy') {
    const log = (i && i.State && i.State.Health && i.State.Health.Log) || [];
    return { label: log.length ? `Last ${plural(log.length, 'check')}` : '', marks: log.map((l) => (l.ExitCode === 0 ? 'ok' : 'bad')) };
  }
  const stops = ex ? ex.events.filter((e) => e.who === c.name && /^stopped/.test(e.what)).sort((a, b) => a.at - b.at).slice(-12) : [];
  return { label: stops.length ? `Last ${plural(stops.length, 'stop')} this hour` : '', marks: stops.map((e) => (e.tone === 'warn' || e.tone === 'bad' ? 'bad' : 'off')) };
}

const squares = (h) => (h.marks.length ? `<div class="dk-hist"><span>${esc(h.label)}</span><span class="sq">${h.marks.map((m) => `<i class="${m}"></i>`).join('')}</span></div>` : '');

async function drawOverview(ctx, ws, o) {
  const about = o.about || {};
  const ex = await extras(ctx, o).catch(() => null);
  const h = hist.get(ws.key) || { cpu: [], mem: [], disk: [], per: {} };
  const list = o.list;
  const probs = list.filter((c) => problemOf(c));
  const healthy = list.filter((c) => c.state === 'running' && !problemOf(c)).length;
  const running = list.filter((c) => c.state === 'running').length;
  const paused = list.filter((c) => c.state === 'paused').length;
  const stopped = list.length - healthy - probs.length - paused;
  const sudo = useSudo.get(ws.key) === true || (await FilePilotAPI.getSetting('sudo')) === 'always';
  const who = about.user === 'root' ? 'signed in as root' : sudo ? 'docker runs with sudo' : about.groups && about.groups.includes('docker') ? 'your user is in the docker group' : '';
  const facts = [about.os, about.version ? `Docker ${about.version}` : '', about.compose ? `Compose ${about.compose}` : o.projects === null ? 'no Compose' : '', about.uptime ? `up ${span(about.uptime * 1000)}` : '', about.cpus ? plural(about.cpus, 'CPU') : '', about.mem ? `${human(about.mem)} memory` : '', who].filter(Boolean);

  // The figures: containers, CPU, memory, disk.
  const stats = ex ? Object.entries(ex.stats) : [];
  const cpu = stats.reduce((a, [, s]) => a + s.cpu, 0);
  const mem = stats.reduce((a, [, s]) => a + s.mem, 0);
  const most = (f) => stats.slice().sort((a, b) => f(b[1]) - f(a[1]))[0];
  const topCpu = most((s) => s.cpu);
  const topMem = most((s) => s.mem);
  const df = ex ? ex.df : null;
  const disk = df ? Object.values(df).reduce((a, d) => a + d.size, 0) : null;
  const free = df ? Object.values(df).reduce((a, d) => a + d.free, 0) : null;
  const total = Math.max(1, list.length);
  const seg = (n, tone) => (n ? `<i class="${tone}" style="width:${((n / total) * 100).toFixed(2)}%"></i>` : '');
  const kpi = (label, value, of, sub, line) => `<div class="dk-kpi"><span class="lbl">${esc(label)}</span><div class="val"><b>${esc(value)}</b><small>${esc(of)}</small></div>${line}<span class="sub">${sub}</span></div>`;
  const kpis = `<div class="dk-kpis">
    <div class="dk-kpi"><span class="lbl">Containers</span><div class="val"><b>${running} of ${list.length}</b><small>running</small></div><div class="dk-stack" role="img" aria-label="${esc(`${healthy} running well, ${probs.length} need a look, ${paused} paused, ${stopped} stopped`)}">${seg(healthy, 'ok')}${seg(probs.length, 'bad')}${seg(paused, 'warn')}${seg(stopped, 'off')}</div><span class="sub">${esc([probs.length ? `${probs.length} need${probs.length === 1 ? 's' : ''} a look` : 'nothing needs a look', paused ? `${paused} paused` : '', stopped ? `${stopped} stopped` : ''].filter(Boolean).join(' · '))}</span></div>
    ${kpi('CPU', ex ? `${cpu.toFixed(1)}%` : '…', about.cpus ? `of ${plural(about.cpus, 'CPU')}` : '', esc(topCpu && topCpu[1].cpu > 0 ? `highest: ${topCpu[0]}, ${topCpu[1].cpu.toFixed(1)}%` : running ? 'all quiet' : 'nothing running'), spark(h.cpu, { w: 200, h: 30, tone: 'info' }))}
    ${kpi('Memory', ex ? human(mem) : '…', about.mem ? `of ${human(about.mem)}` : '', esc(topMem ? `highest: ${topMem[0]}, ${human(topMem[1].mem)}` : 'nothing running'), spark(h.mem, { w: 200, h: 30, tone: 'ok' }))}
    ${kpi('Disk', disk === null ? '…' : human(disk), 'used by Docker', free ? `${esc(human(free))} can be freed · ${btn('tool:cleanup', 'Clean up', 'class="dk-link"')}` : free === 0 ? 'nothing to free' : '', spark(h.disk, { w: 200, h: 30, tone: 'violet' }))}
  </div>`;

  const problems = probs.length
    ? `<div class="dk-shead2">${SVG.warn}<b>Needs a look</b><small>${plural(probs.length, 'container')}</small></div><div class="dk-probs">${probs
        .map((c) => {
          const p = problemOf(c);
          const w = whyOf(c, ex);
          return `<article class="dk-prob ${p.tone}"><div class="top">${toneDot(p.tone)}<b>${esc(c.name)}</b><span class="dk-tag ${p.tone}">${esc(p.label)}</span><code>${esc(c.image)}</code></div><p>${esc(w.why)}</p>${w.last ? `<code class="last">${esc(w.last)}</code>` : ''}${squares(historyOf(c, ex))}<div class="dk-acts">${btn(`open:${c.name}`, 'Log')}${btn(`open-details:${c.name}`, 'Details')}${w.fix}</div></article>`;
        })
        .join('')}</div>`
    : '';

  const card = (c) => {
    const s = ex && ex.stats[c.name];
    const per = h.per[c.name];
    const port = shortPorts(c.ports)[0];
    const tone = toneOf(c);
    return `<button class="dk-card${problemOf(c) ? ` ${tone}` : ''}" data-action="open:${esc(c.name)}" data-filter-item="cards" data-filter-text="${esc(`${c.name} ${c.image} ${c.project || ''} ${c.service || ''}`)}" title="${esc(`${c.name} · ${c.status}`)}"><span class="top">${toneDot(tone)}<b>${esc(c.project && c.service ? c.service : c.name)}</b>${c.project ? `<span class="grp">${esc(c.project)}</span>` : ''}<small class="${tone === 'ok' ? 'ok' : tone}">${esc(shortState(c))}</small></span><span class="img">${esc(c.image)}${port ? ` · <span class="port">:${esc(port.split('→')[0])}</span>` : ''}</span><span class="foot">${spark(per ? per.cpu : [], { w: 90, h: 18, tone: 'info' })}<span>${s ? `${esc(s.cpu.toFixed(1))}%` : '—'}</span><span>${s ? esc(human(s.mem)) : '—'}</span></span></button>`;
  };
  // Those that need a look first, then running, paused, stopped.
  const order = (c) => (problemOf(c) ? 0 : c.state === 'running' ? 1 : c.state === 'paused' ? 2 : 3);
  const cards = list.length
    ? `<section class="dk-sec"><div class="dk-sh"><span class="grow">Everything running here</span><small>${ex ? `CPU and memory read ${esc(span(Date.now() - ex.at))} ago` : ''}</small><input type="search" placeholder="Find" data-filter="cards" aria-label="Find a container" style="width:150px;height:26px"></div><div class="dk-cards">${list
        .slice()
        .sort((a, b) => order(a) - order(b) || String(a.project || '~').localeCompare(String(b.project || '~')) || a.name.localeCompare(b.name))
        .map(card)
        .join('')}<div class="dk-empty" data-filter-empty="cards">No container by that name.</div></div></section>`
    : `<div class="dk-states">${noContainers('tab')}</div>`;

  const events = ex ? groupEvents(ex.events).slice(0, 12) : [];
  const happened = `<section class="dk-sec"><div class="dk-sh"><span class="grow">What happened</span><small>last hour</small></div><div class="dk-tl">${
    events.length
      ? events.map((e) => `<div class="dk-tli"><time>${esc(clock(e.at, false))}</time>${toneDot(e.tone)}<span><b>${esc(e.who)}</b> ${esc(e.what)}${e.times > 1 ? ` <small>· ${e.times}×</small>` : ''}</span></div>`).join('') + `<div class="dk-tli more">${btn('tool:activity', 'Everything that happened', 'class="dk-link"')}</div>`
      : `<div class="dk-empty">${ex ? 'Nothing in the last hour.' : 'Could not read what happened.'}</div>`
  }</div></section>`;

  return `<div class="dk-scroll">
    <div class="dk-hero"><div><div class="dk-eyebrow">Docker on</div><h1>${esc(ctx.connection.name)}</h1><div class="dk-facts1">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}</div></div>${btn('refresh', `${SVG.refresh} Read again`)}${btn('tool:run', `${SVG.plus} Run a container`, 'class="primary"')}</div>
    ${kpis}
    ${problems}
    <div class="dk-two wide">${cards}${happened}</div>
  </div>`;
}

// ── plugins/docker/src/container.js ───────────────────────────────────────────

// A container: its live strip, log, details, environment, processes and health checks.

function containerActions(c, prod) {
  void prod;
  const n = c.name;
  const b = [];
  if (c.state === 'running') b.push(btn(`restart:${n}`, `${SVG.refresh}Restart`), btn(`stop:${n}`, `${SVG.stop}Stop`), btn(`pause:${n}`, `${SVG.pause}Pause`), btn(`shell:${n}`, `${SVG.shell}Open a shell`));
  else if (c.state === 'paused') b.push(btn(`unpause:${n}`, `${SVG.play}Resume`), btn(`stop:${n}`, `${SVG.stop}Stop`));
  else if (c.state === 'restarting') b.push(btn(`stop:${n}`, `${SVG.stop}Stop`), btn(`restart:${n}`, `${SVG.refresh}Restart`));
  else b.push(btn(`start:${n}`, `${SVG.play}Start`, 'class="primary"'));
  if (c.state === 'running') b.push(btn(`files:${n}`, `${SVG.folder}Its files`, 'class="dk-files" title="Browse and edit the files inside it in the file pane"'));
  const more = [];
  if (['running', 'paused', 'restarting'].includes(c.state)) more.push(btn(`kill:${n}`, 'Kill (stop at once)', `data-confirm="Kill ${esc(n)}? It stops at once, without time to finish what it does." data-confirm-label="Kill"`));
  if (c.project) more.push(btn(`open-project:${c.project}`, `Its Compose project (${esc(c.project)})`));
  if (c.workdir) more.push(btn(`folder:${c.workdir}`, 'Open its project folder'));
  more.push(btn(`run-like:${n}`, 'Run another from its image'));
  more.push(btn(`remove:${n}`, 'Remove…', `class="danger" data-confirm="Remove the container ${esc(n)}?${c.state === 'exited' || c.state === 'created' ? '' : ' It is stopped first.'} Its volumes stay." data-confirm-label="Remove"`));
  return `<div class="dk-acts">${b.join('')}<details class="dk-menu"><summary>More ${SVG.down}</summary><div>${more.join('')}</div></details></div>`;
}

const VIEWS = ['log', 'details', 'env', 'top', 'health'];

async function drawContainer(ctx, ws, t, o) {
  const c = o.list.find((x) => x.name === t.name);
  if (!c) return `<div class="dk-scroll"><div class="dk-states">${stateCard({ tone: 'off', path: ICONS.lines, title: `No container ${t.name} now`, text: `It is not on ${ctx.connection.name} anymore (removed, or made again under another name).`, cmd: '', main: btn(`close:${t.id}`, 'Close this tab'), second: btn('refresh', 'Read again') })}</div></div>`;
  if (!VIEWS.includes(t.view)) t.view = 'log';
  const running = c.state === 'running';
  // One SSH call: inspect, the image, what this view needs, and (every 10 s) CPU and memory.
  const wantStats = running && (!t.statsAt || Date.now() - t.statsAt > 9000);
  const out = await docker(ctx, (d) => {
    const n = sh(c.name);
    const cmds = [`${d} inspect ${n}`, 'echo __FP_1__', `${d} image inspect --format '{{.Created}}|{{.Size}}' "$(${d} inspect --format '{{.Image}}' ${n})" 2>/dev/null`, 'echo __FP_2__'];
    if (t.view === 'log') cmds.push(`${d} logs --tail ${Number(t.tail) || 300} --timestamps ${n} 2>&1 | tail -c 1500000`);
    if (t.view === 'top' && running) cmds.push(`{ ${d} top ${n} -o pid,user,pcpu,rss,etime,args 2>/dev/null || ${d} top ${n}; } 2>&1`);
    cmds.push('echo __FP_3__');
    if (wantStats) cmds.push(`${d} stats --no-stream --format '{{json .}}' ${n} 2>/dev/null`);
    cmds.push('true');
    return cmds.join('; ');
  });
  const [insp, image, body, stats] = parts(out, 3);
  const i = (jsonValue(insp) || [])[0];
  if (!i) return `<div class="dk-scroll">${notice({ kind: 'error', text: explain(insp).text || `Could not read ${c.name}` })}</div>`;
  if (wantStats) {
    const s = toStats(jsonLines(stats))[c.name] || null;
    t.stats = s;
    t.statsAt = Date.now();
    if (s) {
      const [rx, tx] = ioPair(s.net);
      t.samples.push({ at: Date.now(), cpu: s.cpu, mem: s.mem, limit: s.limit, rx, tx, restarts: i.RestartCount || 0 });
      if (t.samples.length > 60) t.samples.shift();
    }
  }
  if (!running) t.stats = null;
  const [imgMade, imgSize] = String(image).trim().split('|');
  const st = i.State || {};
  const tone = toneOf(c);
  const p = problemOf(c);
  const startedFor = st.StartedAt && running ? `running for ${span(Date.now() - Date.parse(st.StartedAt))}` : stateWords(c);
  const where = c.project ? ` · Compose project ${btn(`open-project:${c.project}`, esc(c.project), 'class="dk-link"')}${c.service ? ` / ${esc(c.service)}` : ''}` : '';
  const port = shortPorts(c.ports)[0];
  const head = `<div class="dk-chead"><span class="dk-ring ${tone}"></span><div class="dk-ttl"><h1>${esc(c.name)}${p ? ` <span class="dk-tag ${p.tone}">${esc(p.label)}</span>` : c.health === 'healthy' ? ' <span class="dk-tag ok">healthy</span>' : c.state === 'paused' ? ' <span class="dk-tag warn">paused</span>' : ''}</h1><span>${esc(c.image)} · ${esc(startedFor)}${where}${port ? ` · <code>localhost:${esc(port.split('→')[0])} → ${esc(port.split('→')[1] || '')}</code>` : ''}</span></div>${containerActions(c, ctx.connection.production)}</div>`;
  const env = envOf([i], t.shown);
  const hc = (i.Config && i.Config.Healthcheck) || null;
  const hasCheck = !!(hc && hc.Test && hc.Test[0] !== 'NONE');
  const procs = t.stats && t.stats.pids ? Number(t.stats.pids) : null;
  const seg = (id, label) => btn(`view:${id}`, label, `aria-selected="${t.view === id}" role="tab"`);
  const segs = `<div class="dk-segbar"><div class="dk-seg" role="tablist">${seg('log', 'Log')}${seg('details', 'Details')}${seg('env', `Environment · ${env.length}`)}${seg('top', procs ? `Processes · ${procs}` : 'Processes')}${seg('health', hasCheck ? `Health checks${st.Health && st.Health.Status === 'unhealthy' ? ' · failing' : ''}` : 'Health checks')}</div></div>`;
  let view = '';
  if (t.view === 'log') view = drawLog(t, c, i, body);
  else if (t.view === 'details') view = drawDetails(t, c, i, { made: imgMade, size: Number(imgSize) || 0 }, ctx);
  else if (t.view === 'env') view = drawEnv(t, env);
  else if (t.view === 'top') view = drawTop(c, body);
  else view = `<div class="dk-cbody scroll" style="flex-direction:column;align-items:stretch">${healthSection(c, i) || `<div class="dk-states">${stateCard({ tone: 'off', path: ICONS.lines, title: 'No health check', text: `Docker does not check whether ${c.name} works, only that it runs. Add a healthcheck to its image or compose.yaml (e.g. test: wget -qO- http://localhost/) to see it here and in the overview.`, cmd: '', main: '', second: '' })}</div>`}</div>`;
  return `${head}${liveStrip(t, c, i)}${segs}${view}`;
}

/** CPU, memory, network and restarts, each with its line while the tab is open. */
function liveStrip(t, c, i) {
  const run = c.state === 'running';
  const s = run ? t.stats : null;
  const sm = t.samples;
  const limited = !!(i.HostConfig && i.HostConfig.Memory);
  const peak = sm.length ? Math.max(...sm.map((x) => x.cpu)) : 0;
  const [rx, tx] = s ? ioPair(s.net) : [0, 0];
  const tile = (label, value, sub, vals, tone) => `<div class="dk-live"><div><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(sub)}</small></div>${spark(vals, { w: 120, h: 34, tone })}</div>`;
  return `<div class="dk-lives">${[
    tile('CPU', s ? `${s.cpu.toFixed(1)}%` : '—', !run ? 'not running' : sm.length > 1 ? `highest ${peak.toFixed(1)}% while shown` : 'reading every 10 s', sm.map((x) => x.cpu), 'info'),
    tile('Memory', s ? human(s.mem) : '—', s && limited ? `of ${human(s.limit)} allowed` : run ? 'no limit' : '', sm.map((x) => x.mem), 'ok'),
    tile('Network', s ? `${human(rx)} in` : '—', s ? `${human(tx)} out · since it started` : '', sm.map((x) => x.rx), 'violet'),
    tile('Restarts', String(i.RestartCount || 0), (i.RestartCount || 0) ? 'by Docker, since it was made' : 'since it was made', sm.map((x) => x.restarts), (i.RestartCount || 0) > 3 ? 'bad' : 'muted'),
  ].join('')}</div>`;
}

function facts(c, i) {
  const st = i.State || {};
  const pol = (i.HostConfig && i.HostConfig.RestartPolicy && i.HostConfig.RestartPolicy.Name) || 'no';
  const nets = Object.entries((i.NetworkSettings && i.NetworkSettings.Networks) || {});
  const exposed = Object.keys((i.Config && i.Config.ExposedPorts) || {});
  const ports = shortPorts(c.ports);
  return [
    [st.Running ? 'Started' : 'Stopped', clock(st.Running ? st.StartedAt : st.FinishedAt, false) || '—'],
    ['Restarts', String(i.RestartCount || 0)],
    ['Restart policy', (RESTARTS.find(([v]) => v === pol) || [, pol])[1]],
    ['Address', nets.length ? nets[0][1].IPAddress || '—' : '—'],
    ['Network', nets.length ? nets.map(([n]) => n).join(', ') : '—'],
    ['Port', ports.length ? ports.join(', ') : exposed.length ? `${exposed.map((x) => x.replace('/tcp', '')).join(', ')} (inside only)` : 'none'],
  ];
}

/** Its files: inside the container (FilePilot's file pane), and the folders it keeps. */
function filesBox(c, i) {
  const m = mountsOf([i]);
  const inside = c.state === 'running' ? btn(`files:${c.name}`, 'Open', 'title="In the file pane, to browse and edit"') : '<small>start it first</small>';
  const rows = m
    .map((x) => {
      const what = x.type === 'volume' ? x.name || 'volume' : x.type === 'bind' ? x.source.split('/').pop() || x.source : x.type;
      const kind = x.type === 'bind' ? 'server folder' : x.type;
      // A server folder opens where it is; a volume opens inside the container (its folder on the server needs root).
      const open = x.type === 'bind' && x.source.startsWith('/') ? btn(`folder:${x.source}`, 'Open', `title="${esc(x.source)} in the file pane"`) : c.state === 'running' ? btn(`files:${c.name}:${x.destination}`, 'Open', `title="${esc(x.destination)} inside ${esc(c.name)}"`) : '';
      return `<div><span><b>${esc(what)}</b> <small>${esc(kind)}${x.rw ? '' : ' · read only'}</small><br><code>${esc(x.type === 'bind' ? `${x.source} → ${x.destination}` : x.destination)}</code></span>${open}</div>`;
    })
    .join('');
  return `<section class="dk-sec"><div class="dk-sh">Its files</div><div class="dk-mounts"><div><span><b>Inside the container</b><br><small>browse and edit in the file pane</small></span>${inside}</div>${rows}${m.length ? '' : '<div><span class="dk-hint" style="color:var(--fp-muted)">No folders kept: what it writes is lost when it is made again.</span></div>'}</div></section>`;
}

/** The health check in short, for beside the log. */
function healthBox(i) {
  const hc = (i.Config && i.Config.Healthcheck) || null;
  if (!hc || !hc.Test || hc.Test[0] === 'NONE') return '';
  const h = (i.State && i.State.Health) || null;
  const log = (h && h.Log) || [];
  const test = hc.Test.slice(1).join(' ');
  const bad = h && h.Status === 'unhealthy';
  const passed = log.filter((l) => l.ExitCode === 0);
  const took = passed.length ? passed.reduce((a, l) => a + (Date.parse(l.End) - Date.parse(l.Start)), 0) / passed.length / 1000 : 0;
  const said = !h ? 'Not run yet.' : bad ? `Failed ${plural(h.FailingStreak || 0, 'time')} in a row.` : passed.length === log.length && log.length ? `Passed the last ${plural(log.length, 'time')}${took ? ` · ${took.toFixed(2)} s each` : ''}.` : `${h.Status}.`;
  return `<section class="dk-sec${bad ? ' bad' : ''}"><div class="dk-sh"><span class="grow">Health check</span>${btn('view:health', 'All', 'class="dk-link" style="font-size:12px"')}</div><div class="dk-pad"><code style="overflow-wrap:anywhere">${esc(test)}</code><small style="color:var(--fp-muted)">${hc.Interval ? `every ${esc(nsText(hc.Interval))}` : 'every 30 s'}</small>${log.length ? `<span class="dk-sqs">${log.map((l) => `<i class="${l.ExitCode === 0 ? 'ok' : 'bad'}" title="${esc(clock(l.Start))}: ${l.ExitCode === 0 ? 'passed' : `exit code ${l.ExitCode}`}"></i>`).join('')}</span>` : ''}<span class="${bad ? 'bad' : 'ok'}" style="font-weight:600">${esc(said)}</span></div></section>`;
}

function drawLog(t, c, i, raw) {
  const lines = parseLog(raw);
  const warns = lines.filter((l) => l.level === 'warn').length;
  const errors = lines.filter((l) => l.level === 'error').length;
  const web = lines.filter((l) => l.code >= 400).length;
  const shown = t.level === 'all' ? lines : t.level === 'http' ? lines.filter((l) => l.code >= 400) : lines.filter((l) => l.level === t.level);
  const pill = (lv, label) => btn(`level:${lv}`, label, `class="dk-pill" aria-pressed="${t.level === lv}"`);
  const bar = `<div class="dk-logbar">${btn('follow', `${toneDot(t.follow ? 'ok' : 'off')}${t.follow ? 'Following' : 'Follow'}`, `class="dk-follow${t.follow ? ' on' : ''}" aria-pressed="${t.follow}" title="${t.follow ? 'Stop reading new lines' : 'Read new lines every 5 seconds'}"`)}
    ${pill('all', 'All')}${pill('warn', `Warnings · ${warns}`)}${pill('error', `Errors · ${errors}`)}${web || t.level === 'http' ? pill('http', `4xx and 5xx · ${web}`) : ''}
    <input type="search" placeholder="Find in the log" data-filter="log" aria-label="Find in the log">
    <select name="tail" data-action="tail" aria-label="How much of the log">${[100, 300, 1000, 5000].map((n) => `<option value="${n}" ${n === Number(t.tail) ? 'selected' : ''}>Last ${n.toLocaleString('en')} lines</option>`).join('')}</select>
    ${t.follow ? '' : btn('refresh', `${SVG.refresh} Read again`)}</div>`;
  const body = shown
    .map((l) => `<div class="dk-ln${l.level ? ' ' + l.level : ''}${l.code >= 400 ? ' http' : ''}" data-filter-item="log">${l.at ? `<time>${esc(l.at)}</time>` : ''}${l.code ? `<b class="code${l.code >= 500 ? ' e5' : l.code >= 400 ? ' e4' : ''}">${l.code}</b>` : ''}<span>${esc(l.text)}</span></div>`)
    .join('');
  const box = `<div class="dk-log dark" role="log" aria-label="Log of ${esc(c.name)}"><div>${body || `<div class="dk-wait">${lines.length ? 'No such lines.' : 'No log lines.'}</div>`}<div class="dk-wait" data-filter-empty="log">No line has that.</div>${t.follow && c.state === 'running' ? '<div class="dk-wait live">● waiting for new lines…</div>' : ''}</div></div>`;
  const aside = `<aside class="dk-aside"><section class="dk-sec"><div class="dk-sh">At a glance</div><div class="dk-facts">${facts(c, i)
    .map(([k, v]) => `<div><span>${esc(k)}</span><b title="${esc(v)}">${esc(v)}</b></div>`)
    .join('')}</div></section>${filesBox(c, i)}${healthBox(i)}</aside>`;
  return `<div class="dk-cbody"><div class="dk-logcol">${bar}${box}</div>${aside}</div>`;
}

function healthSection(c, i) {
  const st = i.State || {};
  const hc = (i.Config && i.Config.Healthcheck) || null;
  const h = st.Health;
  if (!hc || !hc.Test || hc.Test[0] === 'NONE') return '';
  const bad = h && h.Status === 'unhealthy';
  const test = hc.Test.slice(1).join(' ');
  const log = ((h && h.Log) || []).slice().reverse();
  return `<section class="dk-sec${bad ? ' bad' : ''}"><div class="dk-sh"><span class="grow">Health check</span><small class="${bad ? 'bad' : h && h.Status === 'healthy' ? 'ok' : ''}" style="font-weight:500">${esc(h ? (bad ? `failed ${plural(h.FailingStreak || 0, 'time')} in a row` : h.Status) : 'not run yet')}</small></div>
    <div class="dk-pad" style="flex-direction:row;flex-wrap:wrap;gap:22px"><span><span style="color:var(--fp-muted)">Runs</span> <code>${esc(test)}</code></span>${hc.Interval ? `<span><span style="color:var(--fp-muted)">Every</span> <b>${esc(nsText(hc.Interval))}</b></span>` : ''}${hc.Timeout ? `<span><span style="color:var(--fp-muted)">Gives up after</span> <b>${esc(nsText(hc.Timeout))}</b></span>` : ''}<span><span style="color:var(--fp-muted)">Unhealthy after</span> <b>${esc(plural(hc.Retries || 3, 'failure'))}</b></span></div>
    ${log.length ? `<div class="dk-tw"><table class="dk-t"><thead><tr><th>When</th><th>Result</th><th>Took</th><th>What it said</th></tr></thead><tbody>${log.map((l) => `<tr><td><code>${esc(clock(l.Start))}</code></td><td style="font-weight:600;color:var(${l.ExitCode === 0 ? '--fp-ok' : '--fp-error'})">${l.ExitCode === 0 ? 'passed' : `exit code ${esc(l.ExitCode)}`}</td><td>${esc(((Date.parse(l.End) - Date.parse(l.Start)) / 1000).toFixed(2))} s</td><td style="color:var(--fp-muted)">${esc((l.Output || '').trim().slice(0, 300) || '(nothing)')}</td></tr>`).join('')}</tbody></table></div><div class="dk-foot">Docker keeps the last ${plural(log.length, 'result')}.</div>` : ''}</section>`;
}

function drawEnv(t, env) {
  return `<div class="dk-cbody scroll" style="flex-direction:column;align-items:stretch"><section class="dk-sec"><div class="dk-sh"><span class="grow">Environment</span><input type="search" placeholder="Find" data-filter="env" aria-label="Find a value" style="width:160px;height:26px"><small>passwords and keys hidden until you show them</small></div>${
    env.map((e) => `<div class="dk-env" data-filter-item="env" data-filter-text="${esc(e.key)}"><code title="${esc(e.key)}">${esc(e.key)}</code><code title="${e.secret && !t.shown.has(e.key) ? '' : esc(e.value)}">${esc(e.value)}</code>${e.secret ? btn(`${t.shown.has(e.key) ? 'hide' : 'show'}-env:${e.key}`, t.shown.has(e.key) ? 'Hide' : 'Show') : ''}</div>`).join('') || '<div class="dk-empty">None.</div>'
  }<div class="dk-empty" data-filter-empty="env">No value by that name.</div><div class="dk-foot">Fixed when the container was made: change them in its compose.yaml (or make it again with Run a container).</div></section></div>`;
}

function drawDetails(t, c, i, image, ctx) {
  const cfg = i.Config || {};
  const cmd = [...(cfg.Entrypoint || []), ...(cfg.Cmd || [])].join(' ');
  const made = i.Created ? `${span(Date.now() - Date.parse(i.Created))} ago` : '';
  const labels = cfg.Labels || {};
  const how = labels['com.docker.compose.project'] ? 'docker compose' : 'docker run';
  const runs = `<section class="dk-sec"><div class="dk-sh">What it runs</div><div class="dk-kv"><span>Command</span><code>${esc(cmd || '(the image’s own)')}</code><span>Image</span><span>${esc(cfg.Image || c.image)}${image.made ? ` <span style="color:var(--fp-muted)">· made ${esc(span(Date.now() - Date.parse(image.made)))} ago${image.size ? ` · ${esc(human(image.size))}` : ''}</span>` : ''}</span><span>Made</span><span>${esc(made)} with <code>${how}</code></span><span>Working folder</span><code>${esc(cfg.WorkingDir || '/')}</code>${cfg.User ? `<span>Runs as</span><code>${esc(cfg.User)}</code>` : ''}</div></section>`;
  const hcfg = i.HostConfig || {};
  const pol = (hcfg.RestartPolicy && hcfg.RestartPolicy.Name) || 'no';
  const mem = hcfg.Memory ? human(hcfg.Memory).replace(' ', '') : '';
  const cpus = hcfg.NanoCpus ? String(hcfg.NanoCpus / 1e9) : '';
  const settings = `<section class="dk-sec"><div class="dk-sh">Settings you can change now</div><div class="dk-pad">
    <label class="dk-field">Start again by itself<select name="restart">${RESTARTS.map(([v, l]) => `<option value="${v}" ${v === pol ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="dk-row2"><label class="dk-field">Memory at most<input name="memory" value="${esc(mem)}" placeholder="No limit, e.g. 512m"></label><label class="dk-field">CPUs at most<input name="cpus" value="${esc(cpus)}" placeholder="No limit, e.g. 1.5"></label></div>
    <label class="dk-field">Name<input name="newname" value="${esc(c.name)}"></label>
    ${btn('settings-save', 'Save', 'class="primary" style="align-self:flex-start"')}
    <span class="dk-hint">Ports, folders and environment are fixed when a container is made: change them in its Compose file, or make it again with Run a container. A limit, once set, can be changed but not taken away.</span></div></section>`;
  const nets = Object.entries((i.NetworkSettings && i.NetworkSettings.Networks) || {});
  const ports = shortPorts(c.ports);
  const network = `<section class="dk-sec"><div class="dk-sh">Network</div><div class="dk-pad" style="gap:4px">${nets.map(([n, v]) => `<div><b>${esc(n)}</b> <span style="color:var(--fp-muted)">· ${esc(v.IPAddress || 'no address')}</span></div>`).join('') || '<div>None</div>'}<span class="dk-hint">${ports.length ? `Published: ${esc(ports.join(', '))} (server → container).` : 'No ports published: only other containers reach it.'}</span></div></section>`;
  const danger = `<section class="dk-danger"><div class="dk-sh">Danger zone</div><div class="dk-li"><div><b>Remove it</b><span>${c.state === 'running' ? 'Stopped first; its' : 'Its'} volumes stay.</span></div>${btn(`remove:${c.name}`, 'Remove', `class="danger" data-confirm="Remove the container ${esc(c.name)}?${c.state === 'running' ? ' It is stopped first.' : ''} Its volumes stay." data-confirm-label="Remove"`)}</div></section>`;
  void ctx;
  return `<div class="dk-cbody scroll"><div class="dk-logcol" style="gap:14px">${runs}${filesBox(c, i)}${network}</div><aside class="dk-aside wide" style="overflow:visible">${settings}${danger}</aside></div>`;
}

function drawTop(c, raw) {
  if (c.state !== 'running') return `<div class="dk-cbody scroll"><div class="dk-empty">${esc(c.name)} is not running: it has no processes.</div></div>`;
  const { head, rows } = parseTop(raw);
  if (!head.length || /Error|not running/i.test(head.join(' '))) return `<div class="dk-cbody scroll">${notice({ kind: 'error', text: String(raw).trim() || 'Docker did not say.' })}</div>`;
  const names = { PID: 'PID', USER: 'User', UID: 'User', '%CPU': 'CPU %', RSS: 'Memory', ELAPSED: 'Running for', COMMAND: 'Command', CMD: 'Command' };
  return `<div class="dk-cbody scroll" style="flex-direction:column;align-items:stretch"><div class="dk-logbar">${btn('refresh', `${SVG.refresh} Read again`)}<span style="color:var(--fp-muted);font-size:12px">${plural(rows.length, 'process', 'processes')}, as the server sees them (its PIDs and users).</span></div>
    <section class="dk-sec"><div class="dk-tw"><table class="dk-t"><thead><tr>${head.map((x) => `<th${['%CPU', 'RSS'].includes(x) ? ' class="r"' : ''}>${esc(names[x] || x)}</th>`).join('')}</tr></thead><tbody>${rows
      .map((r) => `<tr>${r.map((v, k) => (head[k] === 'RSS' ? `<td class="r"><code>${esc(human(Number(v) * 1024))}</code></td>` : head[k] === '%CPU' ? `<td class="r"><code>${esc(v)}</code></td>` : k === r.length - 1 ? `<td><code style="overflow-wrap:anywhere">${esc(v)}</code></td>` : `<td>${esc(v)}</td>`)).join('')}</tr>`)
      .join('')}</tbody></table></div></section></div>`;
}

// ── plugins/docker/src/compose.js ─────────────────────────────────────────────

// A Compose project: its services, their log, its compose.yaml (checked, with what applying would change).

const SVC_COLORS = ['var(--fp-info)', 'var(--fp-ok)', 'var(--fp-warn)', '#a855f7', '#ec4899', '#14b8a6'];

async function drawProject(ctx, ws, t, o) {
  const p = (o.projects || []).find((x) => x.name === t.name);
  if (!p) return { main: `<div class="dk-scroll"><div class="dk-states">${stateCard({ tone: 'off', path: ICONS.lines, title: `No Compose project ${t.name} now`, text: 'It is not on this server anymore (taken down with Down, or its containers removed).', cmd: '', main: btn(`close:${t.id}`, 'Close this tab'), second: btn('refresh', 'Read again') })}</div></div>` };
  const members = o.list.filter((c) => c.project === p.name);
  const up = members.filter((c) => c.state === 'running').length;
  const file = t.file && p.files.includes(t.file) ? t.file : p.files[0] || '';
  t.file = file;
  const ex = extraKept.get(ws.key) ? extraKept.get(ws.key).value : null;
  const out = await docker(ctx, (d) => [composeCmd(p, 'logs --tail 200 --timestamps --no-color').replace(/^docker /, `${d} `) + ' 2>&1 | tail -c 1000000', 'echo __FP_1__', t.yaml === null && file ? `head -c 524288 -- ${sh(file)} 2>&1` : 'true', 'echo __FP_2__', !ex ? `${d} stats --no-stream --format '{{json .}}' ${members.filter((c) => c.state === 'running').map((c) => sh(c.name)).join(' ')} 2>/dev/null` : 'true', 'true'].join('; '));
  const [logs, yaml, st] = parts(out, 2);
  if (t.yaml === null) {
    t.yaml = yaml;
    t.base = yaml;
  }
  const stats = ex ? ex.stats : toStats(jsonLines(st));
  const colors = {};
  members.forEach((c, k) => (colors[c.service || c.name] = SVC_COLORS[k % SVC_COLORS.length]));
  const lines = String(logs)
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-400)
    .map((l) => {
      const m = l.match(/^(\S+?)(?:-\d+)?\s+\|\s?(.*)$/);
      const svcFull = m ? m[1] : '';
      const svc = members.find((c) => c.name === svcFull || svcFull === `${p.name}-${c.service}` || svcFull === c.service);
      const label = svc ? svc.service || svc.name : svcFull;
      const rest = m ? m[2] : l;
      const tm = rest.match(/^(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d))\s(.*)$/);
      const text = tm ? tm[2] : rest;
      // A line with its own date and time (MariaDB, nginx's error log…) is not given Docker's too.
      const own = OWN_TIME.test(text);
      return `<div class="dk-ln${levelOf(text) ? ' ' + levelOf(text) : ''}" data-filter-item="plog"><span class="svc" style="color:${colors[label] || 'var(--fp-text-2)'}">${esc(label)}</span>${tm && !own ? `<time>${esc(clock(tm[1]))}</time>` : ''}<span>${esc(text)}</span></div>`;
    })
    .join('');
  const dir = file.replace(/\/[^/]*$/, '') || '/';
  const conf = (what) => `data-confirm="${esc(`${what}`)}" data-confirm-label="${esc(what.split(' ')[0])}"`;
  const head = `<div class="dk-chead"><span class="dk-badge">${SVG.layers(20)}</span><div class="dk-ttl"><h1>${esc(p.name)}</h1><span>Compose project · ${up} of ${plural(members.length, 'service')} up · <code>${esc(file)}</code> · ${btn(`folder:${dir}`, 'Open its folder', 'class="dk-link"')}</span></div>
    <div class="dk-acts">${btn(`p-up:${p.name}`, 'Up', 'title="Start what is not running (up -d)"')}${btn(`p-update:${p.name}`, 'Update', `class="primary" title="Pull the newest images, then recreate what changed" ${conf(`Update ${p.name}? Its images are pulled, and the containers that changed are made again.`)}`)}${btn(`p-restart:${p.name}`, 'Restart')}${btn(`p-stop:${p.name}`, 'Stop')}${btn(`p-down:${p.name}`, 'Down', `class="danger" ${conf(`Down: stop and remove the containers of ${p.name}? Named volumes stay.`)}`)}</div></div>`;
  const h = hist.get(ws.key) || { per: {} };
  const cards = members
    .map((c) => {
      const s = stats[c.name];
      const per = h.per[c.name];
      const port = shortPorts(c.ports)[0];
      const tone = toneOf(c);
      const label = c.service || c.name;
      const running = c.state === 'running';
      return `<div class="dk-svc${problemOf(c) ? ` ${tone}` : ''}" style="--svc:${colors[label] || 'var(--fp-info)'}"><div class="top">${toneDot(tone)}<b>${esc(label)}</b><small class="${tone === 'ok' ? 'ok' : tone}">${esc(shortState(c))}</small>${port ? `<code class="port">:${esc(port.split('→')[0])}</code>` : ''}</div><code class="img" title="${esc(c.image)}">${esc(c.image)}</code><div class="mid">${spark(per ? per.cpu : [], { w: 100, h: 22, tone: 'info' })}<span>${s ? `${esc(s.cpu.toFixed(1))}%` : '—'}</span><span>${s ? esc(human(s.mem)) : '—'}</span></div><div class="dk-acts">${btn(`open:${c.name}`, 'Log')}${btn(`svc-restart:${p.name}/${c.service || ''}`, 'Restart', c.service ? '' : 'disabled')}${running ? btn(`shell:${c.name}`, 'Shell') + btn(`files:${c.name}`, 'Files') : ''}</div></div>`;
    })
    .join('');
  const services = `<div class="dk-svcs">${cards || '<div class="dk-empty">No containers: Up makes them.</div>'}</div>`;
  const log = `<section class="dk-sec grow"><div class="dk-sh"><span class="grow">Log of all its services</span><input type="search" placeholder="Find" data-filter="plog" aria-label="Find in the log" style="width:160px;height:26px">${btn('follow', t.follow ? 'Following' : 'Follow', `class="dk-follow${t.follow ? ' on' : ''}" style="height:26px" aria-pressed="${t.follow}"`)}</div><div class="dk-log dark"><div>${lines || '<div class="dk-wait">No log lines.</div>'}<div class="dk-wait" data-filter-empty="plog">No line has that.</div></div></div></section>`;
  const many = p.files.length > 1 ? `<select name="yfile" data-action="yfile" aria-label="Which file" style="width:auto;height:26px">${p.files.map((f) => `<option value="${esc(f)}" ${f === file ? 'selected' : ''}>${esc(f.split('/').pop())}</option>`).join('')}</select>` : '';
  const said = t.said || { kind: 'muted', text: t.yaml === t.base ? 'As it is on the server.' : 'Changed, not saved.' };
  const yamlSec = `<section class="dk-sec dk-yaml"><div class="dk-sh"><span class="grow">${esc(file.split('/').pop() || 'compose.yaml')}${t.yaml !== t.base ? ` <small>· ${esc(plural(linesChanged(t.base, t.yaml), 'line'))} changed</small>` : ''}</span>${many}${btn('yaml-reload', SVG.refresh, 'class="dk-ib" style="width:26px;height:26px" title="Read it again from the server (what you changed here is dropped)" aria-label="Read it again"')}</div>
    <fp-code name="yaml" data-language="yaml">${esc(t.yaml)}</fp-code>
    <div class="dk-yfoot"><span class="${said.kind === 'error' ? 'bad' : said.kind === 'ok' ? 'ok' : ''}" style="${said.kind === 'muted' ? 'color:var(--fp-muted)' : ''}">${esc(said.text)}</span>${btn('yaml-check', 'Check')}${btn('yaml-save', 'Save')}${btn('yaml-apply', 'Save and apply', `class="primary" ${conf(`Save and apply: write the file, then make again what it changed in ${p.name}?`)}`)}</div></section>`;
  return { main: `${head}<div class="dk-svcbar">${services}</div><div class="dk-proj"><div class="dk-pcol">${log}</div>${yamlSec}</div>`, code: { yaml: { language: 'yaml' } } };
}

/** Check a compose file's text with Docker (written to a file of its own next to it, then removed). */
async function checkYaml(ctx, p, file, text, members = []) {
  const dir = file.replace(/\/[^/]*$/, '') || '/';
  const tmp = `${dir}/.filepilot-check-${Date.now().toString(36)}.yaml`;
  const files = p.files.map((f) => (f === file ? tmp : f));
  const base = `compose ${files.map((f) => `-f ${sh(f)}`).join(' ')} --project-directory ${sh(dir)} -p ${sh(p.name)}`;
  // Written by a call of its own that ends at once: its text (passwords, often) is on no command line while Docker checks it.
  await ctx.ssh(`umask 077; printf %s ${sh(b64(text))} | base64 -d > ${sh(tmp)}`);
  let out;
  try {
    out = String(
      await docker(ctx, (d) => `${d} ${base} config --quiet 2>&1; r=$?; if [ $r -eq 0 ]; then echo __FP_1__; ${d} ${base} config --services 2>/dev/null; echo __FP_2__; ${d} ${base} config --volumes 2>/dev/null; echo __FP_3__; ${d} ${base} up -d --dry-run --no-build 2>&1 | tail -n 80; fi; exit $r`).catch((e) => {
        throw new Error(String(e.message || e).replace(/^Command failed:\s*/, '').replace(new RegExp(tmp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), file));
      }),
    );
  } finally {
    await ctx.ssh(`rm -f ${sh(tmp)}`).catch(() => {});
  }
  const [, svcs, vols, dry] = parts(out, 3);
  const count = (s) => s.split(/\r?\n/).filter((x) => x.trim()).length;
  return { services: count(svcs), volumes: count(vols), plan: dryRunPlan(dry, members) };
}

/** Save a compose file: refused when it changed on the server since it was read; the old one kept as .bak. */
async function saveYaml(ctx, t, text) {
  const now = String(await ctx.ssh(`head -c 524288 -- ${sh(t.file)} 2>&1`));
  if (now !== t.base) throw new Error('The file changed on the server since you opened it: read it again (↻) before saving.');
  await ctx.ssh(`cp -p -- ${sh(t.file)} ${sh(`${t.file}.bak`)} && printf %s ${sh(b64(text))} | base64 -d > ${sh(t.file)}`).catch((e) => {
    throw new Error(/Permission denied/i.test(String(e.message)) ? `FilePilot may not write ${t.file} (permission denied): change its owner, or edit it with sudo in the terminal.` : explain(e).text);
  });
  t.base = text;
  t.yaml = text;
}

// ── plugins/docker/src/storage.js ─────────────────────────────────────────────

// Images, volumes and networks; the disk and clean-up.

async function drawStorage(ctx, ws, t, o) {
  const s = await storage(ctx);
  const seg = (id, label) => btn(`seg:${id}`, label, `aria-selected="${t.seg === id}" role="tab"`);
  const bar = `<div class="dk-storebar"><div class="dk-seg" role="tablist">${seg('images', `Images · ${s.images.length}`)}${seg('volumes', `Volumes · ${s.volumes.length}`)}${seg('networks', `Networks · ${s.networks.length}`)}</div><span style="flex:1"></span>
    ${t.seg === 'images' ? `<input name="pullRef" value="${esc(t.pullRef)}" placeholder="Pull an image, e.g. postgres:17 or ghcr.io/owner/app:1.2" aria-label="Image to pull" data-submit="pull" class="dk-mono">${btn('pull', `${SVG.pull} Pull`, 'class="primary"')}` : ''}
    ${t.seg === 'networks' ? `<input name="netName" placeholder="New network name" aria-label="New network name" data-submit="net-add" style="width:220px">${btn('net-add', `${SVG.plus} Make it`)}` : ''}</div>`;
  let table = '';
  if (t.seg === 'images') {
    const biggest = Math.max(1, ...s.images.map((m) => m.size));
    const usedBy = (m) => {
      const ref = `${m.repo}:${m.tag}`;
      return o.list.filter((c) => {
        const im = c.image.includes(':') || c.image.includes('@') ? c.image : `${c.image}:latest`;
        return im === ref || c.image === m.id.slice(0, 12) || c.image === `sha256:${m.id}` || (m.repo !== '<none>' && c.image === m.repo && m.tag === 'latest');
      });
    };
    const rows = s.images
      .sort((a, b) => b.size - a.size)
      .map((m) => {
        const users = usedBy(m);
        const ref = m.repo === '<none>' ? m.id.slice(0, 12) : `${m.repo}:${m.tag}`;
        const inUse = m.uses > 0 || users.length > 0;
        return `<tr data-filter-item="img" data-filter-text="${esc(`${ref} ${users.map((c) => c.name).join(' ')}`)}"><td><div class="two"><b style="font-weight:600">${esc(m.repo)}<span style="color:var(--fp-muted);font-weight:400">:${esc(m.tag)}</span></b><small class="dk-mono">${esc(m.id.slice(0, 12))}</small></div></td>
          <td><div class="dk-uses">${users.map((c) => `<span>${esc(c.name)}</span>`).join('') || (m.uses ? `<span>${plural(m.uses, 'container')}</span>` : '<small style="color:var(--fp-muted)">nothing</small>')}</div></td>
          <td><div class="dk-sizebar"><span class="dk-track"><i style="width:${Math.max(2, Math.round((m.size / biggest) * 100))}%"></i></span><code>${esc(human(m.size))}</code></div></td><td style="color:var(--fp-muted)">${esc(m.made)}</td>
          <td class="acts">${m.repo !== '<none>' ? btn(`run-image:${ref}`, 'Run…') : ''}${inUse ? btn('noop', 'Remove', 'disabled title="A container uses it: remove the container first"') : btn(`img-rm:${m.id}`, 'Remove', `class="danger" data-confirm="Remove the image ${esc(ref)}? It is downloaded again when needed." data-confirm-label="Remove"`)}</td></tr>`;
      })
      .join('');
    table = `<section class="dk-sec"><div class="dk-tw"><table class="dk-t nwall"><thead><tr><th>Image</th><th>Used by</th><th style="width:190px">Size</th><th>Made</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5" style="color:var(--fp-muted)">No images.</td></tr>'}</tbody></table></div><div class="dk-foot">An image a container uses can’t be removed: remove the container first.</div></section>`;
  } else if (t.seg === 'volumes') {
    const rows = s.volumes
      .sort((a, b) => b.size - a.size)
      .map((v) => {
        const users = o.list.filter((c) => c.mounts.includes(v.name));
        return `<tr><td><div class="two"><b class="dk-mono" style="font-weight:600">${esc(v.name.length > 40 ? v.name.slice(0, 12) + '…' : v.name)}</b><small>${esc(v.project ? `Compose project ${v.project}` : v.name.length > 40 ? 'unnamed' : v.driver)}</small></div></td><td><div class="dk-uses">${users.map((c) => `<span>${esc(c.name)}</span>`).join('') || (v.links ? `<span>${plural(v.links, 'container')}</span>` : '<small style="color:var(--fp-muted)">nothing</small>')}</div></td><td class="r"><code>${esc(human(v.size))}</code></td>
          <td class="acts">${btn(`vol-open:${v.name}`, 'Open', 'title="Its folder on the server, in the file pane (often needs root to read)"')}${v.links || users.length ? btn('noop', 'Remove', 'disabled title="A container uses it"') : btn(`vol-rm:${v.name}`, 'Remove', `class="danger" data-confirm="Remove the volume ${esc(v.name)} and the data in it? This cannot be undone." data-confirm-label="Remove"`)}</td></tr>`;
      })
      .join('');
    table = `<section class="dk-sec"><div class="dk-tw"><table class="dk-t"><thead><tr><th>Volume</th><th>Used by</th><th class="r">Size</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4" style="color:var(--fp-muted)">No volumes.</td></tr>'}</tbody></table></div><div class="dk-foot">Volumes keep containers’ data when they are made again. Removing one loses its data for good.</div></section>`;
  } else {
    const builtIn = ['bridge', 'host', 'none'];
    const rows = s.networks
      .map((n) => `<tr><td><div class="two"><b style="font-weight:600">${esc(n.name)}</b><small>${esc([n.driver, n.scope, n.internal ? 'internal' : ''].filter(Boolean).join(' · '))}</small></div></td><td><code>${esc(n.subnet || '—')}</code></td><td><div class="dk-uses">${n.members.map((m) => `<span title="${esc(m.ip)}">${esc(m.name)}</span>`).join('') || '<small style="color:var(--fp-muted)">nothing</small>'}</div></td>
        <td class="acts">${builtIn.includes(n.name) ? '<small style="color:var(--fp-muted)">Docker’s own</small>' : n.members.length ? btn('noop', 'Remove', 'disabled title="Containers are on it"') : btn(`net-rm:${n.name}`, 'Remove', `class="danger" data-confirm="Remove the network ${esc(n.name)}?" data-confirm-label="Remove"`)}</td></tr>`)
      .join('');
    table = `<section class="dk-sec"><div class="dk-tw"><table class="dk-t"><thead><tr><th>Network</th><th>Addresses</th><th>Containers on it</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><div class="dk-foot">Containers on the same network reach each other by name.</div></section>`;
  }
  const df = s.df;
  const total = Object.values(df).reduce((a, d) => a + d.size, 0);
  const disk = [
    ['Images', df.Images, df.Images ? (df.Images.free ? `${human(df.Images.free)} no container uses` : 'all in use') : ''],
    ['Volumes', df['Local Volumes'], s.volumes.length ? s.volumes.slice(0, 2).map((v) => `${v.name.length > 30 ? 'unnamed' : v.name} ${human(v.size)}`).join(', ') : 'none'],
    ['Containers', df.Containers, df.Containers ? (df.Containers.free ? `${human(df.Containers.free)} in stopped ones` : 'what running ones wrote') : ''],
    ['Build cache', df['Build Cache'], df['Build Cache'] && df['Build Cache'].size ? 'kept to build faster' : 'nothing built here'],
  ]
    .map(([what, d, note]) => {
      const size = d ? d.size : 0;
      return `<div><div style="display:flex"><span style="flex:1">${what}</span><b>${esc(human(size))}</b></div><span class="dk-track thin" style="margin:4px 0 3px"><i style="width:${total ? Math.max(size ? 1 : 0, Math.round((size / total) * 100)) : 0}%"></i></span><span style="color:var(--fp-muted)">${esc(note)}</span></div>`;
    })
    .join('');
  const stoppedList = o.list.filter((c) => ['exited', 'created', 'dead'].includes(c.state));
  const dangling = s.images.filter((m) => m.repo === '<none>' && !m.uses);
  const clean = [
    ['containers', 'Stopped containers', stoppedList.length ? `${stoppedList.map((c) => c.name).slice(0, 4).join(', ')}${stoppedList.length > 4 ? '…' : ''} · their volumes stay` : 'none now', df.Containers ? df.Containers.free : 0, stoppedList.length, false],
    ['images', 'Leftover image layers', dangling.length ? `${plural(dangling.length, 'untagged image')}, left by updates` : 'none now', dangling.reduce((a, m) => a + m.size, 0), dangling.length, false],
    ['images-all', 'Images no container uses', 'downloaded again when needed', df.Images ? df.Images.free : 0, df.Images ? df.Images.count - df.Images.active : 0, false],
    ['builder', 'Build cache', 'what docker build kept', df['Build Cache'] ? df['Build Cache'].free : 0, s.cache, false],
    ['volumes', 'Volumes no container uses', 'their data is gone for good', df['Local Volumes'] ? df['Local Volumes'].free : 0, s.volumes.filter((v) => !v.links).length, true],
  ]
    .map(([id, title, text, bytes, count, danger]) => `<div class="dk-li"><div><b style="font-weight:600">${title}</b><span style="color:var(--fp-muted);font-size:12px">${esc(text)}</span></div>${count ? btn(`prune:${id}`, `Free ${human(bytes)}`, `${danger ? 'class="danger" ' : ''}data-confirm="${esc(`Remove the ${title.toLowerCase()}? ${text.charAt(0).toUpperCase() + text.slice(1)}.`)}" data-confirm-label="Remove"`) : btn('noop', `Free ${human(bytes)}`, 'disabled')}</div>`)
    .join('');
  const aside = `<aside class="dk-aside wide" style="overflow:visible"><section class="dk-sec"><div class="dk-sh"><span class="grow">Disk</span><span style="font-size:12px;font-weight:500">${esc(human(total))} in all</span></div><div class="dk-pad" style="gap:12px">${disk}</div></section><section class="dk-sec"><div class="dk-sh">Clean up</div>${clean}</section></aside>`;
  return `${bar}<div class="dk-store">${table}${aside}</div>`;
}

// ── plugins/docker/src/activity.js ────────────────────────────────────────────

// What happened on the server: a container's name opens its tab (an image's is only said).

async function drawActivity(ctx, ws, t) {
  const since = { '1h': '1h', '6h': '6h', '24h': '24h', '7d': '168h' }[t.since] || '1h';
  const out = await docker(ctx, `events --since ${since} --until "$(date +%s)" ${EVENT_FILTER} --format '{{json .}}' 2>/dev/null | tail -n 2000`);
  const list = jsonLines(out).map(describeEvent).sort((a, b) => b.at - a.at);
  const sel = `<select name="since" data-action="since" aria-label="Since" style="width:auto">${[
    ['1h', 'Last hour'],
    ['6h', 'Last 6 hours'],
    ['24h', 'Last day'],
    ['7d', 'Last week'],
  ]
    .map(([v, l]) => `<option value="${v}" ${v === t.since ? 'selected' : ''}>${l}</option>`)
    .join('')}</select>`;
  return `<div class="dk-scroll"><div class="dk-hero"><div><div class="dk-eyebrow">Activity</div><h1>What happened on ${esc(ctx.connection.name)}</h1><span>Containers started, stopped, made, removed; images pulled and removed; health checks that changed. ${plural(list.length, 'event')}.</span></div>${sel}${btn('refresh', `${SVG.refresh} Read again`)}</div>
    <input type="search" placeholder="Find, e.g. a container’s name" data-filter="ev" aria-label="Find in what happened">
    <section class="dk-sec">${list.map((e) => `<div class="dk-ev" data-filter-item="ev"><time class="long">${esc(clock(e.at, false))}</time>${toneDot(e.tone)}<span>${e.kind === 'image' ? `<b>${esc(e.who)}</b>` : btn(`open:${e.who}`, esc(e.who), 'class="dk-link" style="color:var(--fp-text)"')} ${esc(e.what)}</span></div>`).join('') || '<div class="dk-empty">Nothing happened then.</div>'}<div class="dk-empty" data-filter-empty="ev">Nothing like that.</div></section></div>`;
}

// ── plugins/docker/src/tab.js ─────────────────────────────────────────────────

// The tab: its bar of tabs, and drawing the one that is open.

async function renderTab(ctx) {
  if (!ctx || !ctx.connection) return `${STYLE}<div class="fp-fill"><div class="dk-scroll">${noSsh()}</div></div>`;
  const ws = wsOf(ctx);
  // Drawn again for another tab's Following, or while a button works: as it was.
  if (ws.lastDraw && (ws.busy || (Date.now() - tickAt < 1500 && !following(ws)))) return ws.lastDraw;
  if (!ws.restored) await restoreWs(ws);
  const go = pending.get(ws.key);
  if (go) {
    pending.delete(ws.key);
    applyGo(ws, go);
  }
  const tick = Date.now() - tickAt < 1500;
  const o = await snapshot(ctx, tick ? 10000 : KEEP_MS);
  const server = ctx.connection.name;
  const prod = !!ctx.connection.production;
  if (o.problem) {
    const about = o.about || {};
    const drawn = `${STYLE}<div class="fp-fill"><div class="dk-scroll"><div class="dk-hero"><div><div class="dk-eyebrow">Docker on</div><h1>${esc(server)}</h1></div></div><div class="dk-states">${problemCard(o.problem, server, about.user)}</div></div></div>`;
    ws.lastDraw = drawn;
    return drawn;
  }
  const t = tabOf(ws, ws.active);
  if (!t) ws.active = 'overview';
  let main = '';
  let code;
  try {
    if (!t) main = await drawOverview(ctx, ws, o);
    else if (t.kind === 'container') main = await drawContainer(ctx, ws, t, o);
    else if (t.kind === 'project') ({ main, code } = await drawProject(ctx, ws, t, o));
    else if (t.kind === 'storage') main = await drawStorage(ctx, ws, t, o);
    else if (t.kind === 'run') main = await drawRun(ctx, ws, o);
    else if (t.kind === 'activity') main = await drawActivity(ctx, ws, t);
  } catch (err) {
    main = `<div class="dk-scroll"><div class="dk-states">${problemCard(explain(err), server, (o.about || {}).user)}</div></div>`;
  }
  const tabs = drawTabs(ws, o);
  let html = `${STYLE}<div class="fp-fill"><div class="dk"><div class="dk-main">${tabs}${ws.note ? `<div class="dk-note">${notice(ws.note)}</div>` : ''}<div class="dk-body">${main}</div></div></div></div>`;
  if (prod) html = guardProduction(html);
  const drawn = code ? { html, code } : html;
  ws.lastDraw = drawn;
  await saveWs(ws);
  keepFollowing();
  // The Docker panel marks what is open in front.
  if (ws.sideActive !== ws.active) {
    ws.sideActive = ws.active;
    FilePilotAPI.refreshPanel('containers');
  }
  return drawn;
}

/** Where the side panel sent the tab: a container, a project, a tool. */
function applyGo(ws, go) {
  if (go.startsWith('run:')) {
    ws.run = freshRun();
    ws.run.image = go.slice(4);
    openTab(ws, 'run');
  } else if (go === 'cleanup' || go === 'images' || go === 'volumes') {
    const t = openTab(ws, 'storage');
    t.seg = go === 'volumes' ? 'volumes' : 'images';
  } else if (go === 'activity') openTab(ws, 'activity');
  else if (go === 'overview') ws.active = 'overview';
  else openTab(ws, go);
}

function drawTabs(ws, o) {
  const one = (id, label, mark, closable = true) =>
    `<div class="dk-tab${ws.active === id ? ' on' : ''}${closable ? '' : ' solo'}"><button role="tab" aria-selected="${ws.active === id}" data-action="tab:${esc(id)}" title="${esc(label)}">${mark}<span>${esc(label)}</span></button>${closable ? btn(`close:${id}`, '×', `class="dk-x" aria-label="Close ${esc(label)}"`) : ''}</div>`;
  const marks = ws.tabs.map((t) => {
    if (t.kind === 'container') {
      const c = o.list.find((x) => x.name === t.name);
      return one(t.id, t.name, toneDot(c ? toneOf(c) : 'off'));
    }
    if (t.kind === 'project') return one(t.id, t.name, SVG.layers(13));
    if (t.kind === 'storage') return one(t.id, { images: 'Images', volumes: 'Volumes', networks: 'Networks' }[t.seg] || 'Images', SVG.disk);
    if (t.kind === 'run') return one(t.id, 'Run a container', SVG.plus);
    return one(t.id, 'Activity', SVG.clock);
  });
  // The tools, for when the Docker panel beside the files is closed.
  const tools = `<div class="dk-tabtools">${btn('tool:images', `${SVG.disk}<span>Images and disk</span>`, 'class="dk-tt" title="Images, volumes, networks, disk use and clean-up"')}${btn('tool:activity', `${SVG.clock}<span>Activity</span>`, 'class="dk-tt" title="What happened"')}${btn('tool:run', `${SVG.plus}<span>Run</span>`, 'class="dk-tt" title="Run a container"')}</div>`;
  return `<div class="dk-tabs" role="tablist" aria-label="Open containers and tools">${one('overview', 'Overview', '', false)}${marks.join('')}${tools}</div>`;
}

/** Buttons of the tab that only change what it shows: no need to read the server again. */
const LOOKS = /^(tab:|close:|open:|open-details:|open-project:|tool:|view:|seg:|follow$|level:|tail$|show-env:|hide-env:|collapse:|since$|run-(add|rm|envpath|envfile-x|reset|check|image|like)|yfile$|noop$|files:|folder:|vol-open:)/;

FilePilotAPI.registerPanel('docker', {
  title: 'Docker',
  icon: 'Container',
  render: renderTab,
  async onAction(action, values, ctx) {
    if (!ctx || !ctx.connection) return true;
    const ws = wsOf(ctx);
    ws.note = null;
    ws.busy = true;
    try {
      return await tabAction(action, values, ctx, ws);
    } catch (err) {
      ws.note = { kind: 'error', text: explain(err).text };
      return true;
    } finally {
      ws.busy = false;
      ws.lastDraw = null;
    }
  },
});

// ── plugins/docker/src/connection.js ──────────────────────────────────────────

// A container's files, in FilePilot's file pane: the docker-container connection.

/**
 * Open the files of a container ("name" or "name:/folder") in a file tab of FilePilot (0.9.1 and later):
 * a connection of this plugin's own, through the server, that lists and changes them with docker exec.
 * What it says when it can't, or null.
 */
async function openFiles(ctx, arg) {
  const at = arg.indexOf(':');
  const name = checkName(at < 0 ? arg : arg.slice(0, at));
  const path = at < 0 ? '' : arg.slice(at + 1);
  if (typeof ctx.openConnection !== 'function') return { kind: 'warn', text: `Browsing ${name}'s files in the file pane needs FilePilot 0.9.1 or later. Meanwhile: Open a shell.` };
  try {
    await ctx.openConnection({ title: `${name} · container`, options: { container: name, server: serverKey(ctx), serverName: ctx.connection.name }, path: path && path.startsWith('/') ? path : undefined });
    return null;
  } catch (err) {
    return { kind: 'error', text: explain(err).text };
  }
}

const READ_CHUNK = 2 * 1024 * 1024;
const WRITE_CHUNK = 60 * 1024;
/** One shell script for listing a folder in any container with sh (busybox or not): one line a file. */
const LIST_SCRIPT =
  'cd -- "$1" 2>/dev/null || { echo __FP_NODIR__; exit 0; }; for f in .* *; do case "$f" in .|..) continue;; esac; [ -e "$f" ] || [ -L "$f" ] || continue; if [ -d "$f" ]; then t=d; elif [ -L "$f" ]; then t=l; else t=f; fi; printf "%s|" "$t"; stat -c "%s|%Y|%A|%U|%G|%n" -- "$f" 2>/dev/null || echo "0|0|?|?|?|$f"; done';
const STAT_SCRIPT =
  'f=$1; if [ -d "$f" ]; then t=d; elif [ -L "$f" ]; then t=l; elif [ -e "$f" ]; then t=f; else echo __FP_NONE__; exit 0; fi; printf "%s|" "$t"; stat -c "%s|%Y|%A|%U|%G|%n" -- "$f"';

/** What went wrong in a container, in words. */
function containerError(name, err) {
  const text = String((err && err.message) || err).replace(/^Command failed:\s*/, '');
  if (/is not running|is paused/i.test(text)) return new Error(`${name} is not running: start it to see its files.`);
  if (/No such container/i.test(text)) return new Error(`There is no container ${name} anymore.`);
  if (/executable file not found|no such file or directory: unknown|"sh"/i.test(text) && /exec/i.test(text)) return new Error(`${name} has no shell (sh) inside, so FilePilot can't reach its files. Its folders on the server can still be opened.`);
  return new Error(explain(text).text);
}

/** A path in the container, checked: absolute, no NUL. */
function cpath(p) {
  const s = String(p || '/');
  if (!s.startsWith('/') || s.includes('\0') || s.includes('\n')) throw new Error(`Not a path in the container: ${s}`);
  return s;
}

FilePilotAPI.registerProtocol('docker-container', {
  async open(config, conn) {
    const o = (config && config.options) || {};
    const name = checkName(o.container);
    const run = { ssh: (c) => conn.ssh(c), connection: { id: o.server || null, name: o.serverName || 'server', production: false } };
    // Docker in the container: as root, so every file can be read and changed (as on the server with sudo).
    const inC = (script, args) => (d) => `${d} exec -u 0 ${sh(name)} sh -c ${sh(script)} sh ${args.map(sh).join(' ')}`;
    const exec = async (script, args) => {
      try {
        return String(await docker(run, inC(script, args)));
      } catch (err) {
        throw containerError(name, err);
      }
    };
    // What survives the container being made again: its volumes and server folders.
    let kept = [];
    try {
      const i = (jsonValue(await docker(run, `inspect ${sh(name)}`)) || [])[0];
      if (!i) throw new Error(`There is no container ${name}`);
      if (!(i.State && i.State.Running)) throw new Error(`${name} is not running: start it to see its files.`);
      kept = mountsOf([i]).map((m) => (m.type === 'volume' ? `${m.destination} (the volume ${m.name})` : m.type === 'bind' ? `${m.destination} (${m.source} on the server)` : m.destination));
    } catch (err) {
      throw containerError(name, err);
    }
    const list = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
    return {
      capabilities: { can_resume: false, can_append: false, can_random_write: false, atomic_upload: true, can_presign: false, can_rename: true, can_chmod: false, can_symlink: false, can_set_modified: false, can_server_side_copy: false, max_parallel: 2 },
      banner: {
        text: `You are inside the running container ${name}. Changes apply at once. ${kept.length ? `Only ${list(kept)} ${kept.length === 1 ? 'is' : 'are'} kept when the container is made again;` : 'Nothing here is kept when the container is made again:'} other changes belong in its image or compose.yaml.`,
        tone: 'warn',
        actions: [{ id: 'restart', label: `Restart ${name}`, confirm: `Restart ${name}? It stops and starts again, e.g. to read a changed configuration.` }],
      },
      async listDir(path) {
        const dir = cpath(path);
        const out = await exec(LIST_SCRIPT, [dir]);
        if (out.includes('__FP_NODIR__')) throw new Error(`No folder ${dir} in ${name}`);
        return parseEntries(out, dir);
      },
      async stat(path) {
        const p = cpath(path);
        const out = await exec(STAT_SCRIPT, [p]);
        if (out.includes('__FP_NONE__')) throw new Error(`Not found: ${p}`);
        const f = (out.split(/\r?\n/).find((l) => /^[dlf]\|/.test(l)) || '').split('|');
        if (f.length < 7) throw new Error(`Could not read ${p}`);
        return { name: p === '/' ? '/' : p.split('/').filter(Boolean).pop(), path: p, entry_type: f[0] === 'd' ? 'directory' : f[0] === 'l' ? 'symlink' : 'file', size: f[0] === 'd' ? null : Number(f[1]), modified: Number(f[2]) ? new Date(Number(f[2]) * 1000).toISOString() : null, permissions: f[3].length === 10 ? f[3].slice(1) : f[3], owner: f[4], group: f[5] };
      },
      async readFile(path, offset, onChunk, onEnd, onError) {
        try {
          const p = cpath(path);
          let at = Number(offset) || 0;
          for (;;) {
            // Through a file on the server: a failure is the command's (not mixed into the data).
            const out = await docker(run, (d) => `f=$(mktemp) || exit 1; ${inC('[ -f "$1" ] || { echo "No file $1" >&2; exit 1; }; tail -c +"$2" -- "$1" | head -c "$3"', [p, String(at + 1), String(READ_CHUNK)])(d)} > "$f"; r=$?; [ $r -eq 0 ] && base64 < "$f" | tr -d '\\n'; rm -f "$f"; exit $r`).catch((err) => {
              throw containerError(name, err);
            });
            const bytes = fromB64(String(out).trim());
            if (bytes.length) await onChunk(bytes);
            at += bytes.length;
            if (bytes.length < READ_CHUNK) break;
          }
          onEnd();
        } catch (err) {
          onError(err);
        }
      },
      async writeFileStart(path, offset) {
        const p = cpath(path);
        if (Number(offset)) throw new Error('A container file is written whole');
        // Kept in a file of its own on the server until the end, then put in place (its owner and rights stay).
        const tmp = String(await conn.ssh('umask 077; mktemp')).trim();
        if (!/^\/[\w./-]+$/.test(tmp)) throw new Error('Could not make a temporary file on the server');
        return {
          async writeChunk(data) {
            const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
            for (let i = 0; i < bytes.length; i += WRITE_CHUNK) await conn.ssh(`printf %s ${sh(bytesB64(bytes.subarray(i, i + WRITE_CHUNK)))} | base64 -d >> ${sh(tmp)}`);
          },
          async writeEnd() {
            await docker(run, (d) => `${d} exec -i -u 0 ${sh(name)} sh -c 'cat > "$1"' sh ${sh(p)} < ${sh(tmp)}; r=$?; rm -f ${sh(tmp)}; exit $r`).catch((err) => {
              conn.ssh(`rm -f ${sh(tmp)}`).catch(() => {});
              throw containerError(name, err);
            });
          },
        };
      },
      async mkdir(path, recursive) {
        await exec(recursive ? 'mkdir -p -- "$1"' : 'mkdir -- "$1"', [cpath(path)]);
      },
      async rmdir(path, recursive) {
        const p = cpath(path);
        if (p.replace(/\/+$/, '') === '') throw new Error('The whole container is not removed');
        await exec(recursive ? 'rm -rf -- "$1"' : 'rmdir -- "$1"', [p]);
      },
      async deleteFile(path) {
        await exec('rm -f -- "$1"', [cpath(path)]);
      },
      async rename(from, to) {
        await exec('mv -- "$1" "$2"', [cpath(from), cpath(to)]);
      },
      async onAction(id) {
        if (id !== 'restart') return null;
        await docker(run, `restart ${sh(name)}`).catch((err) => {
          throw containerError(name, err);
        });
        return `${name} restarted.`;
      },
    };
  },
});

// ── plugins/docker/src/actions.js ─────────────────────────────────────────────

// What the buttons do: container and project actions, and the tab's own.

/** Container and project buttons, wherever they are. Returns what to say. */
async function act(action, ctx) {
  const i = action.indexOf(':');
  const verb = i < 0 ? action : action.slice(0, i);
  const arg = i < 0 ? '' : action.slice(i + 1);
  try {
    if (['start', 'stop', 'restart', 'pause', 'unpause', 'kill'].includes(verb)) {
      const name = checkName(arg);
      await docker(ctx, `${verb} ${sh(name)}`);
      return { kind: 'ok', text: `${name}: ${{ start: 'started', stop: 'stopped', restart: 'restarted', pause: 'paused', unpause: 'resumed', kill: 'killed' }[verb]}.` };
    }
    if (verb === 'remove') {
      const name = checkName(arg);
      await docker(ctx, (d) => `{ ${d} stop ${sh(name)} >/dev/null 2>&1 || true; } && ${d} rm ${sh(name)}`);
      return { kind: 'ok', text: `${name} removed.` };
    }
    if (verb === 'shell') {
      const n = checkName(arg);
      const sudo = useSudo.get(serverKey(ctx)) === true || (await FilePilotAPI.getSetting('sudo')) === 'always';
      await ctx.terminal(`${sudo ? 'sudo ' : ''}docker exec -it ${sh(n)} sh -c 'command -v bash >/dev/null && exec bash || exec sh'`, { title: `${n} (shell)` });
      return null;
    }
    if (verb === 'svc-restart') {
      const [pn, svc] = arg.split('/');
      const p = ((await projects(ctx)) || []).find((x) => x.name === pn);
      if (!p) throw new Error(`No Compose project ${pn} here`);
      checkName(svc, 'service');
      await docker(ctx, composeCmd(p, `restart ${sh(svc)}`).replace(/^docker /, ''));
      return { kind: 'ok', text: `${pn} / ${svc}: restarted.` };
    }
    if (verb.startsWith('p-')) {
      const list = (await projects(ctx)) || [];
      const p = list.find((x) => x.name === arg);
      if (!p) throw new Error(`No Compose project ${arg} here`);
      const cmd = { 'p-up': 'up -d', 'p-down': 'down', 'p-restart': 'restart', 'p-stop': 'stop', 'p-pull': 'pull --quiet' }[verb];
      if (verb === 'p-update') {
        await docker(ctx, composeCmd(p, 'pull --quiet').replace(/^docker /, ''));
        await docker(ctx, composeCmd(p, 'up -d --remove-orphans').replace(/^docker /, ''));
        return { kind: 'ok', text: `${p.name}: images pulled, containers up to date.` };
      }
      if (!cmd) throw new Error(`Unknown action ${verb}`);
      await docker(ctx, composeCmd(p, cmd).replace(/^docker /, ''));
      return { kind: 'ok', text: `${p.name}: ${{ 'p-up': 'up', 'p-down': 'down: its containers are removed', 'p-restart': 'restarted', 'p-stop': 'stopped', 'p-pull': 'images pulled' }[verb]}.` };
    }
    if (verb === 'term') {
      const about = (aboutKept.get(serverKey(ctx)) || {}).value || {};
      const cmd = { install: 'curl -fsSL https://get.docker.com | sudo sh', group: `sudo usermod -aG docker ${about.user && NAME.test(about.user) ? about.user : '$USER'}`, start: 'sudo systemctl start docker' }[arg];
      if (!cmd) throw new Error('Unknown command');
      await ctx.terminal(cmd, { title: 'Docker' });
      return { kind: 'ok', text: 'In the terminal: when it is done, Read again.' };
    }
    throw new Error(`Unknown action ${action}`);
  } catch (err) {
    return { kind: 'error', text: explain(err).text };
  }
}

async function tabAction(action, values, ctx, ws) {
  if (!LOOKS.test(action)) forget(ctx);
  const t = tabOf(ws, ws.active);
  if (t && t.kind === 'run' && ws.run) readRun(ws.run, values);
  if (t && t.kind === 'project' && typeof values.yaml === 'string') t.yaml = values.yaml;
  if (t && t.kind === 'storage' && typeof values.pullRef === 'string') t.pullRef = values.pullRef.trim();
  const i = action.indexOf(':');
  const verb = i < 0 ? action : action.slice(0, i);
  const arg = i < 0 ? '' : action.slice(i + 1);

  if (action === 'refresh') {
    aboutKept.delete(ws.key);
    if (t && t.kind === 'project') t.said = null;
    return true;
  }
  if (action === 'noop') return false;
  if (verb === 'tab') {
    ws.active = arg === 'overview' || tabOf(ws, arg) ? arg : 'overview';
    return true;
  }
  if (verb === 'close') {
    closeTab(ws, arg);
    return true;
  }
  if (verb === 'open') {
    openTab(ws, `c:${checkName(arg)}`);
    return true;
  }
  if (verb === 'open-details') {
    openTab(ws, `c:${checkName(arg)}`).view = 'details';
    return true;
  }
  if (verb === 'open-project') {
    openTab(ws, `p:${arg}`);
    return true;
  }
  if (verb === 'collapse') {
    ws.collapsed[arg] = !ws.collapsed[arg];
    return true;
  }
  if (verb === 'tool') {
    if (arg === 'run') {
      if (!ws.run) ws.run = freshRun();
      openTab(ws, 'run');
    } else if (arg === 'activity') openTab(ws, 'activity');
    else openTab(ws, 'storage').seg = ['volumes', 'networks'].includes(arg) ? arg : 'images';
    return true;
  }
  if (verb === 'term') {
    ws.note = await act(action, ctx);
    return true;
  }
  if (verb === 'files') {
    const said = await openFiles(ctx, arg);
    if (!said) return false;
    ws.note = said;
    return true;
  }
  if (verb === 'folder') {
    await ctx.openFolder(arg).catch((e) => {
      throw new Error(`${arg} could not be opened${/denied/i.test(String(e.message)) ? ': Docker’s folders often need root to read. Open it with sudo in the terminal.' : `: ${e.message || e}`}`);
    });
    return false;
  }
  if (verb === 'run-image' || verb === 'run-like') {
    ws.run = freshRun();
    if (verb === 'run-image') ws.run.image = arg;
    else {
      const c = ((await snapshot(ctx)).list || []).find((x) => x.name === arg);
      ws.run.image = c ? c.image : '';
    }
    openTab(ws, 'run');
    return true;
  }

  // A container's tab.
  if (t && t.kind === 'container') {
    if (verb === 'view') {
      t.view = VIEWS.includes(arg) ? arg : 'log';
      return true;
    }
    if (action === 'follow') {
      t.follow = !t.follow;
      return true;
    }
    if (verb === 'level') {
      t.level = ['warn', 'error', 'http'].includes(arg) ? arg : 'all';
      return true;
    }
    if (action === 'tail') {
      t.tail = [100, 300, 1000, 5000].includes(Number(values.tail)) ? Number(values.tail) : 300;
      return true;
    }
    if (verb === 'show-env') {
      t.shown.add(arg);
      return true;
    }
    if (verb === 'hide-env') {
      t.shown.delete(arg);
      return true;
    }
    if (action === 'settings-save') {
      await saveSettings(ctx, ws, t, values);
      return true;
    }
  }

  // A Compose project's tab.
  if (t && t.kind === 'project') {
    const p = ((await snapshot(ctx)).projects || []).find((x) => x.name === t.name);
    if (action === 'follow') {
      t.follow = !t.follow;
      return true;
    }
    if (action === 'yfile') {
      if (p && p.files.includes(String(values.yfile))) {
        t.file = String(values.yfile);
        t.yaml = null;
        t.said = null;
      }
      return true;
    }
    if (action === 'yaml-reload') {
      t.yaml = null;
      t.said = null;
      return true;
    }
    if (['yaml-check', 'yaml-save', 'yaml-apply'].includes(action)) {
      if (!p || !t.file) throw new Error('That project is not here anymore');
      const text = String(t.yaml ?? '');
      try {
        const r = await checkYaml(ctx, p, t.file, text, ((await snapshot(ctx)).list || []).filter((c) => c.project === p.name));
        const read = `Docker read it: ${plural(r.services, 'service')}${r.volumes ? `, ${plural(r.volumes, 'volume')}` : ''}.`;
        if (action === 'yaml-check') t.said = { kind: 'ok', text: r.plan ? `${read} ${r.plan}` : read };
        else {
          await saveYaml(ctx, t, text);
          t.said = { kind: 'ok', text: `${read} Saved; the old file is kept as ${t.file.split('/').pop()}.bak.` };
          if (action === 'yaml-apply') {
            await docker(ctx, composeCmd(p, 'up -d --remove-orphans').replace(/^docker /, ''));
            t.said = { kind: 'ok', text: `${read} Saved and applied: what changed was made again (the old file is kept as ${t.file.split('/').pop()}.bak).` };
          }
        }
      } catch (err) {
        t.said = { kind: 'error', text: explain(err).text.split('\n').slice(0, 3).join(' ') };
      }
      return true;
    }
  }

  // The Images tab.
  if (verb === 'seg' && t && t.kind === 'storage') {
    t.seg = ['images', 'volumes', 'networks'].includes(arg) ? arg : 'images';
    return true;
  }
  if (action === 'pull') {
    const ref = t && t.kind === 'storage' ? t.pullRef : '';
    if (!/^[a-z0-9][\w./:@-]*$/i.test(ref)) throw new Error('Write an image, e.g. nginx:latest or ghcr.io/owner/app:1.2');
    await docker(ctx, `pull --quiet ${sh(ref)}`);
    ws.note = { kind: 'ok', text: `Pulled ${ref}.` };
    t.pullRef = '';
    return true;
  }
  if (verb === 'img-rm') {
    if (!/^(sha256:)?[0-9a-f]{12,64}$/.test(arg)) throw new Error('Not an image id');
    await docker(ctx, `image rm ${sh(arg)}`);
    ws.note = { kind: 'ok', text: 'Image removed.' };
    return true;
  }
  if (verb === 'vol-rm') {
    const name = checkName(arg, 'volume');
    await docker(ctx, `volume rm ${sh(name)}`);
    ws.note = { kind: 'ok', text: `Volume ${name} removed.` };
    return true;
  }
  if (verb === 'vol-open') {
    const name = checkName(arg, 'volume');
    const info = jsonValue(await docker(ctx, `volume inspect ${sh(name)}`));
    const where = Array.isArray(info) && info[0] && info[0].Mountpoint;
    if (!where) throw new Error('Docker did not say where this volume is');
    await ctx.openFolder(String(where)).catch(() => {
      throw new Error(`${where} could not be opened: Docker's folders often need root to read. Open it with sudo in the terminal.`);
    });
    return false;
  }
  if (action === 'net-add') {
    const name = checkName(String(values.netName || ''), 'network');
    await docker(ctx, `network create ${sh(name)}`);
    ws.note = { kind: 'ok', text: `Network ${name} made: containers on it reach each other by name.` };
    return true;
  }
  if (verb === 'net-rm') {
    const name = checkName(arg, 'network');
    await docker(ctx, `network rm ${sh(name)}`);
    ws.note = { kind: 'ok', text: `Network ${name} removed.` };
    return true;
  }
  if (verb === 'prune') {
    const cmd = { containers: 'container prune -f', images: 'image prune -f', 'images-all': 'image prune -a -f', builder: 'builder prune -f', volumes: 'volume prune -a -f' }[arg];
    if (!cmd) throw new Error('Unknown clean-up');
    // Docker before 23 has no -a for volumes (it then removes every unused one anyway).
    const out = await docker(ctx, (d) => (arg === 'volumes' ? `${d} ${cmd} 2>/dev/null || ${d} volume prune -f` : `${d} ${cmd}`));
    const freed = String(out).match(/Total reclaimed space:\s*(.+)/i);
    ws.note = { kind: 'ok', text: `Done${freed ? `: ${freed[1].trim()} freed` : ''}.` };
    return true;
  }

  // Run a container.
  if (verb === 'run-add' || verb === 'run-rm') {
    const f = ws.run || (ws.run = freshRun());
    const [what, k] = arg.split(':');
    const blank = { ports: { host: '', cont: '', ip: '127.0.0.1' }, env: { k: '', v: '' }, dirs: { kind: 'volume', src: '', dst: '', ro: false } }[what];
    if (!blank) return false;
    if (verb === 'run-add') f[what].push(blank);
    else {
      f[what].splice(Number(k), 1);
      if (!f[what].length) f[what].push(blank);
    }
    return true;
  }
  if (action === 'run-check') return true;
  if (action === 'run-reset') {
    ws.run = freshRun();
    return true;
  }
  if (action === 'run-envpath') {
    ws.run.envPath = ws.run.envPath === null ? '' : null;
    return true;
  }
  if (action === 'run-envfile-x') {
    ws.run.envPath = null;
    return true;
  }
  if (action === 'run-envfile') {
    const path = String(ws.run.envPath || '').trim();
    if (!path.startsWith('/')) throw new Error('Give the full path of the .env file on the server, e.g. /srv/app/.env');
    const found = parseEnvFile(await ctx.ssh(`head -c 65536 -- ${sh(path)}`));
    if (!found.length) throw new Error(`No NAME=value lines in ${path}`);
    const f = ws.run;
    f.env = [...f.env.filter((e) => e.k || e.v).filter((e) => !found.some((x) => x.k === e.k)), ...found];
    f.envPath = null;
    ws.note = { kind: 'ok', text: `${plural(found.length, 'value')} read from ${path}.` };
    return true;
  }
  if (action === 'run-go') {
    const f = ws.run;
    const spec = runSpec(f);
    // The environment in a file only this user can read, written by a call of its own that ends at once: the
    // values are on no command line while the image is pulled and the container starts (ps shows those).
    let envFile = '';
    if (spec.env) {
      envFile = String(await ctx.ssh(`umask 077; f=$(mktemp) && printf %s ${sh(b64(spec.env))} | base64 -d > "$f" && echo "$f"`))
        .trim()
        .split(/\r?\n/)
        .pop();
      if (!/^\/[\w./-]+$/.test(envFile)) throw new Error('Could not make a temporary file on the server for the environment');
    }
    let out;
    try {
      out = String(
        await docker(ctx, (d) => {
          const pull = `{ ${d} image inspect ${sh(spec.image)} >/dev/null 2>&1 || ${d} pull --quiet ${sh(spec.image)} >/dev/null; }`;
          return `${pull} && ${d} run${envFile ? ` --env-file ${sh(envFile)}` : ''} ${spec.args}`;
        }),
      );
    } finally {
      if (envFile) await ctx.ssh(`rm -f ${sh(envFile)}`).catch(() => {});
    }
    const id = (out.trim().split(/\r?\n/).pop() || '').trim();
    let name = f.name;
    if (!name && /^[0-9a-f]{12,64}$/.test(id)) name = String(await docker(ctx, `inspect --format '{{.Name}}' ${id}`)).trim().replace(/^\//, '');
    ws.run = null;
    closeTab(ws, 'run');
    if (name) openTab(ws, `c:${name}`);
    ws.note = { kind: 'ok', text: `${name || 'The container'} is running.` };
    return true;
  }
  if (action === 'since' && t && t.kind === 'activity') {
    t.since = ['1h', '6h', '24h', '7d'].includes(String(values.since)) ? String(values.since) : '1h';
    return true;
  }

  // Buttons that run docker on a container or project.
  const said = await act(action, ctx);
  if (said) ws.note = said;
  if (verb === 'remove' && said && said.kind === 'ok') closeTab(ws, `c:${arg}`);
  if (verb === 'p-down' && said && said.kind === 'ok') {
    /* its tab says the project is gone */
  }
  return true;
}

/** Details → Settings you can change now: restart policy, limits, name. */
async function saveSettings(ctx, ws, t, values) {
  const insp = (jsonValue(await docker(ctx, `inspect ${sh(t.name)}`)) || [])[0];
  if (!insp) throw new Error(`No container ${t.name} now`);
  const hc = insp.HostConfig || {};
  const flags = [];
  const restart = String(values.restart || '');
  if (RESTARTS.some(([v]) => v === restart) && restart !== ((hc.RestartPolicy && hc.RestartPolicy.Name) || 'no')) flags.push(`--restart ${restart}`);
  const mem = String(values.memory ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/b$/, '');
  const memNow = hc.Memory ? human(hc.Memory).replace(' ', '').toLowerCase().replace(/b$/, '') : '';
  if (mem !== memNow) {
    if (!mem) throw new Error('Docker can’t take a memory limit away from a container: make it again without one.');
    if (!/^\d+(\.\d+)?[kmg]?$/.test(mem)) throw new Error(`“${values.memory}” is not a memory size, e.g. 512m or 2g`);
    flags.push(`--memory ${mem} --memory-swap -1`);
  }
  const cpus = String(values.cpus ?? '').trim();
  const cpusNow = hc.NanoCpus ? String(hc.NanoCpus / 1e9) : '';
  if (cpus !== cpusNow) {
    if (!cpus) throw new Error('Docker can’t take a CPU limit away from a container: make it again without one.');
    if (!/^\d+(\.\d+)?$/.test(cpus) || !(Number(cpus) > 0)) throw new Error(`“${cpus}” is not a number of CPUs, e.g. 1.5`);
    flags.push(`--cpus ${cpus}`);
  }
  const newName = String(values.newname ?? t.name).trim();
  if (flags.length) await docker(ctx, `update ${flags.join(' ')} ${sh(t.name)}`);
  if (newName && newName !== t.name) {
    checkName(newName);
    await docker(ctx, `rename ${sh(t.name)} ${sh(newName)}`);
    const old = t.id;
    t.name = newName;
    t.id = `c:${newName}`;
    if (ws.active === old) ws.active = t.id;
  }
  ws.note = { kind: 'ok', text: flags.length || newName !== insp.Name.replace(/^\//, '') ? `${t.name}: saved.` : 'Nothing was changed.' };
}

// ── plugins/docker/src/side-panel.js ──────────────────────────────────────────

// The Docker side panel: the containers of the server you are on.

const sideNotes = new Map();

/** The side panel's filter per server: all, running, look or stopped. */
const sideFilter = new Map();
/** CPU and memory for the side panel's rows, read on its own when the overview has not. */
const sideStatsKept = new Map();
const sideWants = new Set();

/** The newest CPU and memory read for a server, or null (then the next drawing reads them). */
function statsFor(k) {
  const a = extraKept.get(k);
  const b = sideStatsKept.get(k);
  const best = [a && { at: a.at, stats: a.value.stats }, b].filter(Boolean).sort((x, y) => y.at - x.at)[0];
  return best || null;
}

FilePilotAPI.registerPanel('containers', {
  title: 'Docker',
  icon: 'Container',
  async render(ctx) {
    if (!ctx || !ctx.connection) return `${STYLE}<div class="dks">${noSsh()}</div>`;
    const k = serverKey(ctx);
    const note = sideNotes.get(k) || null;
    const o = await snapshot(ctx);
    const server = ctx.connection.name;
    const about = o.about || {};
    const head = (sub) => `<div class="dks-head"><span class="dk-whale">${SVG.whale}</span><span class="dk-ht">${btn('go:overview', `<b>${esc(server)}</b>`, 'class="dks-name" title="Open Docker on this server"')}<span>${esc(sub)}</span></span>${ctx.connection.production ? '<span class="fp-badge warn">prod</span>' : ''}${btn('refresh', SVG.refresh, 'class="dks-ib" title="Read again" aria-label="Read again"')}</div>`;
    if (o.problem) return `${STYLE}<div class="dks">${head('Docker can’t be used here')}${problemCard(o.problem, server, about.user)}</div>`;
    // CPU and memory: when none were read for a while, the panel is drawn again to read them (beside what it shows now).
    let got = statsFor(k);
    if (sideWants.has(k)) {
      sideWants.delete(k);
      try {
        const stats = toStats(jsonLines(await docker(ctx, "stats --no-stream --format '{{json .}}'")));
        sideStatsKept.set(k, { at: Date.now(), stats });
        record(k, stats, null);
        got = statsFor(k);
      } catch {
        /* the rows go without */
      }
    } else if (o.list.some((c) => c.state === 'running') && (!got || Date.now() - got.at > 60000)) {
      sideWants.add(k);
      setTimeout(() => FilePilotAPI.refreshPanel('containers'), 30);
    }
    const stats = got ? got.stats : {};
    const ws = spaces.get(k);
    const active = ws ? ws.active : '';
    const run = o.list.filter((c) => c.state === 'running').length;
    const probs = o.list.filter((c) => problemOf(c));
    const stopped = o.list.filter((c) => !['running', 'paused', 'restarting'].includes(c.state));
    const filter = sideFilter.get(k) || 'all';
    const keep = (c) => filter === 'all' || (filter === 'running' && c.state === 'running') || (filter === 'look' && problemOf(c)) || (filter === 'stopped' && stopped.includes(c));
    const prod = !!ctx.connection.production;
    const conf = (what, c) => (prod ? ` data-confirm="${esc(`${what} ${c} on a production server?`)}" data-confirm-label="${esc(what)}"` : '');
    const ib = (action, svg, label, extra = '') => btn(action, svg, `class="dks-ib" title="${esc(label)}" aria-label="${esc(label)}"${extra}`);
    const rowBtns = (c) =>
      c.state === 'running'
        ? ib(`restart:${c.name}`, SVG.refresh, `Restart ${c.name}`, conf('Restart', c.name)) + ib(`shell:${c.name}`, SVG.shell, `A shell in ${c.name}`) + ib(`files:${c.name}`, SVG.folder, `Files of ${c.name}`)
        : c.state === 'paused'
          ? ib(`unpause:${c.name}`, SVG.play, `Resume ${c.name}`, conf('Resume', c.name))
          : c.state === 'restarting'
            ? ib(`stop:${c.name}`, SVG.stop, `Stop ${c.name}`, conf('Stop', c.name))
            : ib(`start:${c.name}`, SVG.play, `Start ${c.name}`, conf('Start', c.name));
    const row = (c, label, sub, subTone) => {
      const s = stats[c.name];
      const on = active === `c:${c.name}`;
      return `<div class="dks-r${on ? ' on' : ''}" data-filter-item="ct" data-filter-text="${esc(`${c.name} ${c.image} ${c.project || ''} ${c.service || ''} ${shortPorts(c.ports).join(' ')}`)}">${toneDot(toneOf(c))}${btn(`go:c:${c.name}`, `<span>${esc(label)}</span><small class="${subTone || ''}">${esc(sub)}</small>`, `class="t" title="${esc(`${c.name} · ${c.image} · ${c.status}`)}"`)}<span class="mem">${s && s.mem ? esc(human(s.mem)) : ''}</span><span class="acts">${rowBtns(c)}</span></div>`;
    };
    const subOf = (c) => {
      const port = shortPorts(c.ports)[0];
      const img = String(c.image).split('/').pop().split(':')[0];
      if (c.state === 'running' && !problemOf(c)) return [shortState(c), port ? `:${port.split('→')[0]}` : img].filter(Boolean).join(' · ');
      return shortState(c);
    };
    const look = probs.filter(keep);
    const attention = look.length
      ? `<div class="dks-box bad"><div class="dks-title">${SVG.warn}<span>Needs a look · ${probs.length}</span></div>${look
          .map((c) => {
            const p = problemOf(c);
            const said = p.kind === 'restarting' ? 'restarting · again and again' : p.kind === 'unhealthy' ? 'unhealthy · its check fails' : p.label;
            return row(c, c.name, said, p.tone);
          })
          .join('')}</div>`
      : '';
    const projs = (o.projects || []).filter((p) => p.name);
    const inProj = new Set(projs.map((p) => p.name));
    const groups = projs
      .map((p) => {
        const m = o.list.filter((c) => c.project === p.name && !problemOf(c) && keep(c));
        const all = o.list.filter((c) => c.project === p.name);
        const up = all.filter((c) => c.state === 'running').length;
        if (!m.length && filter !== 'all') return '';
        return `<div class="dks-group">${btn(`go:p:${p.name}`, `${SVG.layers(13)}<span>${esc(p.name)}</span><small class="${all.length && up === all.length ? 'ok' : up ? 'warn' : ''}">${up} / ${all.length} up</small>`, `class="dks-gh${active === `p:${p.name}` ? ' on' : ''}" title="Open the Compose project ${esc(p.name)}"`)}<div class="dks-box">${m.map((c) => row(c, c.service || c.name, subOf(c))).join('') || '<div class="dks-r"><small style="padding:4px 0;color:var(--fp-muted)">No containers: Up makes them.</small></div>'}</div></div>`;
      })
      .join('');
    const others = o.list.filter((c) => (!c.project || !inProj.has(c.project)) && !problemOf(c) && keep(c));
    const rest = others.length ? `<div class="dks-group"><div class="dks-cap">${projs.length ? 'Other containers' : 'Containers'}</div><div class="dks-box">${others.map((c) => row(c, c.name, subOf(c), c.state === 'paused' ? 'warn' : '')).join('')}</div></div>` : '';
    const fbtn = (id, label, n) => btn(`side-filter:${id}`, `${label} <small>${n}</small>`, `aria-pressed="${filter === id}"`);
    const filters = `<div class="dks-filters" role="group" aria-label="Show">${fbtn('all', 'All', o.list.length)}${fbtn('running', 'Running', run)}${fbtn('look', 'Look', probs.length)}${fbtn('stopped', 'Stopped', stopped.length)}</div>`;
    const body = o.list.length || projs.length ? `${attention}${groups}${rest}<div class="dks-empty" data-filter-empty="ct">No container by that name.</div>${!attention && !groups && !rest ? '<div class="dks-empty">None here.</div>' : ''}` : noContainers('side');
    // The tools: what they hold, as far as it was read.
    const st = storeKept.get(k) ? storeKept.get(k).value : null;
    const ex = extraKept.get(k) ? extraKept.get(k).value : null;
    const df = (st && st.df) || (ex && ex.df) || null;
    const free = df ? Object.values(df).reduce((a, d) => a + d.free, 0) : null;
    const storeOn = (seg) => ws && ws.active === 'storage' && (tabOf(ws, 'storage') || {}).seg === seg;
    const tool = (action, label, sub, on) => btn(action, `<span>${esc(label)}</span><small>${esc(sub)}</small>`, `class="dks-tool${on ? ' on' : ''}"`);
    const tools = `<div class="dks-tools">${tool('go:images', 'Images', df && df.Images ? `${df.Images.count} · ${human(df.Images.size)}` : 'and their sizes', storeOn('images'))}${tool('go:volumes', 'Volumes', df && df['Local Volumes'] ? `${df['Local Volumes'].count} · ${human(df['Local Volumes'].size)}` : 'kept data', storeOn('volumes'))}${tool('go:cleanup', 'Clean up', free === null ? 'disk use' : free > 0 ? `${human(free)} to free` : 'nothing to free', false)}${tool('go:activity', 'Activity', 'last hour', ws && ws.active === 'activity')}</div>`;
    return `${STYLE}<div class="dks">${head(`${about.version ? `Docker ${about.version} · ` : ''}${run} of ${o.list.length} running`)}${notice(note)}
      <div class="dks-find"><input type="search" placeholder="Find by name, image or port" data-filter="ct" aria-label="Find a container">${filters}</div>
      <div class="dks-list">${body}</div>
      ${tools}${btn('go:run', `${SVG.plus} Run a container`, 'class="primary dks-run"')}</div>`;
  },
  async onAction(action, values, ctx) {
    if (!ctx || !ctx.connection) return true;
    const k = serverKey(ctx);
    sideNotes.delete(k);
    if (action.startsWith('side-filter:')) {
      const f = action.slice(12);
      sideFilter.set(k, ['running', 'look', 'stopped'].includes(f) ? f : 'all');
      return true;
    }
    if (action.startsWith('go:')) {
      const go = action.slice(3);
      pending.set(k, go === 'run' ? 'run:' : go);
      const ws = spaces.get(k);
      if (ws) ws.lastDraw = null;
      await ctx.openTab('docker', { title: `Docker on ${ctx.connection.name}`, state: { view: 'all' }, server: true });
      FilePilotAPI.refreshPanel('docker');
      // Drawn again: the row of what is open now is marked.
      setTimeout(() => FilePilotAPI.refreshPanel('containers'), 300);
      return false;
    }
    if (action.startsWith('files:')) {
      const said = await openFiles(ctx, action.slice(6));
      if (said) sideNotes.set(k, said);
      return !!said;
    }
    // Read again (and after any button): nothing kept is shown.
    forget(ctx);
    if (action === 'refresh') aboutKept.delete(k);
    if (action.startsWith('term:') || action !== 'refresh') {
      const said = action === 'refresh' ? null : await act(action, ctx);
      if (said) sideNotes.set(k, said);
    }
    const ws = spaces.get(k);
    if (ws) ws.lastDraw = null;
    return true;
  },
});

// ── plugins/docker/src/steps.js ───────────────────────────────────────────────

// Workflow steps.

/** The step's ctx for docker(): its SSH calls, keyed by the chosen server (sudo or not). */
function serverOf(params, ctx) {
  if (!params.server) throw new Error('Choose the server (an SFTP connection)');
  return { ssh: (c) => ctx.ssh(c), connection: { id: null, name: String(params.server), production: false } };
}

FilePilotAPI.registerStep('restart', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const name = checkName(params.container);
  const verb = ['start', 'stop', 'restart'].includes(params.action) ? params.action : 'restart';
  await docker(on, `${verb} ${sh(name)}`).catch((e) => {
    throw new Error(explain(e).text);
  });
  const st = jsonLines(await docker(on, `ps -a --no-trunc --filter ${sh('name=^' + name + '$')} --format '{{json .}}'`)).map(toContainer)[0];
  return { message: `${name} on ${params.server}: ${verb === 'restart' ? 'restarted' : verb === 'start' ? 'started' : 'stopped'}${st ? ` (${st.status})` : ''}`, values: { dockerStatus: st ? st.status : '' } };
});

FilePilotAPI.registerStep('compose', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const file = String(params.file || '').trim();
  if (!file.startsWith('/')) throw new Error('Give the full path of the compose file (or its folder) on the server, e.g. /srv/app/compose.yaml');
  const action = ['update', 'up', 'restart', 'down', 'pull'].includes(params.action) ? params.action : 'update';
  const isFile = /\.(ya?ml)$/i.test(file);
  const base = isFile ? `compose -f ${sh(file)}` : `compose --project-directory ${sh(file)}`;
  const run = (args) =>
    docker(on, `${base} ${args}`).catch((e) => {
      throw new Error(explain(e).text);
    });
  if (action === 'update') {
    await ctx.progress(0, 2, 'Pulling images');
    await run('pull --quiet');
    await ctx.progress(1, 2, 'Recreating what changed');
    await run('up -d --remove-orphans');
  } else await run({ up: 'up -d', restart: 'restart', down: 'down', pull: 'pull --quiet' }[action]);
  // Compose writes one JSON object a line (2.21 and later) or one array (before).
  const out = await run('ps -a --format json');
  const lines = jsonLines(out);
  const arr = lines.length === 1 && Array.isArray(jsonValue(out)) ? jsonValue(out) : lines.length ? lines : jsonValue(out) || [];
  const list = Array.isArray(arr) ? arr : [arr];
  const up = list.filter((c) => /running/i.test(String(c.State || c.Status || ''))).length;
  return { message: `${file} on ${params.server}: ${action === 'update' ? 'updated' : action} (${plural(up, 'container')} running)`, values: { dockerRunning: String(up) } };
});

FilePilotAPI.registerStep('exec', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const name = checkName(params.container);
  const command = String(params.command || '').trim();
  if (!command) throw new Error('Write the command to run in the container');
  const out = await docker(on, `exec ${sh(name)} sh -c ${sh(command)} 2>&1`).catch((e) => {
    throw new Error(explain(e).text);
  });
  const text = String(out).trim();
  for (const line of text.split('\n').slice(-20)) if (line) await ctx.log(line);
  return { message: `Ran it in ${name} on ${params.server}`, values: { dockerOutput: text.slice(0, 60000) } };
});

FilePilotAPI.registerStep('prune', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const cmd = { containers: 'container prune -f', images: 'image prune -f', 'images-all': 'image prune -a -f', builder: 'builder prune -f' }[params.what] || 'image prune -f';
  const out = await docker(on, cmd).catch((e) => {
    throw new Error(explain(e).text);
  });
  const freed = String(out).match(/Total reclaimed space:\s*(.+)/i);
  return { message: `Cleaned up on ${params.server}${freed ? `: ${freed[1].trim()} freed` : ''}`, values: { dockerFreed: freed ? freed[1].trim() : '0B' } };
});

// ── plugins/docker/src/main.js ────────────────────────────────────────────────

// Containers for Docker: the containers, Compose projects, images, volumes
// and networks of the SSH server you are on. The Docker side panel is the
// list of a server's containers (search, filters, Compose groups, memory,
// tools); a tab per server shows an overview, a container (its log, details,
// environment, processes, health checks), a Compose project (its services,
// their log, its compose.yaml), images with volumes, networks and clean-up,
// Run a container, and what happened. A container's own files open in
// FilePilot's file pane (a docker-container connection). Everything runs over
// SSH with the docker command. Workflow blocks restart, update and run commands.

FilePilotAPI.registerSetting('sudo', {
  label: 'Run docker with sudo',
  type: 'select',
  default: 'auto',
  options: [
    { value: 'auto', label: 'When needed (if sudo needs no password)' },
    { value: 'never', label: 'Never' },
    { value: 'always', label: 'Always' },
  ],
  help: 'Users in the docker group need no sudo. "When needed" tries sudo -n only when docker says permission denied.',
});

if (typeof module !== 'undefined')
  module.exports = { esc, sh, jsonLines, jsonValue, toContainer, shortPorts, toProjects, composeCmd, explain, mountsOf, envOf, checkName, exitCodeOf, parseSize, human, span, problemOf, levelOf, parseLog, parseTop, parseLs, toStats, describeEvent, groupEvents, parseEnvFile, runSpec, toAbout, parts, b64, dfOfVerbose, httpCode, ioPair, spark, shortState, dryRunPlan, linesChanged, parseEntries, fromB64, bytesB64 };
