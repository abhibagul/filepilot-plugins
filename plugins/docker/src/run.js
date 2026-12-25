// Run a container: the form, and the docker run command it makes.

import { btn, esc } from '../../../shared/html.js';
import { SECRET, checkName, sh, shellWords } from './parse.js';
import { docker, storage } from './docker.js';
import { SVG } from './kit.js';

export const RESTARTS = [
  ['no', 'No'],
  ['on-failure', 'When it fails'],
  ['unless-stopped', 'Unless I stop it'],
  ['always', 'Always'],
];

/**
 * Run a container: the form as `docker run` arguments, the environment for an
 * --env-file (so passwords are not on the command line), and the command as shown.
 */
export function runSpec(f) {
  const image = String(f.image || '').trim();
  if (!/^[a-z0-9][\w./:@-]*$/i.test(image)) throw new Error('Write an image, e.g. postgres:17 or ghcr.io/owner/app:1.2');
  const args = ['-d'];
  const shown = ['docker run -d'];
  const name = String(f.name || '').trim();
  if (name) {
    checkName(name);
    args.push(`--name ${sh(name)}`);
    shown.push(`--name ${sh(name)}`);
  }
  for (const p of f.ports || []) {
    const host = String(p.host || '').trim();
    const cont = String(p.cont || '').trim();
    if (!host && !cont) continue;
    if (!/^\d{1,5}$/.test(host) || Number(host) < 1 || Number(host) > 65535) throw new Error(`“${host}” is not a port of the server (1 to 65535)`);
    if (!/^\d{1,5}(\/(tcp|udp))?$/.test(cont) || Number(cont.split('/')[0]) < 1 || Number(cont.split('/')[0]) > 65535) throw new Error(`“${cont}” is not a port in the container (e.g. 80 or 53/udp)`);
    const v = `-p ${p.ip === '0.0.0.0' ? '' : '127.0.0.1:'}${host}:${cont}`;
    args.push(v);
    shown.push(v);
  }
  const env = [];
  for (const e of f.env || []) {
    const k = String(e.k || '').trim();
    const v = String(e.v ?? '');
    if (!k && !v) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(k)) throw new Error(`“${k}” is not a name for an environment value`);
    if (/[\r\n]/.test(v)) throw new Error(`The value of ${k} has a line break: Docker takes one line`);
    env.push(`${k}=${v}`);
    shown.push(`-e ${sh(`${k}=${SECRET.test(k) && v ? '••••••' : v}`)}`);
  }
  for (const d of f.dirs || []) {
    const src = String(d.src || '').trim();
    const dst = String(d.dst || '').trim();
    if (!src && !dst) continue;
    if (d.kind === 'bind') {
      if (!src.startsWith('/') || /[:\r\n]/.test(src)) throw new Error(`“${src}” is not a full path of a folder on the server`);
    } else checkName(src, 'volume');
    if (!dst.startsWith('/') || /[:\r\n]/.test(dst)) throw new Error(`“${dst}” is not a full path in the container`);
    const v = `-v ${sh(`${src}:${dst}${d.ro ? ':ro' : ''}`)}`;
    args.push(v);
    shown.push(v);
  }
  const restart = RESTARTS.some(([v]) => v === f.restart) ? f.restart : 'no';
  if (restart !== 'no') {
    args.push(`--restart ${restart}`);
    shown.push(`--restart ${restart}`);
  }
  const network = String(f.network || '').trim();
  if (network) {
    checkName(network, 'network');
    args.push(`--network ${sh(network)}`);
    shown.push(`--network ${sh(network)}`);
  }
  args.push(sh(image));
  shown.push(sh(image));
  // The command's words, each quoted: it runs in the container (for && or a pipe there, write sh -c "…").
  const words = shellWords(String(f.command || '').replace(/[\r\n]+/g, ' '));
  if (words.length) {
    const command = words.map(sh).join(' ');
    args.push(command);
    shown.push(command);
  }
  return { image, args: args.join(' '), env: env.length ? env.join('\n') + '\n' : '', preview: shown.join(' \\\n  ') };
}

// ── Run a container ───────────────────────────────────────────────────────

export const freshRun = () => ({ image: '', name: '', ports: [{ host: '', cont: '', ip: '127.0.0.1' }], env: [{ k: '', v: '' }], dirs: [{ kind: 'volume', src: '', dst: '', ro: false }], restart: 'unless-stopped', network: '', command: '', envPath: null, have: {} });

