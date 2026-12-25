// The Tor side panel: off, connecting, on, waiting for Tor, a server that refuses Tor; FilePilot's own Tor's settings.

import { plural } from '../../../shared/format.js';
import { esc, icon } from '../../../shared/html.js';
import { BRIDGE_KINDS, COUNTRIES, cleanCountries, countryName, folderOf, homePoint, parseBridges, stagesOf } from './parse.js';
import { STYLE, dot, onion, ripple, sw, worldMap } from './look.js';
import { countryPoint } from './world.js';
import {
  BROWSER_PORT,
  PANEL,
  SERVICE_PORT,
  TRIES,
  backOnTor,
  canTry,
  changedScope,
  checkAddress,
  chosen,
  except,
  exitCountries,
  get,
  goDirect,
  lyrebird,
  newAddress,
  recheck,
  restartOwn,
  save,
  scope,
  start,
  state,
  stop,
  torProgram,
  tryOthers,
} from './tor.js';

/** What the panel shows: the main view, or FilePilot's own Tor's settings (with what is changed, not saved yet). */
let view = 'main';
let draft = null;

const SOURCE_TEXT = {
  browser: 'Tor Browser’s Tor',
  service: 'The Tor service on this computer',
  own: 'FilePilot’s own Tor',
  there: 'A Tor that was already running',
};
const PROTOCOL = (p) => String(p || '').toUpperCase();
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** Where "you" are on the map: roughly, by this computer's time zone (its address is never looked up). */
const HOME = (() => {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const year = new Date().getFullYear();
    // Its standard time (not summer time): the larger offset of January's and July's.
    const standard = Math.max(new Date(year, 0, 1).getTimezoneOffset(), new Date(year, 6, 1).getTimezoneOffset());
    return { ...homePoint(zone, standard), zone };
  } catch {
    return { ...homePoint('', 0), zone: '' };
  }
})();

const TRADEMARK = '<p class="tor-small">Tor and the onion logo are trademarks of <a href="https://www.torproject.org">The Tor Project</a>. This plugin is not endorsed by it.</p>';

/** What is on this computer, for the "off" view (asked again after half a minute). */
let found = { at: 0, text: '' };
async function foundText() {
  if (Date.now() - found.at < 30000) return found.text;
  let text;
  if (await FilePilotAPI.probeProxy(BROWSER_PORT).catch(() => false)) text = 'Tor Browser is open: its Tor is used.';
  else if (await FilePilotAPI.probeProxy(SERVICE_PORT).catch(() => false)) text = 'A Tor service answers on port 9050: it is used.';
  else {
    const { tor } = await torProgram().catch(() => ({ tor: null }));
    text = tor ? `Found Tor${/Tor Browser/i.test(tor.path) ? ' in Tor Browser' : ''}, which FilePilot starts for you.` : 'No Tor found yet: install Tor Browser, or choose tor.exe in this plugin’s settings.';
  }
  found = { at: Date.now(), text };
  return text;
}

function head(pill) {
  return `<div class="tor-head">${onion(30)}<h1>Tor</h1>${pill}</div>`;
}
const pill = (tone, text) => `<span class="tor-pill ${tone}">${dot(tone === 'on' ? 'ok' : tone === 'wait' ? 'warn' : tone === 'go' ? 'go' : 'off')}${esc(text)}</span>`;

