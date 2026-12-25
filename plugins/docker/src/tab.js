// The tab: its bar of tabs, and drawing the one that is open.

import { btn, esc, notice } from '../../../shared/html.js';
import { explain } from './parse.js';
import { toneOf } from './words.js';
import { drawRun, freshRun } from './run.js';
import { KEEP_MS, snapshot } from './docker.js';
import { STYLE } from './style.js';
import { SVG, guardProduction, noSsh, problemCard, toneDot } from './kit.js';
import { following, keepFollowing, openTab, pending, restoreWs, saveWs, tabOf, tickAt, wsOf } from './workspace.js';
import { drawOverview } from './overview.js';
import { drawContainer } from './container.js';
import { drawProject } from './compose.js';
import { drawStorage } from './storage.js';
import { drawActivity } from './activity.js';
import { tabAction } from './actions.js';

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
export const LOOKS = /^(tab:|close:|open:|open-details:|open-project:|tool:|view:|seg:|follow$|level:|tail$|show-env:|hide-env:|collapse:|since$|run-(add|rm|envpath|envfile-x|reset|check|image|like)|yfile$|noop$|files:|folder:|vol-open:)/;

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
