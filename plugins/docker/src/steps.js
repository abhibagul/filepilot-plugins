// Workflow steps.

import { plural } from '../../../shared/format.js';
import { checkName, explain, jsonLines, jsonValue, sh, toContainer } from './parse.js';
import { docker } from './docker.js';

/** The step's ctx for docker(): its SSH calls, keyed by the chosen server (sudo or not). */
function serverOf(params, ctx) {
  if (!params.server) throw new Error('Choose the server (an SFTP connection)');
  return { ssh: (c) => ctx.ssh(c), connection: { id: null, name: String(params.server), production: false } };
}

FilePilotAPI.registerStep('restart', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const name = checkName(params.container);
  const verb = ['start', 'stop', 'restart'].includes(params.action) ? params.action : 'restart';
  await docker(on, `${verb} ${sh(name)}`).catch((e) => {
    throw new Error(explain(e).text);
  });
  const st = jsonLines(await docker(on, `ps -a --no-trunc --filter ${sh('name=^' + name + '$')} --format '{{json .}}'`)).map(toContainer)[0];
  return { message: `${name} on ${params.server}: ${verb === 'restart' ? 'restarted' : verb === 'start' ? 'started' : 'stopped'}${st ? ` (${st.status})` : ''}`, values: { dockerStatus: st ? st.status : '' } };
});

FilePilotAPI.registerStep('compose', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const file = String(params.file || '').trim();
  if (!file.startsWith('/')) throw new Error('Give the full path of the compose file (or its folder) on the server, e.g. /srv/app/compose.yaml');
  const action = ['update', 'up', 'restart', 'down', 'pull'].includes(params.action) ? params.action : 'update';
  const isFile = /\.(ya?ml)$/i.test(file);
  const base = isFile ? `compose -f ${sh(file)}` : `compose --project-directory ${sh(file)}`;
  const run = (args) =>
    docker(on, `${base} ${args}`).catch((e) => {
      throw new Error(explain(e).text);
    });
  if (action === 'update') {
    await ctx.progress(0, 2, 'Pulling images');
    await run('pull --quiet');
    await ctx.progress(1, 2, 'Recreating what changed');
    await run('up -d --remove-orphans');
  } else await run({ up: 'up -d', restart: 'restart', down: 'down', pull: 'pull --quiet' }[action]);
  // Compose writes one JSON object a line (2.21 and later) or one array (before).
  const out = await run('ps -a --format json');
  const lines = jsonLines(out);
  const arr = lines.length === 1 && Array.isArray(jsonValue(out)) ? jsonValue(out) : lines.length ? lines : jsonValue(out) || [];
  const list = Array.isArray(arr) ? arr : [arr];
  const up = list.filter((c) => /running/i.test(String(c.State || c.Status || ''))).length;
  return { message: `${file} on ${params.server}: ${action === 'update' ? 'updated' : action} (${plural(up, 'container')} running)`, values: { dockerRunning: String(up) } };
});

FilePilotAPI.registerStep('exec', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const name = checkName(params.container);
  const command = String(params.command || '').trim();
  if (!command) throw new Error('Write the command to run in the container');
  const out = await docker(on, `exec ${sh(name)} sh -c ${sh(command)} 2>&1`).catch((e) => {
    throw new Error(explain(e).text);
  });
  const text = String(out).trim();
  for (const line of text.split('\n').slice(-20)) if (line) await ctx.log(line);
  return { message: `Ran it in ${name} on ${params.server}`, values: { dockerOutput: text.slice(0, 60000) } };
});

FilePilotAPI.registerStep('prune', async (params, ctx) => {
  const on = serverOf(params, ctx);
  const cmd = { containers: 'container prune -f', images: 'image prune -f', 'images-all': 'image prune -a -f', builder: 'builder prune -f' }[params.what] || 'image prune -f';
  const out = await docker(on, cmd).catch((e) => {
    throw new Error(explain(e).text);
  });
  const freed = String(out).match(/Total reclaimed space:\s*(.+)/i);
  return { message: `Cleaned up on ${params.server}${freed ? `: ${freed[1].trim()} freed` : ''}`, values: { dockerFreed: freed ? freed[1].trim() : '0B' } };
});