/** One saved connection: whether Tor carries it, and how it is doing. */
function connectionRow(c, sc, ch, ex, phase) {
  if (!c.routable) return `<li>${dot('off')}<span class="tor-name"><b>${esc(c.name)}</b><small>${esc(PROTOCOL(c.protocol))} · cannot go through Tor</small></span><span class="tor-small">Directly</span></li>`;
  const toggle = sc === 'all' ? '' : sw(ch.includes(c.id), esc(`${c.name} through Tor`), `conn:${esc(c.id)}`);
  if (sc === 'all' && ex.includes(c.id)) {
    return `<li>${dot('off')}<span class="tor-name"><b>${esc(c.name)}</b><small>Directly, after Tor was refused</small></span><button class="small" data-action="back:${esc(c.id)}">Back on Tor</button></li>`;
  }
  if (sc !== 'all' && !ch.includes(c.id)) return `<li>${dot('off')}<span class="tor-name"><b>${esc(c.name)}</b><small>${esc(PROTOCOL(c.protocol))} · directly</small></span>${toggle}</li>`;
  const live = phase === 'on' || phase === 'waiting' || phase === 'starting';
  if (live && c.failure) {
    const tryIt = phase === 'on' && canTry() ? `<button class="tor-link" data-action="try:${esc(c.id)}">Try other addresses</button>` : '';
    return `<li>${dot('warn')}<span class="tor-name"><b>${esc(c.name)}</b><small class="warn" title="${esc(c.failure)}">Refused through Tor</small></span>${tryIt}${toggle}</li>`;
  }
  const waits = phase === 'waiting' || phase === 'starting';
  const tone = !live ? 'off' : c.open ? (waits ? 'warn' : 'ok') : 'off';
  const sub = !live ? `${PROTOCOL(c.protocol)} · through Tor once it is on` : c.open ? (waits ? 'waiting for Tor' : `${PROTOCOL(c.protocol)} · open, through Tor`) : `${PROTOCOL(c.protocol)} · through Tor when opened`;
  return `<li>${dot(tone)}<span class="tor-name"><b>${esc(c.name)}</b><small class="${tone === 'warn' ? 'warn' : ''}">${esc(sub)}</small></span>${toggle}</li>`;
}

function connections(list, sc, ch, ex, phase) {
  const rows = list.map((c) => connectionRow(c, sc, ch, ex, phase)).join('');
  const count = sc === 'all' ? (ex.length ? `All but ${ex.length}` : 'All connections') : 'All connections';
  return `<section class="fp-stack" style="gap:8px">
    <div class="tor-row"><h3 class="tor-cap grow">Through Tor</h3><span class="tor-soft">${count}</span>${sw(sc === 'all', 'All connections through Tor', 'scope')}</div>
    ${list.length ? `<ul class="tor-list">${rows}</ul>` : '<p class="tor-small">No saved connections yet.</p>'}
    <p class="tor-small">${sc === 'all' ? 'Every connection goes through Tor while it is on, new ones too.' : 'Only the ones switched on here.'}</p>
  </section>`;
}

