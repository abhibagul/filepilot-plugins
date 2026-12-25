// The overview: containers, CPU, memory and disk over time, what needs a look, every container, what happened.

import { plural } from '../../../shared/format.js';
import { btn, esc } from '../../../shared/html.js';
import { groupEvents, shortPorts } from './parse.js';
import { clock, human, nsText, problemOf, shortState, span, toneOf } from './words.js';
import { extras, hist, useSudo } from './docker.js';
import { SVG, noContainers, spark, toneDot } from './kit.js';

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

export async function drawOverview(ctx, ws, o) {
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
