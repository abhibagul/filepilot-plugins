// The Tor side panel.

import { esc, icon } from '../../../shared/html.js';
import { BROWSER_PORT, PANEL, SERVICE_PORT, changedScope, checkAddress, chosen, get, newAddress, save, scope, start, state, stop } from './tor.js';

const switchHtml = (/** @type {boolean} */ on, /** @type {string} */ label, /** @type {string} */ action, disabled = false) =>
  `<button class="fp-switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-action="${action}"${disabled ? ' disabled' : ''}></button>`;

const SOURCE_TEXT = {
  browser: `Tor Browser’s Tor (port ${BROWSER_PORT}): keep Tor Browser open.`,
  service: `The Tor service on this computer (port ${SERVICE_PORT}).`,
  own: 'Tor started by FilePilot; it stops when FilePilot closes.',
  there: 'A Tor that was already running on this port (FilePilot did not start it, so it keeps running when Tor is turned off).',
};

async function render() {
  const sc = await scope();
  const ch = await chosen();
  const list = await FilePilotAPI.connections();
  const on = state.phase === 'on' || state.phase === 'starting';
  // Tor failed while it was on: the route stays (its connections wait), so it can still be turned off.
  const held = state.phase === 'error' && (await get('on')) === 'true';
  const head =
    held
      ? `<div class="fp-row">${icon('CircleAlert')}<h2 style="margin:0">Tor is not running</h2></div><div class="fp-hint">The connections it carries wait until it runs again, or until you turn it off.</div>`
      : state.phase === 'on'
      ? `<div class="fp-row">${icon('CircleCheck')}<h2 style="margin:0">Tor is on</h2><span class="fp-badge ok"><span class="fp-dot ok"></span> Protected</span></div>`
      : state.phase === 'starting'
        ? `<div class="fp-row">${icon('RefreshCw')}<h2 style="margin:0">Starting Tor… ${state.percent}%</h2></div><div class="fp-hint">${esc(state.text)}</div>`
        : `<div class="fp-row">${icon('Waypoints')}<h2 style="margin:0">Tor is off</h2></div>`;
  const addr =
    state.phase === 'on'
      ? `<div class="fp-grid">
          <div class="fp-stat"><span class="fp-stat-value fp-mono">${esc(state.ip || '…')}</span><span class="fp-stat-label">${state.isTor === false ? 'Not a Tor address!' : 'Servers see this address'}</span></div>
          <div class="fp-stat"><span class="fp-stat-value">${sc === 'all' ? 'All' : ch.length}</span><span class="fp-stat-label">${sc === 'all' ? 'connections through Tor' : `connection${ch.length === 1 ? '' : 's'} through Tor`}</span></div>
        </div>`
      : '';
  const buttons = on
    ? `<div class="fp-row">
        <button class="primary" data-action="new" ${state.phase !== 'on' || state.busy ? 'disabled' : ''}>${icon('RefreshCw')} New address</button>
        <button data-action="check" ${state.phase !== 'on' ? 'disabled' : ''}>${icon('Search')} Check</button>
        <span class="fp-spacer"></span>
        <button data-action="off" ${state.busy ? 'disabled' : ''}>${icon('Power')} Turn off</button>
      </div>`
    : `<div class="fp-row"><button class="primary" data-action="on" ${state.busy ? 'disabled' : ''}>${icon('Power')} ${held ? 'Try again' : 'Turn Tor on'}</button>${
        held ? `<span class="fp-spacer"></span><button data-action="off" ${state.busy ? 'disabled' : ''}>${icon('Power')} Turn off</button>` : ''
      }</div>`;
  const problem = state.problem
    ? `<div class="fp-notice error">${icon('CircleAlert')}<div>${esc(state.problem)}${/not on this computer|Tor Browser is not open/.test(state.problem) ? ' <a href="https://www.torproject.org/download/">torproject.org/download</a>' : ''}</div></div>`
    : '';
  const note = state.note ? `<div class="fp-notice info">${icon('Info')}<div>${esc(state.note)}</div></div>` : '';
  const rows = list
    .map((c) => {
      const through = sc === 'all' ? c.routable : ch.includes(c.id);
      return `<li><div class="fp-item-main"><div class="fp-item-title">${esc(c.name)}</div><div class="fp-item-sub">${esc(c.protocol.toUpperCase())}${c.routable ? '' : ' · cannot go through Tor'}</div></div>
        ${switchHtml(through, `${c.name} through Tor`, `conn:${esc(c.id)}`, sc === 'all' || !c.routable)}</li>`;
    })
    .join('');
  return `${head}${problem}${note}
    <div class="fp-card">
      ${state.source ? `<div class="fp-hint">${esc(SOURCE_TEXT[state.source] || '')}</div>` : '<div class="fp-hint">Servers see a Tor address instead of yours, for the connections you choose.</div>'}
      ${addr}
      ${buttons}
    </div>
    <div class="fp-card">
      <div class="fp-between"><div class="fp-card-title">All connections</div>${switchHtml(sc === 'all', 'All connections through Tor', 'scope')}</div>
      <div class="fp-hint">${sc === 'all' ? 'Every connection goes through Tor while it is on, also new ones.' : 'Only the ones switched on below.'}</div>
      ${list.length ? `<ul class="fp-list">${rows}</ul>` : '<div class="fp-hint">No saved connections yet.</div>'}
    </div>
    <div class="fp-notice warn">${icon('TriangleAlert')}<div>While Tor is on, these connections never connect without it: if Tor is not running they wait. Many hosts block Tor addresses; if a server refuses, switch that connection off here. Tor is slower than your own connection.</div></div>`;
}

FilePilotAPI.registerPanel(PANEL, {
  title: 'Tor',
  icon: 'Waypoints',
  render,
  onAction: async (action) => {
    state.note = null;
    if (action === 'on') await start();
    else if (action === 'off') await stop();
    else if (action === 'new') await newAddress().catch((e) => (state.note = String(e.message || e)));
    else if (action === 'check') {
      await checkAddress();
    } else if (action === 'scope') {
      await save('scope', (await scope()) === 'all' ? 'chosen' : 'all');
      await changedScope();
    } else if (action.startsWith('conn:')) {
      const id = action.slice(5);
      const list = await chosen();
      await save('chosen', list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
      await changedScope();
    }
  },
});