/** The form's inputs into ws.run. */
export function readRun(f, v) {
  if (typeof v.image === 'string') f.image = v.image.trim();
  if (typeof v.cname === 'string') f.name = v.cname.trim();
  f.ports = f.ports.map((p, k) => ({ host: String(v[`ph${k}`] ?? p.host), cont: String(v[`pc${k}`] ?? p.cont), ip: String(v[`pi${k}`] ?? p.ip) }));
  f.env = f.env.map((e, k) => ({ k: String(v[`ek${k}`] ?? e.k), v: String(v[`ev${k}`] ?? e.v) }));
  f.dirs = f.dirs.map((d, k) => ({ kind: String(v[`dk${k}`] ?? d.kind), src: String(v[`ds${k}`] ?? d.src), dst: String(v[`dd${k}`] ?? d.dst), ro: typeof v[`dr${k}`] === 'boolean' ? v[`dr${k}`] : d.ro }));
  if (typeof v.restart === 'string') f.restart = v.restart;
  if (typeof v.network === 'string') f.network = v.network;
  if (typeof v.command === 'string') f.command = v.command;
  if (typeof v.envPath === 'string') f.envPath = v.envPath;
}

export async function drawRun(ctx, ws, o) {
  void o;
  const f = ws.run || (ws.run = freshRun());
  const s = await storage(ctx).catch(() => null);
  // Is the image here already? Asked once per image written.
  let have = '';
  if (f.image && /^[a-z0-9][\w./:@-]*$/i.test(f.image)) {
    if (!(f.image in f.have)) f.have[f.image] = await docker(ctx, `image inspect --format '{{.Id}}' ${sh(f.image)} 2>/dev/null || true`).then((x) => /sha256:|^[0-9a-f]{12}/.test(String(x).trim())).catch(() => false);
    have = f.have[f.image] ? 'Here already.' : 'Not here yet: it is pulled first.';
  }
  let preview = '';
  let bad = '';
  try {
    preview = runSpec(f).preview;
  } catch (err) {
    bad = err.message;
  }
  const port = (p, k) => `<div class="dk-line"><input class="w90" name="ph${k}" value="${esc(p.host)}" placeholder="8080" aria-label="Port on the server" inputmode="numeric"><span>on the server, to</span><input class="w90" name="pc${k}" value="${esc(p.cont)}" placeholder="80" aria-label="Port in the container"><span>in the container</span><select name="pi${k}" aria-label="Who may reach it"><option value="127.0.0.1" ${p.ip !== '0.0.0.0' ? 'selected' : ''}>Only this server (127.0.0.1)</option><option value="0.0.0.0" ${p.ip === '0.0.0.0' ? 'selected' : ''}>Everyone who reaches the server</option></select>${btn(`run-rm:ports:${k}`, '×', 'class="dk-sq" aria-label="Remove this port"')}</div>`;
  const env = (e, k) => `<div class="dk-line"><input class="w220 dk-mono" name="ek${k}" value="${esc(e.k)}" placeholder="NAME" aria-label="Name"><input class="grow" name="ev${k}" value="${esc(e.v)}" ${SECRET.test(e.k) ? 'type="password"' : ''} placeholder="value" aria-label="Value">${btn(`run-rm:env:${k}`, '×', 'class="dk-sq" aria-label="Remove this value"')}</div>`;
  const vols = s ? s.volumes.map((v) => v.name).filter((n) => n.length < 40) : [];
  const dir = (d, k) => `<div class="dk-line"><select name="dk${k}" aria-label="Kind"><option value="volume" ${d.kind !== 'bind' ? 'selected' : ''}>Volume</option><option value="bind" ${d.kind === 'bind' ? 'selected' : ''}>Server folder</option></select><input class="grow ${d.kind === 'bind' ? 'dk-mono' : ''}" name="ds${k}" value="${esc(d.src)}" placeholder="${d.kind === 'bind' ? '/srv/app/data' : vols[0] || 'app-data'}" aria-label="Volume or server folder" list="dk-vols"><span>at</span><input class="grow dk-mono" name="dd${k}" value="${esc(d.dst)}" placeholder="/var/lib/data" aria-label="Path in the container"><label class="fp-check"><input type="checkbox" name="dr${k}" ${d.ro ? 'checked' : ''}> Read only</label>${btn(`run-rm:dirs:${k}`, '×', 'class="dk-sq" aria-label="Remove this folder"')}</div>`;
  const nets = s ? s.networks.map((n) => n.name).filter((n) => !['host', 'none'].includes(n)) : ['bridge'];
  const envFile =
    f.envPath !== null
      ? `<div class="dk-line"><input class="grow dk-mono" name="envPath" value="${esc(f.envPath)}" placeholder="/srv/app/.env" aria-label="Path of the .env file on the server" data-submit="run-envfile" data-autofocus>${btn('run-envfile', 'Read it')}${btn('run-envfile-x', '×', 'class="dk-sq" aria-label="Cancel"')}</div>`
      : '';
  return `<div class="dk-run"><div class="dk-runmain">
    <div><h1>Run a container</h1><span style="color:var(--fp-muted);font-size:12.5px">On ${esc(ctx.connection.name)}. For several containers that work together, a Compose project is easier to keep.</span></div>
    <div class="dk-grid2"><label class="dk-field">Image<input name="image" value="${esc(f.image)}" placeholder="postgres:17" class="dk-mono" data-submit="run-check" list="dk-imgs">${have ? `<small>${esc(have)}</small>` : '<small>From Docker Hub or another registry (press Enter to check).</small>'}</label><label class="dk-field">Name<input name="cname" value="${esc(f.name)}" placeholder="Docker picks one"></label></div>
    <datalist id="dk-imgs">${s ? s.images.filter((m) => m.repo !== '<none>').map((m) => `<option value="${esc(`${m.repo}:${m.tag}`)}">`).join('') : ''}</datalist><datalist id="dk-vols">${vols.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
    <section class="dk-sec"><div class="dk-sh">Ports <small>· what the server answers on, sent into the container</small></div><div class="dk-pad">${f.ports.map(port).join('')}${btn('run-add:ports', '+ Add a port', 'class="dk-add"')}</div></section>
    <section class="dk-sec"><div class="dk-sh"><span class="grow">Environment</span>${btn('run-envpath', 'Read a .env file on the server…', 'style="height:26px"')}</div><div class="dk-pad">${envFile}${f.env.map(env).join('')}${btn('run-add:env', '+ Add a value', 'class="dk-add"')}</div></section>
    <section class="dk-sec"><div class="dk-sh">Folders <small>· kept when the container is made again</small></div><div class="dk-pad">${f.dirs.map(dir).join('')}${btn('run-add:dirs', '+ Add a folder', 'class="dk-add"')}</div></section>
    <div class="dk-grid3"><label class="dk-field">Start again by itself<select name="restart">${RESTARTS.map(([v, l]) => `<option value="${v}" ${v === f.restart ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="dk-field">Network<select name="network"><option value="" ${!f.network ? 'selected' : ''}>bridge (default)</option>${nets.filter((n) => n !== 'bridge').map((n) => `<option value="${esc(n)}" ${n === f.network ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label><label class="dk-field">Command<input name="command" value="${esc(f.command)}" placeholder="The image’s own" class="dk-mono" title="Runs in the container. For &amp;&amp; or a pipe there: sh -c &quot;…&quot;"></label></div>
  </div><aside class="dk-runside">
    <section class="dk-sec"><div class="dk-sh"><span class="grow">What FilePilot runs</span>${btn('run-check', SVG.refresh, 'class="dk-ib" style="width:26px;height:26px" title="Show it with what you typed" aria-label="Show it again"')}</div>${bad ? `<div class="dk-pad"><span class="bad">${esc(bad)}</span></div>` : `<pre class="dk-cmd">${esc(preview)}</pre>`}</section>
    ${btn('run-go', f.image && !f.have[f.image] ? 'Pull and run it' : 'Run it', 'class="primary dk-big"')}
    <span style="font-size:12px;color:var(--fp-muted);line-height:1.5">Then its tab opens on its log. Environment values go to Docker in a file only your user can read, removed right after: never on the command line, never kept by FilePilot.</span>
    ${btn('run-reset', 'Start over', 'class="dk-link" style="align-self:flex-start;color:var(--fp-muted);font-weight:500"')}
  </aside></div>`;
}
