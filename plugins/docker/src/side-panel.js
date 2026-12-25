// The Docker side panel: the containers of the server you are on.

import { btn, esc, notice } from '../../../shared/html.js';
import { jsonLines, shortPorts, toStats } from './parse.js';
import { human, problemOf, shortState, toneOf } from './words.js';
import { aboutKept, docker, extraKept, forget, record, serverKey, snapshot, storeKept } from './docker.js';
import { STYLE } from './style.js';
import { SVG, noContainers, noSsh, problemCard, toneDot } from './kit.js';
import { pending, spaces, tabOf } from './workspace.js';
import { act } from './actions.js';
import { openFiles } from './connection.js';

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
