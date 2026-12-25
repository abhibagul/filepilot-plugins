// Reading what docker prints: JSON lines, containers, projects, logs, processes, events, disk use, a dry run, file listings.

import { clock, parseSize } from './words.js';

/** `s` as one word for a POSIX shell. */
export function sh(s) {
  const t = String(s);
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(t) ? t : `'${t.replace(/'/g, `'\\''`)}'`;
}

/**
 * A command line as words, as a shell splits it ('…' and "…" keep spaces, \ takes the next sign as it is):
 * for the command of `docker run`, so each word goes to the container and nothing of it runs on the server.
 */
export function shellWords(s) {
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
export function jsonLines(text) {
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
export function jsonValue(text) {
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
export function exitCodeOf(status) {
  const m = /^(?:Exited|Restarting) \((-?\d+)\)/i.exec(String(status || ''));
  return m ? Number(m[1]) : null;
}

/** A container from `docker ps --format '{{json .}}'`. */
export function toContainer(o) {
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
export function shortPorts(ports) {
  const seen = new Set();
  for (const p of String(ports || '').split(',')) {
    const m = p.trim().match(/:(\d+)->(\d+)\/(\w+)/);
    if (m) seen.add(`${m[1]}→${m[2]}${m[3] === 'udp' ? '/udp' : ''}`);
  }
  return [...seen];
}

/** Compose projects from `docker compose ls -a --format json`. */
export function toProjects(list) {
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
export function composeCmd(project, args) {
  const files = (project.files || []).map((f) => `-f ${sh(f)}`).join(' ');
  return `docker compose ${files} -p ${sh(project.name)} ${args}`.replace(/\s+/g, ' ').trim();
}

/** "Permission denied … docker.sock" and other failures, in words. */
export function explain(err) {
  const m = String((err && err.message) || err || '');
  if (/command not found|docker: not found|No such file or directory.*docker/i.test(m)) return { kind: 'missing', text: 'Docker is not installed on this server (or not on its PATH).' };
  if (/permission denied.*docker(\.sock|_engine)|Got permission denied/i.test(m)) return { kind: 'denied', text: 'Your user may not use Docker on this server: add it to the docker group (sudo usermod -aG docker $USER, then sign in again), or allow sudo for docker.' };
  if (/Cannot connect to the Docker daemon|Is the docker daemon running/i.test(m)) return { kind: 'stopped', text: 'Docker is installed, but its service is not running (sudo systemctl start docker).' };
  if (/a password is required|sudo: a terminal is required/i.test(m)) return { kind: 'sudo', text: 'sudo asks for a password here: FilePilot can only use sudo when it needs none for docker.' };
  if (/docker: 'compose' is not a docker command|unknown command "compose"/i.test(m)) return { kind: 'nocompose', text: 'Docker Compose v2 (docker compose) is not installed on this server.' };
  return { kind: 'error', text: m.replace(/^Command failed:\s*/, '').trim() };
}

/** Bind mounts and volumes of `docker inspect`: [{ type, source, destination, rw }]. */
export function mountsOf(inspect) {
  const c = Array.isArray(inspect) ? inspect[0] : inspect;
  return ((c && c.Mounts) || []).map((m) => ({ type: String(m.Type || ''), name: m.Name || null, source: String(m.Source || ''), destination: String(m.Destination || ''), rw: m.RW !== false }));
}

export const SECRET = /pass|secret|token|key|auth|credential|private|pwd/i;

/** Environment of `docker inspect`; values of secret-looking names hidden unless `shown` has the name. */
export function envOf(inspect, shown) {
  const c = Array.isArray(inspect) ? inspect[0] : inspect;
  return ((c && c.Config && c.Config.Env) || []).map((kv) => {
    const i = String(kv).indexOf('=');
    const k = i < 0 ? String(kv) : String(kv).slice(0, i);
    const v = i < 0 ? '' : String(kv).slice(i + 1);
    const secret = SECRET.test(k) && !!v;
    return { key: k, value: secret && !(shown && shown.has(k)) ? '••••••' : v, secret };
  });
}

export const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export function checkName(name, what = 'container') {
  const n = String(name || '').trim();
  if (!NAME.test(n) && !/^[0-9a-f]{12,64}$/.test(n)) throw new Error(`“${name}” is not a ${what} name`);
  return n;
}

/** Warnings and errors in log lines. */
export function levelOf(line) {
  if (/\b(error|fatal|crit(ical)?|panic|exception|emerg)\b|\[(E|ERR|ERROR)\]|level=(error|fatal)/i.test(line)) return 'error';
  if (/\bwarn(ing)?\b|\[W\]|level=warn/i.test(line)) return 'warn';
  return '';
}

/** A log line that starts with its own date and time: "2026-12-25 10:38:01", "[2026/12/25 4:13:59]" (MariaDB pads the hour with a space). */
export const OWN_TIME = /^\[?\d{4}[-/]\d\d[-/]\d\d[ T]+\d{1,2}:\d\d/;

/** `docker logs --timestamps` lines: { at, text, level }; a line with its own date and time is not given Docker's. */
export function parseLog(raw) {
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
export function parseTop(text) {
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
export function parseLs(text) {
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
export function toStats(list) {
  const out = {};
  for (const s of list) {
    const [used, limit] = String(s.MemUsage || '').split('/');
    out[String(s.Name || s.Container)] = { cpu: parseFloat(s.CPUPerc) || 0, mem: parseSize(used), limit: parseSize(limit), net: String(s.NetIO || ''), block: String(s.BlockIO || ''), pids: String(s.PIDs || '') };
  }
  return out;
}

/** An event of `docker events` in words: { at, who, what, tone }. */
export function describeEvent(e) {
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
export function groupEvents(list) {
  const out = [];
  for (const e of [...list].sort((a, b) => b.at - a.at)) {
    const same = out.find((x) => x.who === e.who && x.what === e.what);
    if (same) same.times += 1;
    else out.push({ ...e, times: 1 });
  }
  return out;
}

export const EVENT_FILTER = ['create', 'start', 'die', 'pause', 'unpause', 'oom', 'destroy', 'rename', 'health_status', 'update', 'pull', 'delete'].map((e) => `--filter event=${e}`).join(' ');

/**
 * Disk use by type ({ Images: { count, active, size, free } … }) from `docker system df -v`, worked out item
 * by item: Docker 29's own "reclaimable" counts every image as reclaimable even when containers use them all.
 */
export function dfOfVerbose(all) {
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
export function httpCode(text) {
  const m = String(text).match(/"[A-Z]{3,7} [^"]*" (\d{3}) /) || String(text).match(/\bstatus[=:] ?(\d{3})\b/i);
  return m ? Number(m[1]) : 0;
}

/** "1.3kB / 126B" (docker stats) as [1300, 126]. */
export function ioPair(text) {
  const [a, b] = String(text || '').split('/');
  return [parseSize(a), parseSize(b)];
}

/**
 * What `compose up -d --dry-run` says it would do, in words: "Applying it makes web again; db and cache
 * stay as they are." Lines: " DRY-RUN MODE -  Container shop-web-1  Recreate".
 */
export function dryRunPlan(text, members) {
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
export function linesChanged(base, text) {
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
export function parseEntries(text, dir) {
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
export function fromB64(s) {
  const bin = atob(String(s || '').replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Text as base64 (UTF-8), to write files on the server without quoting. */
export const b64 = (s) => bytesB64(new TextEncoder().encode(String(s)));

/** A .env file: [{ k, v }] (comments and blank lines left out, quotes taken off). */
export function parseEnvFile(text) {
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
