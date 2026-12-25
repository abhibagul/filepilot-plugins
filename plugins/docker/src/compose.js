// A Compose project: its services, their log, its compose.yaml (checked, with what applying would change).

import { plural } from '../../../shared/format.js';
import { btn, esc } from '../../../shared/html.js';
import { OWN_TIME, b64, composeCmd, dryRunPlan, explain, jsonLines, levelOf, linesChanged, sh, shortPorts, toStats } from './parse.js';
import { clock, human, problemOf, shortState, toneOf } from './words.js';
import { docker, extraKept, hist, parts } from './docker.js';
import { ICONS, SVG, spark, stateCard, toneDot } from './kit.js';

const SVC_COLORS = ['var(--fp-info)', 'var(--fp-ok)', 'var(--fp-warn)', '#a855f7', '#ec4899', '#14b8a6'];

export async function drawProject(ctx, ws, t, o) {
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
export async function checkYaml(ctx, p, file, text, members = []) {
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
export async function saveYaml(ctx, t, text) {
  const now = String(await ctx.ssh(`head -c 524288 -- ${sh(t.file)} 2>&1`));
  if (now !== t.base) throw new Error('The file changed on the server since you opened it: read it again (↻) before saving.');
  await ctx.ssh(`cp -p -- ${sh(t.file)} ${sh(`${t.file}.bak`)} && printf %s ${sh(b64(text))} | base64 -d > ${sh(t.file)}`).catch((e) => {
    throw new Error(/Permission denied/i.test(String(e.message)) ? `FilePilot may not write ${t.file} (permission denied): change its owner, or edit it with sudo in the terminal.` : explain(e).text);
  });
  t.base = text;
  t.yaml = text;
}
