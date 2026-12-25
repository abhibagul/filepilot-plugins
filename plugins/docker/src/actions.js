// What the buttons do: container and project actions, and the tab's own.

import { plural } from '../../../shared/format.js';
import { NAME, b64, checkName, composeCmd, explain, jsonValue, parseEnvFile, sh } from './parse.js';
import { human } from './words.js';
import { RESTARTS, freshRun, readRun, runSpec } from './run.js';
import { aboutKept, docker, forget, projects, serverKey, snapshot, useSudo } from './docker.js';
import { closeTab, openTab, tabOf } from './workspace.js';
import { LOOKS } from './tab.js';
import { VIEWS } from './container.js';
import { checkYaml, saveYaml } from './compose.js';
import { openFiles } from './connection.js';

/** Container and project buttons, wherever they are. Returns what to say. */
export async function act(action, ctx) {
  const i = action.indexOf(':');
  const verb = i < 0 ? action : action.slice(0, i);
  const arg = i < 0 ? '' : action.slice(i + 1);
  try {
    if (['start', 'stop', 'restart', 'pause', 'unpause', 'kill'].includes(verb)) {
      const name = checkName(arg);
      await docker(ctx, `${verb} ${sh(name)}`);
      return { kind: 'ok', text: `${name}: ${{ start: 'started', stop: 'stopped', restart: 'restarted', pause: 'paused', unpause: 'resumed', kill: 'killed' }[verb]}.` };
    }
    if (verb === 'remove') {
      const name = checkName(arg);
      await docker(ctx, (d) => `{ ${d} stop ${sh(name)} >/dev/null 2>&1 || true; } && ${d} rm ${sh(name)}`);
      return { kind: 'ok', text: `${name} removed.` };
    }
    if (verb === 'shell') {
      const n = checkName(arg);
      const sudo = useSudo.get(serverKey(ctx)) === true || (await FilePilotAPI.getSetting('sudo')) === 'always';
      await ctx.terminal(`${sudo ? 'sudo ' : ''}docker exec -it ${sh(n)} sh -c 'command -v bash >/dev/null && exec bash || exec sh'`, { title: `${n} (shell)` });
      return null;
    }
    if (verb === 'svc-restart') {
      const [pn, svc] = arg.split('/');
      const p = ((await projects(ctx)) || []).find((x) => x.name === pn);
      if (!p) throw new Error(`No Compose project ${pn} here`);
      checkName(svc, 'service');
      await docker(ctx, composeCmd(p, `restart ${sh(svc)}`).replace(/^docker /, ''));
      return { kind: 'ok', text: `${pn} / ${svc}: restarted.` };
    }
    if (verb.startsWith('p-')) {
      const list = (await projects(ctx)) || [];
      const p = list.find((x) => x.name === arg);
      if (!p) throw new Error(`No Compose project ${arg} here`);
      const cmd = { 'p-up': 'up -d', 'p-down': 'down', 'p-restart': 'restart', 'p-stop': 'stop', 'p-pull': 'pull --quiet' }[verb];
      if (verb === 'p-update') {
        await docker(ctx, composeCmd(p, 'pull --quiet').replace(/^docker /, ''));
        await docker(ctx, composeCmd(p, 'up -d --remove-orphans').replace(/^docker /, ''));
        return { kind: 'ok', text: `${p.name}: images pulled, containers up to date.` };
      }
      if (!cmd) throw new Error(`Unknown action ${verb}`);
      await docker(ctx, composeCmd(p, cmd).replace(/^docker /, ''));
      return { kind: 'ok', text: `${p.name}: ${{ 'p-up': 'up', 'p-down': 'down: its containers are removed', 'p-restart': 'restarted', 'p-stop': 'stopped', 'p-pull': 'images pulled' }[verb]}.` };
    }
    if (verb === 'term') {
      const about = (aboutKept.get(serverKey(ctx)) || {}).value || {};
      const cmd = { install: 'curl -fsSL https://get.docker.com | sudo sh', group: `sudo usermod -aG docker ${about.user && NAME.test(about.user) ? about.user : '$USER'}`, start: 'sudo systemctl start docker' }[arg];
      if (!cmd) throw new Error('Unknown command');
      await ctx.terminal(cmd, { title: 'Docker' });
      return { kind: 'ok', text: 'In the terminal: when it is done, Read again.' };
    }
    throw new Error(`Unknown action ${action}`);
  } catch (err) {
    return { kind: 'error', text: explain(err).text };
  }
}

