// What happened on the server: a container's name opens its tab (an image's is only said).

import { plural } from '../../../shared/format.js';
import { btn, esc } from '../../../shared/html.js';
import { EVENT_FILTER, describeEvent, jsonLines } from './parse.js';
import { clock } from './words.js';
import { docker } from './docker.js';
import { SVG, toneDot } from './kit.js';

export async function drawActivity(ctx, ws, t) {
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
