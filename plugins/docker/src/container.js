// A container: its live strip, log, details, environment, processes and health checks.

import { plural } from '../../../shared/format.js';
import { btn, esc, notice } from '../../../shared/html.js';
import { envOf, explain, ioPair, jsonLines, jsonValue, mountsOf, parseLog, parseTop, sh, shortPorts, toStats } from './parse.js';
import { clock, human, nsText, problemOf, span, toneOf } from './words.js';
import { RESTARTS } from './run.js';
import { docker, parts } from './docker.js';
import { ICONS, SVG, spark, stateCard, stateWords, toneDot } from './kit.js';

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

export const VIEWS = ['log', 'details', 'env', 'top', 'health'];

export async function drawContainer(ctx, ws, t, o) {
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