export async function tabAction(action, values, ctx, ws) {
  if (!LOOKS.test(action)) forget(ctx);
  const t = tabOf(ws, ws.active);
  if (t && t.kind === 'run' && ws.run) readRun(ws.run, values);
  if (t && t.kind === 'project' && typeof values.yaml === 'string') t.yaml = values.yaml;
  if (t && t.kind === 'storage' && typeof values.pullRef === 'string') t.pullRef = values.pullRef.trim();
  const i = action.indexOf(':');
  const verb = i < 0 ? action : action.slice(0, i);
  const arg = i < 0 ? '' : action.slice(i + 1);

  if (action === 'refresh') {
    aboutKept.delete(ws.key);
    if (t && t.kind === 'project') t.said = null;
    return true;
  }
  if (action === 'noop') return false;
  if (verb === 'tab') {
    ws.active = arg === 'overview' || tabOf(ws, arg) ? arg : 'overview';
    return true;
  }
  if (verb === 'close') {
    closeTab(ws, arg);
    return true;
  }
  if (verb === 'open') {
    openTab(ws, `c:${checkName(arg)}`);
    return true;
  }
  if (verb === 'open-details') {
    openTab(ws, `c:${checkName(arg)}`).view = 'details';
    return true;
  }
  if (verb === 'open-project') {
    openTab(ws, `p:${arg}`);
    return true;
  }
  if (verb === 'collapse') {
    ws.collapsed[arg] = !ws.collapsed[arg];
    return true;
  }
  if (verb === 'tool') {
    if (arg === 'run') {
      if (!ws.run) ws.run = freshRun();
      openTab(ws, 'run');
    } else if (arg === 'activity') openTab(ws, 'activity');
    else openTab(ws, 'storage').seg = ['volumes', 'networks'].includes(arg) ? arg : 'images';
    return true;
  }
  if (verb === 'term') {
    ws.note = await act(action, ctx);
    return true;
  }
  if (verb === 'files') {
    const said = await openFiles(ctx, arg);
    if (!said) return false;
    ws.note = said;
    return true;
  }
  if (verb === 'folder') {
    await ctx.openFolder(arg).catch((e) => {
      throw new Error(`${arg} could not be opened${/denied/i.test(String(e.message)) ? ': Docker’s folders often need root to read. Open it with sudo in the terminal.' : `: ${e.message || e}`}`);
    });
    return false;
  }
  if (verb === 'run-image' || verb === 'run-like') {
    ws.run = freshRun();
    if (verb === 'run-image') ws.run.image = arg;
    else {
      const c = ((await snapshot(ctx)).list || []).find((x) => x.name === arg);
      ws.run.image = c ? c.image : '';
    }
    openTab(ws, 'run');
    return true;
  }

  // A container's tab.
  if (t && t.kind === 'container') {
    if (verb === 'view') {
      t.view = VIEWS.includes(arg) ? arg : 'log';
      return true;
    }
    if (action === 'follow') {
      t.follow = !t.follow;
      return true;
    }
    if (verb === 'level') {
      t.level = ['warn', 'error', 'http'].includes(arg) ? arg : 'all';
      return true;
    }
    if (action === 'tail') {
      t.tail = [100, 300, 1000, 5000].includes(Number(values.tail)) ? Number(values.tail) : 300;
      return true;
    }
    if (verb === 'show-env') {
      t.shown.add(arg);
      return true;
    }
    if (verb === 'hide-env') {
      t.shown.delete(arg);
      return true;
    }
    if (action === 'settings-save') {
      await saveSettings(ctx, ws, t, values);
      return true;
    }
  }

  // A Compose project's tab.
  if (t && t.kind === 'project') {
    const p = ((await snapshot(ctx)).projects || []).find((x) => x.name === t.name);
    if (action === 'follow') {
      t.follow = !t.follow;
      return true;
    }
    if (action === 'yfile') {
      if (p && p.files.includes(String(values.yfile))) {
        t.file = String(values.yfile);
        t.yaml = null;
        t.said = null;
      }
      return true;
    }
    if (action === 'yaml-reload') {
      t.yaml = null;
      t.said = null;
      return true;
    }
    if (['yaml-check', 'yaml-save', 'yaml-apply'].includes(action)) {
      if (!p || !t.file) throw new Error('That project is not here anymore');
      const text = String(t.yaml ?? '');
      try {
        const r = await checkYaml(ctx, p, t.file, text, ((await snapshot(ctx)).list || []).filter((c) => c.project === p.name));
        const read = `Docker read it: ${plural(r.services, 'service')}${r.volumes ? `, ${plural(r.volumes, 'volume')}` : ''}.`;
        if (action === 'yaml-check') t.said = { kind: 'ok', text: r.plan ? `${read} ${r.plan}` : read };
        else {
          await saveYaml(ctx, t, text);
          t.said = { kind: 'ok', text: `${read} Saved; the old file is kept as ${t.file.split('/').pop()}.bak.` };
          if (action === 'yaml-apply') {
            await docker(ctx, composeCmd(p, 'up -d --remove-orphans').replace(/^docker /, ''));
            t.said = { kind: 'ok', text: `${read} Saved and applied: what changed was made again (the old file is kept as ${t.file.split('/').pop()}.bak).` };
          }
        }
      } catch (err) {
        t.said = { kind: 'error', text: explain(err).text.split('\n').slice(0, 3).join(' ') };
      }
      return true;
    }
  }

  // The Images tab.
  if (verb === 'seg' && t && t.kind === 'storage') {
    t.seg = ['images', 'volumes', 'networks'].includes(arg) ? arg : 'images';
    return true;
  }
  if (action === 'pull') {
    const ref = t && t.kind === 'storage' ? t.pullRef : '';
    if (!/^[a-z0-9][\w./:@-]*$/i.test(ref)) throw new Error('Write an image, e.g. nginx:latest or ghcr.io/owner/app:1.2');
    await docker(ctx, `pull --quiet ${sh(ref)}`);
    ws.note = { kind: 'ok', text: `Pulled ${ref}.` };
    t.pullRef = '';
    return true;
  }
  if (verb === 'img-rm') {
    if (!/^(sha256:)?[0-9a-f]{12,64}$/.test(arg)) throw new Error('Not an image id');
    await docker(ctx, `image rm ${sh(arg)}`);
    ws.note = { kind: 'ok', text: 'Image removed.' };
    return true;
  }
  if (verb === 'vol-rm') {
    const name = checkName(arg, 'volume');
    await docker(ctx, `volume rm ${sh(name)}`);
    ws.note = { kind: 'ok', text: `Volume ${name} removed.` };
    return true;
  }
  if (verb === 'vol-open') {
    const name = checkName(arg, 'volume');
    const info = jsonValue(await docker(ctx, `volume inspect ${sh(name)}`));
    const where = Array.isArray(info) && info[0] && info[0].Mountpoint;
    if (!where) throw new Error('Docker did not say where this volume is');
    await ctx.openFolder(String(where)).catch(() => {
      throw new Error(`${where} could not be opened: Docker's folders often need root to read. Open it with sudo in the terminal.`);
    });
    return false;
  }
  if (action === 'net-add') {
    const name = checkName(String(values.netName || ''), 'network');
    await docker(ctx, `network create ${sh(name)}`);
    ws.note = { kind: 'ok', text: `Network ${name} made: containers on it reach each other by name.` };
    return true;
  }
  if (verb === 'net-rm') {
    const name = checkName(arg, 'network');
    await docker(ctx, `network rm ${sh(name)}`);
    ws.note = { kind: 'ok', text: `Network ${name} removed.` };
    return true;
  }
  if (verb === 'prune') {
    const cmd = { containers: 'container prune -f', images: 'image prune -f', 'images-all': 'image prune -a -f', builder: 'builder prune -f', volumes: 'volume prune -a -f' }[arg];
    if (!cmd) throw new Error('Unknown clean-up');
    // Docker before 23 has no -a for volumes (it then removes every unused one anyway).
    const out = await docker(ctx, (d) => (arg === 'volumes' ? `${d} ${cmd} 2>/dev/null || ${d} volume prune -f` : `${d} ${cmd}`));
    const freed = String(out).match(/Total reclaimed space:\s*(.+)/i);
    ws.note = { kind: 'ok', text: `Done${freed ? `: ${freed[1].trim()} freed` : ''}.` };
    return true;
  }

  // Run a container.
  if (verb === 'run-add' || verb === 'run-rm') {
    const f = ws.run || (ws.run = freshRun());
    const [what, k] = arg.split(':');
    const blank = { ports: { host: '', cont: '', ip: '127.0.0.1' }, env: { k: '', v: '' }, dirs: { kind: 'volume', src: '', dst: '', ro: false } }[what];
    if (!blank) return false;
    if (verb === 'run-add') f[what].push(blank);
    else {
      f[what].splice(Number(k), 1);
      if (!f[what].length) f[what].push(blank);
    }
    return true;
  }
  if (action === 'run-check') return true;
  if (action === 'run-reset') {
    ws.run = freshRun();
    return true;
  }
  if (action === 'run-envpath') {
    ws.run.envPath = ws.run.envPath === null ? '' : null;
    return true;
  }
  if (action === 'run-envfile-x') {
    ws.run.envPath = null;
    return true;
  }
  if (action === 'run-envfile') {
    const path = String(ws.run.envPath || '').trim();
    if (!path.startsWith('/')) throw new Error('Give the full path of the .env file on the server, e.g. /srv/app/.env');
    const found = parseEnvFile(await ctx.ssh(`head -c 65536 -- ${sh(path)}`));
    if (!found.length) throw new Error(`No NAME=value lines in ${path}`);
    const f = ws.run;
    f.env = [...f.env.filter((e) => e.k || e.v).filter((e) => !found.some((x) => x.k === e.k)), ...found];
    f.envPath = null;
    ws.note = { kind: 'ok', text: `${plural(found.length, 'value')} read from ${path}.` };
    return true;
  }
  if (action === 'run-go') {
    const f = ws.run;
    const spec = runSpec(f);
    // The environment in a file only this user can read, written by a call of its own that ends at once: the
    // values are on no command line while the image is pulled and the container starts (ps shows those).
    let envFile = '';
    if (spec.env) {
      envFile = String(await ctx.ssh(`umask 077; f=$(mktemp) && printf %s ${sh(b64(spec.env))} | base64 -d > "$f" && echo "$f"`))
        .trim()
        .split(/\r?\n/)
        .pop();
      if (!/^\/[\w./-]+$/.test(envFile)) throw new Error('Could not make a temporary file on the server for the environment');
    }
    let out;
    try {
      out = String(
        await docker(ctx, (d) => {
          const pull = `{ ${d} image inspect ${sh(spec.image)} >/dev/null 2>&1 || ${d} pull --quiet ${sh(spec.image)} >/dev/null; }`;
          return `${pull} && ${d} run${envFile ? ` --env-file ${sh(envFile)}` : ''} ${spec.args}`;
        }),
      );
    } finally {
      if (envFile) await ctx.ssh(`rm -f ${sh(envFile)}`).catch(() => {});
    }
    const id = (out.trim().split(/\r?\n/).pop() || '').trim();
    let name = f.name;
    if (!name && /^[0-9a-f]{12,64}$/.test(id)) name = String(await docker(ctx, `inspect --format '{{.Name}}' ${id}`)).trim().replace(/^\//, '');
    ws.run = null;
    closeTab(ws, 'run');
    if (name) openTab(ws, `c:${name}`);
    ws.note = { kind: 'ok', text: `${name || 'The container'} is running.` };
    return true;
  }
  if (action === 'since' && t && t.kind === 'activity') {
    t.since = ['1h', '6h', '24h', '7d'].includes(String(values.since)) ? String(values.since) : '1h';
    return true;
  }

  // Buttons that run docker on a container or project.
  const said = await act(action, ctx);
  if (said) ws.note = said;
  if (verb === 'remove' && said && said.kind === 'ok') closeTab(ws, `c:${arg}`);
  if (verb === 'p-down' && said && said.kind === 'ok') {
    /* its tab says the project is gone */
  }
  return true;
}

/** Details → Settings you can change now: restart policy, limits, name. */
async function saveSettings(ctx, ws, t, values) {
  const insp = (jsonValue(await docker(ctx, `inspect ${sh(t.name)}`)) || [])[0];
  if (!insp) throw new Error(`No container ${t.name} now`);
  const hc = insp.HostConfig || {};
  const flags = [];
  const restart = String(values.restart || '');
  if (RESTARTS.some(([v]) => v === restart) && restart !== ((hc.RestartPolicy && hc.RestartPolicy.Name) || 'no')) flags.push(`--restart ${restart}`);
  const mem = String(values.memory ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/b$/, '');
  const memNow = hc.Memory ? human(hc.Memory).replace(' ', '').toLowerCase().replace(/b$/, '') : '';
  if (mem !== memNow) {
    if (!mem) throw new Error('Docker can’t take a memory limit away from a container: make it again without one.');
    if (!/^\d+(\.\d+)?[kmg]?$/.test(mem)) throw new Error(`“${values.memory}” is not a memory size, e.g. 512m or 2g`);
    flags.push(`--memory ${mem} --memory-swap -1`);
  }
  const cpus = String(values.cpus ?? '').trim();
  const cpusNow = hc.NanoCpus ? String(hc.NanoCpus / 1e9) : '';
  if (cpus !== cpusNow) {
    if (!cpus) throw new Error('Docker can’t take a CPU limit away from a container: make it again without one.');
    if (!/^\d+(\.\d+)?$/.test(cpus) || !(Number(cpus) > 0)) throw new Error(`“${cpus}” is not a number of CPUs, e.g. 1.5`);
    flags.push(`--cpus ${cpus}`);
  }
  const newName = String(values.newname ?? t.name).trim();
  if (flags.length) await docker(ctx, `update ${flags.join(' ')} ${sh(t.name)}`);
  if (newName && newName !== t.name) {
    checkName(newName);
    await docker(ctx, `rename ${sh(t.name)} ${sh(newName)}`);
    const old = t.id;
    t.name = newName;
    t.id = `c:${newName}`;
    if (ws.active === old) ws.active = t.id;
  }
  ws.note = { kind: 'ok', text: flags.length || newName !== insp.Name.replace(/^\//, '') ? `${t.name}: saved.` : 'Nothing was changed.' };
}
