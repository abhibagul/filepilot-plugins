// Images, volumes and networks; the disk and clean-up.

import { plural } from '../../../shared/format.js';
import { btn, esc } from '../../../shared/html.js';
import { human } from './words.js';
import { storage } from './docker.js';
import { SVG } from './kit.js';

export async function drawStorage(ctx, ws, t, o) {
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
