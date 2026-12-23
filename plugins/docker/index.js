// Containers for Docker: the containers, Compose projects, images, volumes
// and networks of the SSH server you are on. A side panel follows that
// server; a tab per server has everything, and a tab per container its log
// and details. Start, stop, restart, update a Compose project, open a shell
// in a container (FilePilot's SSH terminal), open its data folders in the
// file pane, and clean up what is unused. Workflow blocks restart, update
// and run commands. Everything runs over SSH with the docker command.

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

// ── Helpers (exported for tests) ──────────────────────────────────────────

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** `s` as one word for a POSIX shell. */
function sh(s) {
  const t = String(s);
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(t) ? t : `'${t.replace(/'/g, `'\\''`)}'`;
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

/** A container from `docker ps --format '{{json .}}'`. */
function toContainer(o) {
  const status = String(o.Status || '');
  const state = String(o.State || (/^Up/i.test(status) ? (/Paused/i.test(status) ? 'paused' : 'running') : /^Exited|^Created/i.test(status) ? 'exited' : 'unknown')).toLowerCase();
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
    ports: String(o.Ports || ''),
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

/** Environment of `docker inspect` with values of secret-looking names hidden. */
function envOf(inspect) {
  const c = Array.isArray(inspect) ? inspect[0] : inspect;
  return ((c && c.Config && c.Config.Env) || []).map((kv) => {
    const i = String(kv).indexOf('=');
    const k = i < 0 ? String(kv) : String(kv).slice(0, i);
    const v = i < 0 ? '' : String(kv).slice(i + 1);
    return { key: k, value: /pass|secret|token|key|auth|credential|private/i.test(k) && v ? '••••••' : v };
  });
}

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

function checkName(name, what = 'container') {
  const n = String(name || '').trim();
  if (!NAME.test(n) && !/^[0-9a-f]{12,64}$/.test(n)) throw new Error(`“${name}” is not a ${what} name`);
  return n;
}

// ── Running docker on the server ──────────────────────────────────────────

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

async function containers(ctx) {
  return jsonLines(await docker(ctx, "ps -a --no-trunc --format '{{json .}}'")).map(toContainer);
}

async function projects(ctx) {
  try {
    return toProjects(jsonValue(await docker(ctx, 'compose ls -a --format json')));
  } catch (err) {
    if (explain(err).kind === 'nocompose') return null;
    throw err;
  }
}

async function stats(ctx) {
  const out = {};
  for (const s of jsonLines(await docker(ctx, "stats --no-stream --format '{{json .}}'"))) out[String(s.Name || s.Container)] = { cpu: s.CPUPerc, mem: s.MemUsage, memPerc: s.MemPerc, net: s.NetIO, block: s.BlockIO };
  return out;
}

// ── What each place shows ─────────────────────────────────────────────────

const STYLE = `<style>
.dk-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex: none; background: var(--fp-muted); }
.dk-dot.running { background: var(--fp-ok); } .dk-dot.paused { background: var(--fp-warn); } .dk-dot.exited, .dk-dot.dead { background: var(--fp-muted); } .dk-dot.restarting { background: var(--fp-warn); } .dk-dot.unhealthy { background: var(--fp-error); }
.dk-acts { display: flex; gap: 4px; flex-wrap: wrap; }
.dk-acts button { padding: 2px 7px; min-height: 0; height: 26px; }
.dk-log { white-space: pre-wrap; word-break: break-word; font-size: 11.5px; line-height: 1.45; max-height: calc(100vh - 230px); overflow: auto; margin: 0; padding: 10px; background: var(--fp-sunken); border: 1px solid var(--fp-border); border-radius: 10px; }
.dk-log .ts { color: var(--fp-muted); }
.dk-log mark { background: color-mix(in srgb, var(--fp-warn) 35%, transparent); color: inherit; }
.dk-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dk-head h2 { margin: 0; font-size: 15px; }
.dk-kv { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; font-size: 12px; }
.dk-kv > :nth-child(odd) { color: var(--fp-muted); }
.dk-side > li { flex-wrap: wrap; row-gap: 6px; }
.dk-side .fp-item-main { flex: 1 1 100%; }
.dk-side .fp-item-title, .dk-side .fp-item-sub { white-space: normal; overflow-wrap: anywhere; }
</style>`;

const btn = (action, label, extra = '') => `<button data-action="${esc(action)}" ${extra}>${label}</button>`;
const icon = (name) => `<i data-icon="${name}"></i>`;
const notice = (n) => (n ? `<div class="fp-notice ${n.kind === 'error' ? 'error' : n.kind === 'ok' ? 'ok' : n.kind === 'warn' ? 'warn' : ''}">${esc(n.text)}</div>` : '');

function dot(c) {
  return `<span class="dk-dot ${c.health === 'unhealthy' ? 'unhealthy' : esc(c.state)}" title="${esc(c.status)}"></span>`;
}

function containerActions(c, prod, withLogs = true) {
  const conf = (what) => (prod ? ` data-confirm="${esc(`${what} ${c.name} on a production server?`)}" data-confirm-label="${esc(what)}"` : '');
  const running = c.state === 'running';
  return `<div class="dk-acts">${
    running
      ? btn(`restart:${c.name}`, icon('RefreshCw'), `title="Restart"${conf('Restart')}`) + btn(`stop:${c.name}`, icon('Square'), `title="Stop"${conf('Stop')}`) + btn(`shell:${c.name}`, icon('SquareTerminal'), 'title="Open a shell in it (FilePilot’s SSH terminal)"')
      : c.state === 'paused'
        ? btn(`unpause:${c.name}`, icon('Play'), 'title="Resume"')
        : btn(`start:${c.name}`, icon('Play'), `title="Start"${conf('Start')}`)
  }${withLogs ? btn(`logs:${c.name}`, icon('ScrollText'), 'title="Log and details"') : ''}</div>`;
}

function containerRow(c, s, prod, filter = '') {
  const ports = shortPorts(c.ports);
  const f = filter ? ` data-filter-item="${filter}" data-filter-text="${esc(`${c.name} ${c.image} ${c.project || ''}`)}"` : '';
  return `<li${f}><div class="fp-item-main"><div class="fp-item-title fp-truncate">${dot(c)} ${esc(c.name)}${c.health ? ` <span class="fp-badge ${c.health === 'healthy' ? 'ok' : c.health === 'unhealthy' ? 'error' : ''}">${esc(c.health)}</span>` : ''}</div>
    <div class="fp-item-sub fp-truncate">${esc(c.image)} · ${esc(c.status)}${ports.length ? ' · ' + esc(ports.join(', ')) : ''}${s ? ` · CPU ${esc(s.cpu)} · ${esc(s.mem)}` : ''}</div></div>${containerActions(c, prod)}</li>`;
}

/** Between the containers and the Compose projects in one SSH call's output. */
const SPLIT = '__FILEPILOT_COMPOSE__';

/** A server's containers and Compose projects, read a few seconds ago: clicks that change nothing ask no more. */
const kept = new Map();
const KEEP_MS = 4000;
const forget = (ctx) => kept.delete(serverKey(ctx));

/** A server's state as the side panel and the tab show it: null when Docker is not usable (with why). */
async function overview(ctx) {
  const k = serverKey(ctx);
  const have = kept.get(k);
  if (have && Date.now() - have.at < KEEP_MS) return have.value;
  let value;
  try {
    // One SSH call: the containers, then the Compose projects (none when Compose is not there).
    const out = String(await docker(ctx, (d) => `${d} ps -a --no-trunc --format '{{json .}}' && echo ${SPLIT} && { ${d} compose ls -a --format json 2>&1 || true; }`));
    const at = out.indexOf(SPLIT);
    const tail = at < 0 ? '' : out.slice(at + SPLIT.length);
    const list = jsonLines(at < 0 ? out : out.slice(0, at)).map(toContainer);
    value = { list, projects: explain(tail).kind === 'nocompose' || !/[[{]/.test(tail) ? (explain(tail).kind === 'nocompose' ? null : []) : toProjects(jsonValue(tail)), problem: null };
  } catch (err) {
    value = { list: [], projects: null, problem: explain(err) };
  }
  if (!value.problem) kept.set(k, { at: Date.now(), value });
  return value;
}

// ── Side panel ────────────────────────────────────────────────────────────

const sideState = new Map();
const sideOf = (ctx) => {
  const k = serverKey(ctx);
  if (!sideState.has(k)) sideState.set(k, { note: null, showStopped: true, usage: null });
  return sideState.get(k);
};

FilePilotAPI.registerPanel('containers', {
  title: 'Docker',
  icon: 'Container',
  async render(ctx) {
    if (!ctx || !ctx.connection) return `<div class="fp-empty">${icon('Server')} Open an SFTP connection to a server: its Docker containers show here.</div>`;
    const st = sideOf(ctx);
    const prod = !!ctx.connection.production;
    const o = await overview(ctx);
    if (o.problem) return `${STYLE}<div class="fp-stack"><div class="dk-head"><b>${esc(ctx.connection.name)}</b></div><div class="fp-notice ${o.problem.kind === 'error' ? 'error' : 'warn'}">${esc(o.problem.text)}</div>${btn('refresh', `${icon('RefreshCw')} Try again`)}</div>`;
    const running = o.list.filter((c) => c.state === 'running');
    const shown = st.showStopped ? o.list : running;
    const rows = shown.map((c) => containerRow(c, st.usage && st.usage[c.name], prod)).join('');
    const proj = (o.projects || [])
      .map((p) => `<li><div class="fp-item-main"><div class="fp-item-title fp-truncate">${icon('Layers')} ${esc(p.name)}</div><div class="fp-item-sub fp-truncate">${esc(p.status)}</div></div><div class="dk-acts">${btn(`p-up:${p.name}`, icon('Play'), `title="Start (up -d)"${prod ? ' data-confirm="Start this project on a production server?"' : ''}`)}${btn(`p-update:${p.name}`, icon('Download'), `title="Update: pull the images, then up -d" data-confirm="Pull new images for ${esc(p.name)} and recreate the containers that changed?${prod ? ' This is a production server.' : ''}" data-confirm-label="Update"`)}${btn(`p-restart:${p.name}`, icon('RefreshCw'), `title="Restart"${prod ? ' data-confirm="Restart this project on a production server?"' : ''}`)}</div></li>`)
      .join('');
    return `${STYLE}<div class="fp-stack">${notice(st.note)}
      <div class="dk-head"><b class="fp-truncate">${esc(ctx.connection.name)}</b>${prod ? '<span class="fp-badge warn">production</span>' : ''}<span class="fp-spacer"></span>${btn('usage', icon('Gauge'), 'title="CPU and memory now"')}${btn('refresh', icon('RefreshCw'), 'title="Read again"')}${btn('open-tab', `${icon('PanelRight')} All`, 'title="Images, volumes, networks, clean-up…"')}</div>
      <span class="fp-muted">${plural(running.length, 'container')} running${o.list.length > running.length ? `, ${o.list.length - running.length} stopped` : ''}</span>
      ${o.list.length > running.length ? `<label class="fp-check"><input type="checkbox" name="showStopped" data-action="show-stopped" ${st.showStopped ? 'checked' : ''}> Show stopped ones</label>` : ''}
      ${shown.length ? `<ul class="fp-list dk-side">${rows}</ul>` : `<div class="fp-empty">No containers${st.showStopped ? '' : ' running'}.</div>`}
      ${o.projects && o.projects.length ? `<div class="fp-card-title">Compose projects</div><ul class="fp-list dk-side">${proj}</ul>` : ''}
    </div>`;
  },
  async onAction(action, values, ctx) {
    if (!ctx || !ctx.connection) return true;
    const st = sideOf(ctx);
    st.note = null;
    if (!['show-stopped', 'usage', 'open-tab'].includes(action)) forget(ctx);
    if (action === 'show-stopped') st.showStopped = values.showStopped === true;
    else if (action === 'refresh') st.usage = null;
    else if (action === 'usage') st.usage = await stats(ctx).catch((e) => ((st.note = { kind: 'error', text: explain(e).text }), null));
    else if (action === 'open-tab') await ctx.openTab('docker', { title: `Docker on ${ctx.connection.name}`, state: { view: 'all' }, server: true });
    else st.note = await act(action, ctx);
    return true;
  },
});

/** Container and project buttons, wherever they are. Returns what to say. */
async function act(action, ctx, tabState) {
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
      await docker(ctx, `rm ${sh(name)}`);
      return { kind: 'ok', text: `${name} removed.` };
    }
    if (verb === 'shell') {
      const name = checkName(arg);
      const sudo = useSudo.get(serverKey(ctx)) === true || (await FilePilotAPI.getSetting('sudo')) === 'always';
      await ctx.terminal(`${sudo ? 'sudo ' : ''}docker exec -it ${sh(name)} sh -c 'command -v bash >/dev/null && exec bash || exec sh'`, { title: `${name} (shell)` });
      return null;
    }
    if (verb === 'logs') {
      const name = checkName(arg);
      await ctx.openTab('docker', { title: `${name}`, state: { view: 'container', name }, server: true });
      return null;
    }
    if (verb.startsWith('p-')) {
      const list = (await projects(ctx)) || [];
      const p = list.find((x) => x.name === arg);
      if (!p) throw new Error(`No Compose project ${arg} here`);
      const cmd = { 'p-up': 'up -d', 'p-down': 'down', 'p-restart': 'restart', 'p-stop': 'stop', 'p-pull': 'pull' }[verb];
      if (verb === 'p-update') {
        await docker(ctx, composeCmd(p, 'pull --quiet').replace(/^docker /, ''));
        await docker(ctx, composeCmd(p, 'up -d --remove-orphans').replace(/^docker /, ''));
        return { kind: 'ok', text: `${p.name}: images pulled, containers up to date.` };
      }
      if (!cmd) throw new Error(`Unknown action ${verb}`);
      await docker(ctx, composeCmd(p, cmd).replace(/^docker /, ''));
      return { kind: 'ok', text: `${p.name}: ${cmd} done.` };
    }
    void tabState;
    throw new Error(`Unknown action ${action}`);
  } catch (err) {
    return { kind: 'error', text: explain(err).text };
  }
}

// ── The tab: everything on a server, or one container ─────────────────────

const tabs = new Map();
function tabOf(ctx) {
  const k = `${serverKey(ctx)}|${JSON.stringify(ctx.state || {})}`;
  if (!tabs.has(k)) tabs.set(k, { section: 'containers', note: null, tail: 300, find: '', showInspect: false, usage: null, pullRef: '', df: null, compose: null });
  return tabs.get(k);
}

async function renderTab(ctx) {
  if (!ctx || !ctx.connection) return '<div class="fp-empty">The server of this tab is not open anymore: open it again from the Docker panel.</div>';
  const t = tabOf(ctx);
  const state = ctx.state || {};
  const prod = !!ctx.connection.production;
  if (state.view === 'container') return STYLE + (await renderContainer(ctx, t, String(state.name), prod));
  const o = await overview(ctx);
  const head = `<div class="dk-head"><h2>Docker on ${esc(ctx.connection.name)}</h2>${prod ? '<span class="fp-badge warn">production</span>' : ''}<span class="fp-spacer"></span>${btn('refresh', `${icon('RefreshCw')} Read again`)}</div>`;
  if (o.problem) return `${STYLE}<div class="fp-stack">${head}<div class="fp-notice ${o.problem.kind === 'error' ? 'error' : 'warn'}">${esc(o.problem.text)}</div></div>`;
  const sec = (id, label) => btn(`section:${id}`, label, `aria-selected="${t.section === id}"`);
  const nav = `<div class="fp-tabs">${sec('containers', `Containers · ${o.list.length}`)}${sec('compose', `Compose${o.projects ? ' · ' + o.projects.length : ''}`)}${sec('images', 'Images')}${sec('volumes', 'Volumes')}${sec('networks', 'Networks')}${sec('cleanup', 'Disk and clean-up')}</div>`;
  let body = '';
  try {
    body = await renderSection(ctx, t, o, prod);
  } catch (err) {
    body = `<div class="fp-notice error">${esc(explain(err).text)}</div>`;
  }
  return `${STYLE}<div class="fp-stack">${head}${nav}${notice(t.note)}${body}</div>`;
}

async function renderSection(ctx, t, o, prod) {
  if (t.section === 'containers') {
    const rows = o.list.map((c) => containerRow(c, t.usage && t.usage[c.name], prod, 'containers')).join('');
    return `<div class="fp-row">${btn('usage', `${icon('Gauge')} CPU and memory`)}<input type="search" placeholder="Filter" data-filter="containers" style="flex:1"></div>
      ${o.list.length ? `<ul class="fp-list">${rows}</ul>` : '<div class="fp-empty">No containers on this server.</div>'}`;
  }
  if (t.section === 'compose') {
    if (o.projects === null) return '<div class="fp-notice warn">Docker Compose v2 (docker compose) is not installed on this server, so projects are not listed.</div>';
    if (!o.projects.length) return '<div class="fp-empty">No Compose projects here. A project shows once it was started with docker compose up.</div>';
    return o.projects
      .map((p) => {
        const members = o.list.filter((c) => c.project === p.name);
        const conf = (what) => (prod ? ` data-confirm="${esc(`${what} ${p.name} on a production server?`)}" data-confirm-label="${esc(what)}"` : '');
        return `<div class="fp-card fp-stack"><div class="dk-head"><b>${icon('Layers')} ${esc(p.name)}</b><span class="fp-muted">${esc(p.status)}</span><span class="fp-spacer"></span>
          ${btn(`p-up:${p.name}`, `${icon('Play')} Up`, conf('Start'))}${btn(`p-update:${p.name}`, `${icon('Download')} Update`, `data-confirm="Pull new images for ${esc(p.name)} and recreate the containers that changed?${prod ? ' This is a production server.' : ''}" data-confirm-label="Update"`)}${btn(`p-restart:${p.name}`, `${icon('RefreshCw')} Restart`, conf('Restart'))}${btn(`p-stop:${p.name}`, `${icon('Square')} Stop`, conf('Stop'))}${btn(`p-down:${p.name}`, `${icon('PowerOff')} Down`, `class="danger" data-confirm="Stop and remove the containers of ${esc(p.name)}? Named volumes stay.${prod ? ' This is a production server.' : ''}" data-confirm-label="Down"`)}</div>
          <div class="fp-hint">${p.files.map((f) => `<span class="fp-mono">${esc(f)}</span>`).join(', ')}${p.files[0] ? ` ${btn(`folder:${p.files[0].replace(/\/[^/]*$/, '') || '/'}`, `${icon('FolderOpen')} Open its folder`)}` : ''}</div>
          ${members.length ? `<ul class="fp-list">${members.map((c) => containerRow(c, null, prod)).join('')}</ul>` : ''}
          ${btn(`p-logs:${p.name}`, `${icon('ScrollText')} Log of all its services`)}
          ${t.compose && t.compose.name === p.name ? `<pre class="dk-log fp-mono">${esc(t.compose.text) || 'No log lines.'}</pre>` : ''}</div>`;
      })
      .join('');
  }
  if (t.section === 'images') {
    const imgs = jsonLines(await docker(ctx, "images --format '{{json .}}'"));
    const used = new Set(o.list.map((c) => c.image));
    const rows = imgs
      .map((m) => {
        const ref = m.Repository === '<none>' ? m.ID : `${m.Repository}:${m.Tag}`;
        const inUse = used.has(ref) || used.has(m.Repository) || used.has(m.ID);
        return `<tr data-filter-item="images"><td class="fp-mono">${esc(m.Repository)}</td><td class="fp-mono">${esc(m.Tag)}</td><td class="fp-mono">${esc(String(m.ID).replace(/^sha256:/, '').slice(0, 12))}</td><td>${esc(m.CreatedSince)}</td><td class="num">${esc(m.Size)}</td><td>${inUse ? '<span class="fp-badge ok">in use</span>' : ''}</td><td>${inUse ? '' : btn(`img-rm:${m.ID}`, icon('Trash2'), `class="danger" title="Remove" data-confirm="Remove the image ${esc(ref)}?" data-confirm-label="Remove"`)}</td></tr>`;
      })
      .join('');
    return `<div class="fp-row"><input name="pullRef" value="${esc(t.pullRef)}" placeholder="nginx:latest" class="fp-mono" style="flex:1">${btn('pull', `${icon('Download')} Pull`, 'class="primary"')}<input type="search" placeholder="Filter" data-filter="images" style="flex:1"></div>
      <div class="fp-table-box"><table><thead><tr><th>Image</th><th>Tag</th><th>ID</th><th>Made</th><th class="num">Size</th><th></th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="fp-muted">No images.</td></tr>'}</tbody></table></div>`;
  }
  if (t.section === 'volumes') {
    const vols = jsonLines(await docker(ctx, "volume ls --format '{{json .}}'"));
    const rows = vols
      .map((v) => `<tr data-filter-item="volumes"><td class="fp-mono">${esc(v.Name)}</td><td>${esc(v.Driver)}</td><td>${esc(v.Labels && /com\.docker\.compose\.project=([^,]+)/.test(v.Labels) ? RegExp.$1 : '')}</td><td>${btn(`vol-open:${v.Name}`, `${icon('FolderOpen')} Open`, 'title="Its folder on the server (often needs root to read)"')}${btn(`vol-rm:${v.Name}`, icon('Trash2'), `class="danger" title="Remove" data-confirm="Remove the volume ${esc(v.Name)} and the data in it? This cannot be undone.${prod ? ' This is a production server.' : ''}" data-confirm-label="Remove"`)}</td></tr>`)
      .join('');
    return `<input type="search" placeholder="Filter" data-filter="volumes"><div class="fp-table-box"><table><thead><tr><th>Volume</th><th>Driver</th><th>Project</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="fp-muted">No volumes.</td></tr>'}</tbody></table></div>`;
  }
  if (t.section === 'networks') {
    const nets = jsonLines(await docker(ctx, "network ls --format '{{json .}}'"));
    return `<div class="fp-table-box"><table><thead><tr><th>Network</th><th>Driver</th><th>Scope</th><th>ID</th></tr></thead><tbody>${nets.map((n) => `<tr><td class="fp-mono">${esc(n.Name)}</td><td>${esc(n.Driver)}</td><td>${esc(n.Scope)}</td><td class="fp-mono">${esc(String(n.ID).slice(0, 12))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // Disk and clean-up.
  const df = jsonLines(await docker(ctx, "system df --format '{{json .}}'"));
  const rows = df.map((d) => `<tr><td>${esc(d.Type)}</td><td class="num">${esc(d.TotalCount)}</td><td class="num">${esc(d.Active)}</td><td class="num">${esc(d.Size)}</td><td class="num">${esc(d.Reclaimable)}</td></tr>`).join('');
  const clean = (id, title, text, danger) => `<li><div class="fp-item-main"><div class="fp-item-title">${title}</div><div class="fp-item-sub">${text}</div></div>${btn(`prune:${id}`, 'Clean up', `${danger ? 'class="danger" ' : ''}data-confirm="${esc(`${title}? ${text}`)}" data-confirm-label="Clean up"`)}</li>`;
  return `<div class="fp-table-box"><table><thead><tr><th>What</th><th class="num">Total</th><th class="num">In use</th><th class="num">Size</th><th class="num">Can be freed</th></tr></thead><tbody>${rows}</tbody></table></div>
    <ul class="fp-list">
      ${clean('containers', 'Remove stopped containers', 'Containers that are not running; their volumes stay.', false)}
      ${clean('images', 'Remove dangling images', 'Untagged image layers left over from builds and updates.', false)}
      ${clean('images-all', 'Remove unused images', 'Every image no container uses: they are downloaded again when needed.', false)}
      ${clean('builder', 'Clear the build cache', 'What docker build kept to build faster.', false)}
      ${clean('volumes', 'Remove unused volumes', 'Volumes no container uses, with their data. This cannot be undone.', true)}
    </ul>`;
}

async function renderContainer(ctx, t, name, prod) {
  const list = await containers(ctx).catch((e) => ((t.note = { kind: 'error', text: explain(e).text }), []));
  const c = list.find((x) => x.name === name);
  if (!c) return `<div class="fp-stack">${notice(t.note)}<div class="fp-empty">No container ${esc(name)} on ${esc(ctx.connection.name)} now.</div>${btn('refresh', 'Read again')}</div>`;
  const raw = await docker(ctx, `logs --tail ${Number(t.tail) || 300} --timestamps ${sh(c.name)} 2>&1`).catch((e) => `(${explain(e).text})`);
  const find = t.find.trim().toLowerCase();
  const lines = String(raw)
    .split(/\r?\n/)
    .filter((l) => l && (!find || l.toLowerCase().includes(find)));
  const log = lines
    .map((l) => {
      const m = l.match(/^(\d{4}-\d\d-\d\dT[\d:.]+Z?)\s(.*)$/);
      const body = esc(m ? m[2] : l);
      const shown = find ? body.replace(new RegExp(esc(find).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (x) => `<mark>${x}</mark>`) : body;
      // A line that starts with its own date and time (MariaDB, nginx's error log…) is not given Docker's too.
      const own = m && /^\[?\d{4}[-/]\d\d[-/]\d\d[ T]\d\d:\d\d/.test(m[2]);
      return m && !own ? `<span class="ts">${esc(m[1].replace('T', ' ').slice(0, 19))}</span> ${shown}` : shown;
    })
    .join('\n');
  const insp = t.showInspect ? jsonValue(await docker(ctx, `inspect ${sh(c.name)}`).catch(() => '')) : null;
  const mounts = insp ? mountsOf(insp) : [];
  const env = insp ? envOf(insp) : [];
  const ports = shortPorts(c.ports);
  return `<div class="fp-stack">
    <div class="dk-head"><h2>${dot(c)} ${esc(c.name)}</h2><span class="fp-muted">${esc(c.image)} · ${esc(c.status)}</span><span class="fp-spacer"></span>${containerActions(c, prod, false)}${btn('inspect', `${icon('Info')} ${t.showInspect ? 'Hide details' : 'Details'}`)}${c.state !== 'running' ? btn(`remove:${c.name}`, `${icon('Trash2')} Remove`, `class="danger" data-confirm="Remove the container ${esc(c.name)}? Its volumes stay." data-confirm-label="Remove"`) : ''}</div>
    ${notice(t.note)}
    ${ports.length ? `<div class="fp-hint">Ports: ${esc(ports.join(', '))}${c.project ? ` · Compose project ${esc(c.project)}${c.service ? ' / ' + esc(c.service) : ''}` : ''}</div>` : c.project ? `<div class="fp-hint">Compose project ${esc(c.project)}${c.service ? ' / ' + esc(c.service) : ''}</div>` : ''}
    ${
      insp
        ? `<div class="fp-card fp-stack"><div class="fp-card-title">Folders it uses</div>${
            mounts.length
              ? `<div class="fp-table-box"><table><tbody>${mounts.map((m) => `<tr><td>${esc(m.type)}${m.name ? ` <span class="fp-mono fp-muted">${esc(m.name.slice(0, 20))}</span>` : ''}</td><td class="fp-mono">${esc(m.destination)}</td><td class="fp-mono">${esc(m.source)}</td><td>${m.rw ? '' : 'read-only'}</td><td>${m.source.startsWith('/') ? btn(`folder:${m.source}`, `${icon('FolderOpen')} Open`, 'title="Show it in the file pane"') : ''}</td></tr>`).join('')}</tbody></table></div>`
              : '<div class="fp-muted">None.</div>'
          }
          <div class="fp-card-title">Environment</div><div class="dk-kv fp-mono">${env.map((x) => `<span>${esc(x.key)}</span><span>${esc(x.value)}</span>`).join('') || '<span>None</span><span></span>'}</div></div>`
        : ''
    }
    <div class="fp-row"><input type="search" name="find" value="${esc(t.find)}" placeholder="Find in the log" style="flex:1"><select name="tail" data-action="tail" style="width:auto">${[100, 300, 1000, 5000].map((n) => `<option value="${n}" ${n === Number(t.tail) ? 'selected' : ''}>Last ${n} lines</option>`).join('')}</select>${btn('find', 'Find')}${btn('refresh', `${icon('RefreshCw')} Read again`, 'class="primary"')}</div>
    <pre class="dk-log fp-mono">${log || '<span class="fp-muted">No log lines.</span>'}</pre>
  </div>`;
}

FilePilotAPI.registerPanel('docker', {
  title: 'Docker',
  icon: 'Container',
  render: renderTab,
  async onAction(action, values, ctx) {
    if (!ctx || !ctx.connection) return true;
    const t = tabOf(ctx);
    t.note = null;
    if (!/^(section:|find$|tail$|inspect$|usage$|folder:|vol-open:|p-logs:)/.test(action)) forget(ctx);
    if (typeof values.pullRef === 'string') t.pullRef = values.pullRef.trim();
    if (typeof values.find === 'string') t.find = values.find;
    try {
      if (action === 'refresh') t.usage = null;
      else if (action.startsWith('section:')) t.section = action.slice(8);
      else if (action === 'usage') t.usage = await stats(ctx);
      else if (action === 'find') {
        /* the log is drawn again with it */
      } else if (action === 'tail') t.tail = [100, 300, 1000, 5000].includes(Number(values.tail)) ? Number(values.tail) : 300;
      else if (action === 'inspect') t.showInspect = !t.showInspect;
      else if (action.startsWith('folder:')) {
        await ctx.openFolder(action.slice(7));
        return false;
      } else if (action === 'pull') {
        if (!/^[a-z0-9][\w./:@-]*$/i.test(t.pullRef)) throw new Error('Write an image, e.g. nginx:latest or ghcr.io/owner/app:1.2');
        await docker(ctx, `pull --quiet ${sh(t.pullRef)}`);
        t.note = { kind: 'ok', text: `Pulled ${t.pullRef}.` };
      } else if (action.startsWith('img-rm:')) {
        const id = action.slice(7);
        if (!/^(sha256:)?[0-9a-f]{12,64}$/.test(id)) throw new Error('Not an image id');
        await docker(ctx, `image rm ${sh(id)}`);
        t.note = { kind: 'ok', text: 'Image removed.' };
      } else if (action.startsWith('vol-rm:')) {
        const name = checkName(action.slice(7), 'volume');
        await docker(ctx, `volume rm ${sh(name)}`);
        t.note = { kind: 'ok', text: `Volume ${name} removed.` };
      } else if (action.startsWith('vol-open:')) {
        const name = checkName(action.slice(9), 'volume');
        const info = jsonValue(await docker(ctx, `volume inspect ${sh(name)}`));
        const where = Array.isArray(info) && info[0] && info[0].Mountpoint;
        if (!where) throw new Error('Docker did not say where this volume is');
        await ctx.openFolder(String(where)).catch(() => {
          throw new Error(`${where} could not be opened: Docker's folders often need root to read. Open it with sudo in the terminal.`);
        });
        return false;
      } else if (action.startsWith('prune:')) {
        const what = action.slice(6);
        const cmd = { containers: 'container prune -f', images: 'image prune -f', 'images-all': 'image prune -a -f', builder: 'builder prune -f', volumes: 'volume prune -f' }[what];
        if (!cmd) throw new Error('Unknown clean-up');
        const out = await docker(ctx, cmd);
        const freed = String(out).match(/Total reclaimed space:\s*(.+)/i);
        t.note = { kind: 'ok', text: `Done${freed ? `: ${freed[1].trim()} freed` : ''}.` };
      } else if (action.startsWith('p-logs:')) {
        const p = ((await projects(ctx)) || []).find((x) => x.name === action.slice(7));
        if (!p) throw new Error('That project is not here anymore');
        t.compose = { name: p.name, text: String(await docker(ctx, composeCmd(p, 'logs --tail 200 --timestamps --no-color 2>&1').replace(/^docker /, ''))).trim() };
      } else {
        const said = await act(action, ctx, ctx.state);
        if (said) t.note = said;
        if (action.startsWith('remove:') && said && said.kind === 'ok') t.note = { kind: 'ok', text: `${said.text} You can close this tab.` };
      }
    } catch (err) {
      t.note = { kind: 'error', text: explain(err).text };
    }
    return true;
  },
});

// ── Workflow steps ────────────────────────────────────────────────────────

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

if (typeof module !== 'undefined') module.exports = { esc, sh, jsonLines, jsonValue, toContainer, shortPorts, toProjects, composeCmd, explain, mountsOf, envOf, checkName };