function offView(problem, foundLine, source) {
  const options = [
    ['auto', 'Automatic (the best found)'],
    ['browser', 'Tor Browser’s'],
    ['service', 'A Tor service (9050)'],
    ['own', 'FilePilot’s own'],
  ];
  return `<section class="tor-card tor-hero">
    ${onion(76)}
    <h2>Connect to Tor</h2>
    <p class="tor-soft">Servers see a Tor address instead of yours, for the connections you choose below.</p>
    ${problem}
    <button class="tor-go" data-action="on" ${state.busy ? 'disabled' : ''}>${icon('Power')} Connect</button>
    <label class="tor-row" style="width:100%;text-align:left"><span class="grow tor-soft">Which Tor</span>
      <select name="source" data-action="source" style="width:auto">${options.map(([v, l]) => `<option value="${v}" ${v === source ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <p class="tor-small">${esc(foundLine)} <button class="tor-link" data-action="own-settings">FilePilot’s own Tor…</button></p>
  </section>`;
}

async function connectingView() {
  const own = state.source === 'own';
  const steps = stagesOf(state.percent, own)
    .map((s) => `<li class="${s.state}">${s.state === 'done' ? `<span style="color:var(--fp-ok)">${icon('Check')}</span>` : s.state === 'now' ? `<span style="color:var(--tp-text)">${icon('LoaderCircle')}</span>` : `<span style="color:var(--fp-muted)">${icon('Circle')}</span>`}<span class="grow">${esc(s.label)}</span></li>`)
    .join('');
  const waiting = (await carriedOpen()).length;
  return `<section class="tor-card">
      <div style="align-self:center">${ripple('go', 132)}</div>
      <div class="tor-row"><h2 class="grow">Connecting to Tor</h2><span class="tor-ip" style="font-size:15px;color:var(--tp-text)">${state.percent}%</span></div>
      <div class="tor-bar" role="progressbar" aria-label="Connecting to Tor" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${state.percent}"><i style="width:${Math.max(3, state.percent)}%"></i></div>
      <ol class="tor-steps">${steps}</ol>
      ${state.line ? `<p class="tor-log">${esc(state.line)}</p>` : ''}
      <button class="tor-alt" data-action="off">Cancel</button>
    </section>
    ${waiting ? `<div class="tor-card" style="flex-direction:row;align-items:center;gap:10px;padding:12px">${dot('warn')}<span><b>${plural(waiting, 'connection')} wait${waiting === 1 ? 's' : ''} for Tor.</b> <span class="tor-soft">They do not go out with your own address meanwhile.</span></span></div>` : ''}
    <div class="tor-card" style="border-style:dashed;gap:6px;padding:12px"><b>Taking long?</b><span class="tor-soft">The network you are on may block Tor. A bridge reaches Tor in a way that is harder to block.</span><button class="tor-link" style="align-self:flex-start" data-action="own-settings">Use a bridge</button></div>`;
}

async function carriedOpen() {
  const all = await FilePilotAPI.connections().catch(() => []);
  const sc = await scope();
  const ch = await chosen();
  const ex = await except();
  return all.filter((c) => c.routable && c.open !== false && (sc === 'all' ? !ex.includes(c.id) : ch.includes(c.id)));
}

function onView(carriedCount) {
  const exit = state.exit;
  const since = state.events.find((e) => e.text === 'Tor is on');
  return `<div class="tor-row" style="gap:14px">${ripple('on', 84)}<span class="tor-name"><b style="font-size:14px;white-space:normal">Your connections go through Tor</b><small>${since ? `Since ${esc(clock(since.at))} · ` : ''}${plural(carriedCount, 'connection')}</small></span></div>
    <section class="tor-card">
      <p class="tor-cap">Servers see</p>
      ${worldMap(HOME, exit ? countryPoint(exit.country) : null, esc(`Map: from you (placed by your time zone${HOME.zone ? `, ${HOME.zone}` : ''}) through 2 Tor relays to the exit${exit ? ` in ${exit.countryName}` : ''}`), mapTips(exit))}
      <div class="fp-stack" style="gap:2px"><span class="tor-ip">${esc(state.ip || '…')}</span>
        <span class="tor-soft">${state.isTor === false ? '<b style="color:var(--fp-error)">Not a Tor address!</b>' : exit ? `${esc(exit.countryName)}${exit.nickname ? ` · exit relay <b>${esc(exit.nickname)}</b>` : ''}` : 'A Tor exit'}</span></div>
      <div class="tor-path"><span title="Placed on the map by your computer’s time zone: your address is never looked up"><i class="d"></i>You</span>${icon('ArrowRight')}<span class="t"><i class="d r"></i>2 relays</span>${icon('ArrowRight')}<span class="t"><i class="d x"></i>${exit ? `Exit in ${esc(exit.countryName)}` : 'Exit'}</span>${icon('ArrowRight')}<span>Servers</span></div>
      <div class="tor-row"><button class="tor-go grow" style="height:38px;font-size:13px" data-action="new" ${state.busy ? 'disabled' : ''}>${icon('RefreshCw')} New address</button><button class="tor-alt" data-action="check">Check</button></div>
      <div class="tor-row" style="border-top:1px solid var(--fp-border);padding-top:10px"><span class="grow tor-small">${esc(SOURCE_TEXT[state.source] || 'Tor')}${state.checked ? ` · checked ${esc(clock(state.checked))}` : ''}</span><button class="tor-link" data-action="own-settings">Exit country</button></div>
    </section>`;
}

/**
 * What each point of the map says on hover or focus: a title, a line under it, a colour, tags, then rows
 * ("Label\tvalue"; a line without a tab is a note). The exit's from the Tor Project's list of relays.
 */
function mapTips(exit) {
  const drawn = 'Tor chose it and does not say which, so it is drawn on the way.';
  const relay = '#9A63BC';
  return {
    you: {
      title: 'You',
      sub: 'Where your connection starts',
      tone: 'info',
      draw: { kind: 'you', zone: HOME.zone },
      lines: [HOME.zone && `Placed by\t${HOME.zone}`, 'Roughly, by your time zone. Your address is never looked up, and servers never see it.'].filter(Boolean),
    },
    relays: [
      { title: '1st relay', sub: 'Guard · the way in', tone: relay, draw: { kind: 'relay', at: 1, knows: 'your address', not: 'where you connect' }, lines: ['Knows\tyour address', 'Doesn’t know\twhere you connect', drawn] },
      { title: '2nd relay', sub: 'Middle · in between', tone: relay, draw: { kind: 'relay', at: 2, knows: 'only the relays beside it', not: 'you, or where you connect' }, lines: ['Knows\tonly the relays beside it', 'Doesn’t know\tyour address, where you connect', drawn] },
    ],
    exit: exit
      ? {
          title: exit.nickname || 'Exit relay',
          sub: `Exit relay · ${exit.countryName}`,
          tone: 'ok',
          tags: exit.flags || [],
          draw: { kind: 'exit', ip: state.ip, speed: exit.speed, since: exit.since, network: exit.network, as: exit.as },
          lines: [
            state.ip && `Address\t${state.ip}`,
            exit.network && `Network\t${exit.network}${exit.as ? ` (${exit.as})` : ''}`,
            exit.since && `Relay since\t${exit.since}`,
            exit.speed && `Speed\t${(exit.speed / 1e6).toFixed(1)} MB/s`,
            'Servers see this address.',
          ].filter(Boolean),
        }
      : null,
  };
}

async function waitingView(problem) {
  const open = (await carriedOpen()).length;
  const what = state.lost || (problem ? 'Tor is not running' : 'Tor stopped');
  const events = state.events.map((e) => `<li><span class="tor-ip" style="font-size:11.5px;color:var(--fp-muted)">${esc(clock(e.at))}</span><span class="grow">${esc(e.text)}</span></li>`).join('');
  return `<section class="tor-card warn">
      <div class="tor-row" style="align-items:flex-start;gap:10px"><span style="color:var(--fp-warn)">${icon('TriangleAlert')}</span><span class="fp-stack" style="gap:4px"><h2>${esc(what)}</h2>
        <p class="tor-soft">${problem ? `${esc(problem)} ` : state.port ? `It stopped answering on port ${state.port}. ` : ''}<b>${open ? plural(open, 'connection') : 'The connections it carries'} wait${open === 1 ? 's' : ''}</b>: they do not go out with your own address.</p></span></div>
      <button class="tor-go" data-action="own" ${state.busy ? 'disabled' : ''}>${state.source === 'own' ? 'Start FilePilot’s own Tor again' : 'Start FilePilot’s own Tor'}</button>
      <button class="tor-alt" data-action="off" ${state.busy ? 'disabled' : ''}>Turn Tor off: connect directly</button>
      <p class="tor-small">${state.source === 'browser' ? 'Or open Tor Browser again: FilePilot notices within 10 seconds and the connections carry on. ' : 'FilePilot asks Tor again every 10 seconds. '}<button class="tor-link" data-action="recheck">Check now</button></p>
    </section>
    ${events ? `<section class="fp-stack" style="gap:8px"><h3 class="tor-cap">What happened</h3><ul class="tor-list">${events}</ul></section>` : ''}`;
}

/** What "Try other addresses" found: each address tried, and each server's answer. */
function triedView(t) {
  const rounds = t.rounds
    .map((r, i) => {
      const ok = t.ids.filter((id) => t.results[id] && t.results[id][i]).length;
      const said = t.ids.length === 1 ? (ok ? '<b style="color:var(--fp-ok)">worked</b>' : '<b style="color:var(--fp-error)">refused</b>') : `${ok} of ${t.ids.length} worked`;
      return `<li><span class="tor-ip" style="font-size:12px;width:118px">${esc(r.ip || '?')}</span><span class="grow tor-soft">${esc(r.country || '')}</span><span>${said}</span></li>`;
    })
    .join('');
  const refused = t.ids.filter((id) => (t.results[id] || []).length && !t.results[id].some(Boolean));
  const worked = t.ids.filter((id) => (t.results[id] || []).some(Boolean));
  const names = (ids) => ids.map((id) => t.names[id]).join(', ');
  const verdict = refused.length
    ? `<div class="fp-stack" style="gap:6px;border-top:1px solid var(--fp-border);padding-top:12px">
        <h2>${esc(names(refused))} ${refused.length === 1 ? 'refuses' : 'refuse'} Tor</h2>
        <p class="tor-soft">${refused.length === 1 ? 'Its host' : 'Their hosts'} most likely block${refused.length === 1 ? 's' : ''} Tor addresses, as many shared hosts do. An unusual port (an SSH port like 65002) is also allowed by fewer Tor exits.</p>
        ${t.errors[refused[0]] ? `<p class="tor-small">${esc(t.errors[refused[0]])}</p>` : ''}
      </div>
      <button class="tor-go" data-action="direct">Let ${refused.length === 1 ? 'it' : 'them'} connect directly</button>
      <p class="tor-small" style="margin-top:-4px">With your own address. Every other connection stays on Tor, new ones too.</p>
      <div class="tor-row"><button class="tor-alt grow" data-action="try-more">Try ${TRIES} more</button><button class="tor-alt grow" data-action="keep">Keep ${refused.length === 1 ? 'it' : 'them'} on Tor</button></div>`
    : '';
  const fine = worked.length ? `<p class="tor-soft">${icon('Check')} ${esc(names(worked))} worked through Tor${t.rounds.length > 1 && worked.length === 1 ? `, on the ${ordinal(firstOk(t, worked[0]) + 1)} address` : ''}.</p>` : '';
  return `<section class="tor-card">
    <p class="tor-cap">${t.running ? 'Trying other Tor addresses…' : `Tried ${plural(t.rounds.length, 'Tor address', 'Tor addresses')}`}</p>
    <ul class="tor-steps" style="gap:6px">${rounds || '<li class="next">Asking Tor for a new address…</li>'}</ul>
    ${t.running ? '' : fine + verdict}
    ${!t.running && !refused.length ? '<button class="tor-alt" data-action="keep">Done</button>' : ''}
  </section>`;
}
const firstOk = (t, id) => (t.results[id] || []).findIndex(Boolean);
const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

async function mainView() {
  const sc = await scope();
  const ch = await chosen();
  const ex = await except();
  const list = await FilePilotAPI.connections().catch(() => []);
  // Tor failed while it was on: the route stays (its connections wait), so it can still be turned off.
  const held = state.phase === 'error' && (await get('on')) === 'true';
  const problem = state.problem && !held ? `<div class="fp-notice error" style="text-align:left">${icon('CircleAlert')}<div>${esc(state.problem)}${/not on this computer|Tor Browser is not open/.test(state.problem) ? ' <a href="https://www.torproject.org/download/">torproject.org/download</a>' : ''}</div></div>` : '';
  const note = state.note ? `<div class="fp-notice info">${icon('Info')}<div>${esc(state.note)}</div></div>` : '';
  let top;
  let pillHtml;
  if (state.phase === 'on') {
    pillHtml = pill('on', 'Connected');
    const carriedCount = list.filter((c) => c.routable && (sc === 'all' ? !ex.includes(c.id) : ch.includes(c.id))).length;
    top = `${onView(carriedCount)}${state.tried ? triedView(state.tried) : ''}`;
  } else if (state.phase === 'starting') {
    pillHtml = pill('go', 'Connecting');
    top = await connectingView();
  } else if (state.phase === 'waiting' || held) {
    pillHtml = pill('wait', held ? 'Not running' : 'Waiting for Tor');
    top = await waitingView(held ? state.problem : '');
  } else {
    pillHtml = pill('', 'Off');
    top = offView(problem, await foundText(), (await get('source')) || 'auto');
  }
  const foot =
    state.phase === 'on'
      ? `<div class="tor-row"><span class="grow tor-small">FilePilot asks every 30 s that Tor still answers.</span><button class="tor-alt" style="padding:0 14px" data-action="off" ${state.busy ? 'disabled' : ''}>${icon('Power')} Turn off</button></div>`
      : state.phase === 'off' || (state.phase === 'error' && !held)
        ? `<div class="tor-card" style="flex-direction:row;gap:10px;padding:12px"><span style="color:var(--tp-text)">${icon('Lock')}</span><span class="tor-soft">While Tor is on, these never go out without it: if Tor stops, they wait.</span></div>${TRADEMARK}`
        : '';
  return `${head(pillHtml)}${note}${top}${connections(list, sc, ch, ex, state.phase === 'error' && held ? 'waiting' : state.phase)}${foot}`;
}

// ── FilePilot's own Tor: exit countries and bridges ──────────────────────

async function ownView() {
  const d = draft;
  const running = state.source === 'own' && state.phase !== 'off';
  const chips = d.countries.map((c) => `<span class="tor-chip">${esc(countryName(c))}<button data-action="country-rm:${esc(c)}" aria-label="${esc(`Remove ${countryName(c)}`)}">×</button></span>`).join('');
  const left = COUNTRIES.filter((c) => !d.countries.includes(c)).sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const add = `<select name="country" data-action="country-add" aria-label="Add a country" style="width:auto;border-radius:999px"><option value="">+ Add a country</option>${left.map((c) => `<option value="${c}">${esc(countryName(c))}</option>`).join('')}</select>`;
  const { tor } = await torProgram().catch(() => ({ tor: null }));
  const ly = tor ? await lyrebird(folderOf(tor.path)).catch(() => null) : null;
  const kinds = {
    none: ['None', 'Straight to the Tor network'],
    snowflake: ['Snowflake', 'Built in; looks like a video call'],
    obfs4: ['obfs4', 'Built-in bridges; looks like random data'],
    custom: ['My bridges', 'Lines from bridges.torproject.org, or from someone you trust'],
  };
  const radios = BRIDGE_KINDS.map(
    (k) => `<label class="tor-opt${d.bridge === k ? ' on' : ''}"><input type="radio" name="bridge" value="${k}" data-action="bridge" ${d.bridge === k ? 'checked' : ''}><span class="tor-name"><b>${kinds[k][0]}</b><small>${esc(kinds[k][1])}</small></span></label>`,
  ).join('');
  const bad = d.bridge === 'custom' ? parseBridges(d.lines).bad : [];
  return `<div class="tor-head"><button class="tor-link" data-action="main" style="font-size:13px">${icon('ChevronLeft')} Tor</button><h1 style="text-align:right">FilePilot’s own Tor</h1></div>
    <p class="tor-soft">These apply to the Tor FilePilot starts. Tor Browser’s Tor keeps its own settings.</p>
    ${state.note ? `<div class="fp-notice info">${icon('Info')}<div>${esc(state.note)}</div></div>` : ''}
    <section class="tor-card">
      <h2>Exit country</h2>
      <div class="tor-row" style="flex-wrap:wrap;gap:6px">${chips}${add}</div>
      <p class="tor-small">${d.countries.length ? 'Only exits in these countries are used. The fewer, the slower Tor gets, and the easier to tell apart.' : 'Any country: Tor chooses.'}</p>
    </section>
    <section class="tor-card">
      <h2>Bridges</h2>
      <p class="tor-soft">For networks that block Tor. Slower: use one only when Tor does not connect without it.</p>
      <fieldset style="border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:8px"><legend class="tor-cap" style="margin-bottom:4px">Bridge</legend>${radios}</fieldset>
      ${d.bridge === 'custom' ? `<textarea name="bridgeLines" rows="4" placeholder="obfs4 192.0.2.10:443 FINGERPRINT cert=… iat-mode=0" aria-label="Your bridge lines, one a line" style="font-family:'Fira Code',ui-monospace,monospace;font-size:11px">${esc(d.lines)}</textarea>${bad.length ? `<p class="tor-small" style="color:var(--fp-error)">Not bridge lines: ${esc(bad.slice(0, 2).join(' · '))}</p>` : ''}` : ''}
      ${d.bridge !== 'none' ? `<p class="tor-small">${ly ? `${icon('Check')} Uses the bridge program that came with Tor (lyrebird).` : `${icon('CircleAlert')} The bridge program (lyrebird) is not next to this Tor: install Tor Browser or the Tor Expert Bundle.`}</p>` : ''}
    </section>
    <div class="tor-row"><span class="grow tor-small">${running ? 'Tor starts again with these when you save.' : 'Used the next time FilePilot starts its own Tor.'}</span><button class="tor-go" style="width:auto;padding:0 18px;height:38px" data-action="own-save">Save</button></div>`;
}

async function openOwn() {
  draft = { countries: await exitCountries(), bridge: BRIDGE_KINDS.includes(await get('bridge')) ? await get('bridge') : 'none', lines: (await get('bridgeLines')) || '' };
  view = 'own';
}

FilePilotAPI.registerPanel(PANEL, {
  title: 'Tor',
  icon: 'Waypoints',
  render: async () => `${STYLE}<div class="tor">${view === 'own' && draft ? await ownView() : await mainView()}</div>`,
  onAction: async (action, values) => {
    state.note = null;
    const i = action.indexOf(':');
    const verb = i < 0 ? action : action.slice(0, i);
    const arg = i < 0 ? '' : action.slice(i + 1);
    try {
      if (draft && typeof values.bridgeLines === 'string') draft.lines = values.bridgeLines;
      if (action === 'on') await start();
      else if (action === 'off') await stop();
      else if (action === 'own') {
        if (state.source === 'own' || state.phase === 'error') await FilePilotAPI.stopProgram('tor').catch(() => false);
        state.phase = 'off';
        await start('own');
      } else if (action === 'new') await newAddress();
      else if (action === 'check') await checkAddress();
      else if (action === 'recheck') await recheck();
      else if (action === 'source') {
        await save('source', ['auto', 'browser', 'service', 'own'].includes(String(values.source)) ? String(values.source) : 'auto');
        found.at = 0;
      } else if (action === 'scope') {
        await save('scope', (await scope()) === 'all' ? 'chosen' : 'all');
        await changedScope();
      } else if (verb === 'conn') {
        const list = await chosen();
        await save('chosen', list.includes(arg) ? list.filter((x) => x !== arg) : [...list, arg]);
        await changedScope();
      } else if (verb === 'try') await tryOthers([arg]);
      else if (action === 'try-more' && state.tried) await tryOthers(state.tried.ids.filter((id) => !state.tried.results[id].some(Boolean)));
      else if (action === 'keep') state.tried = null;
      else if (action === 'direct' && state.tried) {
        const ids = state.tried.ids.filter((id) => !state.tried.results[id].some(Boolean));
        const names = ids.map((id) => state.tried.names[id]).join(', ');
        await goDirect(ids);
        state.note = `${names} ${ids.length === 1 ? 'connects' : 'connect'} directly now, with your own address. Every other connection stays on Tor.`;
      } else if (verb === 'back') await backOnTor(arg);
      else if (action === 'own-settings') await openOwn();
      else if (action === 'main') view = 'main';
      else if (verb === 'country-add' && draft) draft.countries = cleanCountries([...draft.countries, String(values.country || '')]);
      else if (verb === 'country-rm' && draft) draft.countries = draft.countries.filter((c) => c !== arg);
      else if (action === 'bridge' && draft) draft.bridge = BRIDGE_KINDS.includes(String(values.bridge)) ? String(values.bridge) : 'none';
      else if (action === 'own-save' && draft) {
        if (draft.bridge === 'custom' && !parseBridges(draft.lines).lines.length) throw new Error('Paste at least one bridge line, or choose Snowflake or obfs4.');
        await save('exitCountries', draft.countries);
        await save('bridge', draft.bridge);
        await save('bridgeLines', draft.lines);
        view = 'main';
        draft = null;
        const again = await restartOwn();
        state.note = again ? 'Saved: FilePilot’s own Tor starts again with these.' : 'Saved: used the next time FilePilot starts its own Tor.';
      }
    } catch (e) {
      state.note = e instanceof Error ? e.message : String(e);
    }
  },
});
