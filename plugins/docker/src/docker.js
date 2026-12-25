// Running docker on the server (with sudo when it needs it), and what was read lately, kept for a few seconds.

import { EVENT_FILTER, describeEvent, dfOfVerbose, explain, jsonLines, jsonValue, sh, toContainer, toProjects, toStats } from './parse.js';
import { parseSize, problemOf } from './words.js';

/** Per server: whether docker runs with sudo -n. */
export const useSudo = new Map();

export const serverKey = (ctx) => (ctx && ctx.connection && (ctx.connection.id || ctx.connection.name)) || (ctx && ctx.server) || 'server';

/**
 * Run docker on the server: `args` after "docker", or a function given the docker command (with sudo -n
 * when needed) that writes the whole command line, for several docker commands in one SSH call.
 */
export async function docker(ctx, args) {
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
export function parts(out, n) {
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

export async function projects(ctx) {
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
export function toAbout(text) {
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
export const KEEP_MS = 4000;
export const aboutKept = new Map();
const ABOUT_MS = 5 * 60 * 1000;
/** The overview's extras (CPU and memory, problems, what happened, disk), and the Images tab's. */
export const extraKept = new Map();
const EXTRA_MS = 15000;
export const storeKept = new Map();
/** Per server: the last readings of CPU, memory and disk, for the small lines (while FilePilot runs). */
export const hist = new Map();
const HIST_N = 40;
export function record(k, stats, df) {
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
export const forget = (ctx) => {
  const k = serverKey(ctx);
  kept.delete(k);
  extraKept.delete(k);
  storeKept.delete(k);
};

/** A server's state as the side panel and the tab show it: problem (why Docker can't be used) or the lists. */
export async function snapshot(ctx, maxAge = KEEP_MS) {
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
export async function extras(ctx, o) {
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
export async function storage(ctx) {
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
