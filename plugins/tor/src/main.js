// Tor for FilePilot: send the connections you choose (or all) through Tor,
// so servers see a Tor address instead of yours, with a new address when you
// ask. It uses Tor Browser's Tor when it is open (or a Tor service), else it
// starts its own Tor while FilePilot runs (exit countries and bridges are
// its own). While Tor is on, the connections it carries never connect
// without it: FilePilot refuses them until Tor answers, and this plugin
// watches that Tor still answers. A server that refuses Tor gets other
// addresses tried, or goes directly while every other stays on Tor.
// New address: Tor gives each SOCKS user name its own circuit.
// Tor and the onion logo are trademarks of The Tor Project; this plugin is
// not endorsed by it.

import { arc, bridgeArgs, bridgeLines, bootstrap, builtinFrom, countryName, exitArgs, homePoint, newCircuit, parseBridges, pathFrom, routeOf, stagesOf, torProblem } from './parse.js';
import { countryPoint } from './world.js';
import { BROWSER_PORT, SERVICE_PORT, TOR_PLACES, checkAddress, get, newAddress, start, state, stop } from './tor.js';
import './panel.js';

FilePilotAPI.registerSetting('source', {
  label: 'Which Tor',
  type: 'select',
  default: 'auto',
  options: [
    { value: 'auto', label: 'The one running, else start one (Tor Browser, a Tor service, or FilePilot’s own)' },
    { value: 'browser', label: 'Tor Browser’s (keep Tor Browser open)' },
    { value: 'service', label: 'A Tor service on this computer (port 9050)' },
    { value: 'own', label: 'Start Tor in the background while FilePilot runs' },
  ],
  group: 'Tor',
});
FilePilotAPI.registerSetting('program', {
  label: 'Tor program',
  type: 'program',
  placeholder: 'Found by itself (Tor Browser or the Tor Expert Bundle)',
  help: 'tor.exe of the Tor Expert Bundle or of Tor Browser, for when FilePilot starts Tor itself.',
  link: { label: 'Get Tor', url: 'https://www.torproject.org/download/tor/' },
  group: 'Tor',
});
FilePilotAPI.registerSetting('port', {
  label: 'Port of FilePilot’s own Tor',
  type: 'number',
  default: 9350,
  help: 'On this computer only. Change it if another program uses it.',
  group: 'Tor',
});

// ── Commands and workflow blocks ─────────────────────────────────────────

FilePilotAPI.registerCommand('on', async () => {
  await start();
  if (state.phase === 'error') return { status: 'error', message: state.problem || 'Tor did not start' };
  return state.phase === 'starting' ? 'Starting Tor: the connections it carries wait until it is ready' : `Tor is on${state.ip ? `: servers see ${state.ip}` : ''}`;
});
FilePilotAPI.registerCommand('off', async () => {
  await stop();
  return 'Tor is off: connections go directly again';
});
FilePilotAPI.registerCommand('new', async () => {
  const ip = await newAddress();
  return ip ? `New Tor address: ${ip}` : 'New Tor circuit';
});

FilePilotAPI.registerStep('new-address', async (params, ctx) => {
  if (state.phase !== 'on') throw new Error('Tor is not on: turn it on in its panel first');
  const ip = await newAddress();
  await ctx.log(`Servers now see ${ip || 'a new Tor address'}`);
  return ip ? `New Tor address: ${ip}` : 'New Tor circuit';
});

FilePilotAPI.registerStep('check', async (params, ctx) => {
  if (state.phase !== 'on') return { status: 'error', message: 'Tor is not on' };
  await checkAddress();
  if (state.isTor === null) return { status: 'error', message: state.note || 'Could not ask which address servers see' };
  if (!state.isTor) return { status: 'error', message: `Not going through Tor${state.ip ? ` (servers see ${state.ip})` : ''}` };
  await ctx.log(`Through Tor: servers see ${state.ip}`);
  return `Through Tor: ${state.ip}`;
});

FilePilotAPI.registerCheck(async () => {
  const lines = [];
  if (await FilePilotAPI.probeProxy(BROWSER_PORT)) lines.push(`Tor Browser’s Tor answers (port ${BROWSER_PORT}).`);
  if (await FilePilotAPI.probeProxy(SERVICE_PORT)) lines.push(`A Tor service answers (port ${SERVICE_PORT}).`);
  const set = ((await get('program')) || '').trim();
  const tor = await FilePilotAPI.findProgram(set ? [set] : TOR_PLACES[FilePilotAPI.platform] || TOR_PLACES.linux);
  if (tor) lines.push(`Tor program: ${tor.path}`);
  if (!lines.length) return { ok: false, message: 'No Tor found: install Tor Browser or the Tor Expert Bundle, or choose tor.exe above.' };
  return { message: 'Tor can be used.', details: lines };
});

// Tor was on when FilePilot closed: on again (the connections it carries wait for it meanwhile).
(async () => {
  if ((await get('on')) === 'true') await start();
})().catch(() => {
  /* the panel says what went wrong when it is opened */
});

if (typeof module !== 'undefined') module.exports = { newCircuit, bootstrap, torProblem, routeOf, TOR_PLACES, stagesOf, exitArgs, countryName, parseBridges, bridgeLines, bridgeArgs, builtinFrom, pathFrom, homePoint, arc, countryPoint };
