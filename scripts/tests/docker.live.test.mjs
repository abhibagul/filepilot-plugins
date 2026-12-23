// Containers for Docker against a real Docker over SSH, as FilePilot runs it (ssh's output and errors as the
// app gives them). Runs when FP_DOCKER_SSH names a server with the sample workloads (scripts/docker-test-server.sh makes one, e.g. in WSL):
//   FP_DOCKER_SSH=fp@127.0.0.1:2222 FP_DOCKER_KEY=path/to/key [FP_DOCKER_SSH_SUDO=fpsudo@127.0.0.1:2222] node --test scripts/tests/docker.live.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/docker/', import.meta.url);
const target = process.env.FP_DOCKER_SSH;
const skip = target ? false : 'FP_DOCKER_SSH not set';

/** ssh to `who` ("user@host:port"), answering as FilePilot's executeSshCommand: stdout (then stderr), or "Command failed: …". */
function liveSsh(who, log = []) {
  const [, user, host, port] = who.match(/^([^@]+)@([^:]+):?(\d+)?$/);
  return (cmd) =>
    new Promise((resolve, reject) => {
      log.push(cmd);
      const args = ['-p', port || '22', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null', '-o', 'LogLevel=ERROR', '-o', 'BatchMode=yes', ...(process.env.FP_DOCKER_KEY ? ['-i', process.env.FP_DOCKER_KEY] : []), `${user}@${host}`, cmd];
      const p = spawn('ssh', args);
      let out = '';
      let err = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (err += d));
      p.on('close', (code) => (code !== 0 ? reject(new Error(`Command failed: ${err.trim() || out.trim() || `Command exited with status ${code}`}`)) : resolve(err ? `${out}${err}\n` : out)));
    });
}
const html = (r) => String(r.html ?? r);

test('a real Docker: containers in every state, the Compose project, logs, details, sections', { skip }, async () => {
  const log = [];
  const P = await loadPlugin({ dir, ssh: liveSsh(target, log) });
  const side = html(await P.renderPanel('containers', { server: 'Test' }));
  for (const name of ['shop-web-1', 'shop-db-1', 'shop-cache-1', 'sick', 'crashy']) assert.match(side, new RegExp(name));
  assert.match(side, /8080→80/);
  assert.match(side, /unhealthy/);
  assert.match(side, /Compose projects/);
  assert.equal(log.length, 1, 'containers and projects in one SSH call');
  const all = { server: 'Test', state: { view: 'all' } };
  for (const s of ['containers', 'compose', 'images', 'volumes', 'networks', 'cleanup']) {
    const h = html(await P.panelAction('docker', `section:${s}`, {}, all));
    assert.ok(!/fp-notice error/.test(h), `${s}: ${h.slice(0, 300)}`);
  }
  assert.match(html(await P.panelAction('docker', 'section:compose', {}, all)), /compose\.yaml/);
  assert.match(html(await P.panelAction('docker', 'section:volumes', {}, all)), /shop_dbdata/);
  const db = { server: 'Test', state: { view: 'container', name: 'shop-db-1' } };
  const d = html(await P.panelAction('docker', 'inspect', {}, db));
  assert.match(d, /\/var\/lib\/mysql/);
  assert.match(d, /MARIADB_ROOT_PASSWORD<\/span><span>••••••/);
  assert.ok(!d.includes('test-only-pw'), 'the password is hidden');
  assert.ok(!/<span class="ts">[^<]*<\/span> \d{4}-\d\d-\d\d/.test(d), 'MariaDB lines keep their own time only');
});

test('a real Docker: buttons, a Compose update, an image pulled and removed, workflow blocks', { skip }, async () => {
  const P = await loadPlugin({ dir, ssh: liveSsh(target), connections: [{ id: 'p1', name: 'Test', protocol: 'sftp' }] });
  const side = { server: 'Test' };
  const note = async (a, v = {}, place = side, panel = 'containers') => html(await P.panelAction(panel, a, v, place)).match(/fp-notice[^"]*">([^<]*)/)?.[1] || '';
  assert.match(await note('restart:shop-cache-1'), /shop-cache-1: restarted/);
  assert.match(await note('stop:shop-cache-1'), /stopped/);
  assert.match(await note('start:shop-cache-1'), /started/);
  assert.match(await note('p-restart:shop'), /shop: restart done/);
  assert.match(await note('p-update:shop'), /images pulled, containers up to date/);
  const all = { server: 'Test', state: { view: 'all' } };
  await P.panelAction('docker', 'section:images', {}, all);
  assert.match(await note('pull', { pullRef: 'hello-world:latest' }, all, 'docker'), /Pulled hello-world:latest/);
  const id = html(await P.renderPanel('docker', all)).match(/data-action="(img-rm:[0-9a-f]+)"[^>]*data-confirm="Remove the image hello-world:latest\?"/)?.[1];
  assert.ok(id, 'hello-world is not in use: it can be removed');
  assert.match(await note(id, {}, all, 'docker'), /Image removed/);
  let r = await P.runStep('restart', { server: 'Test', container: 'shop-cache-1', action: 'restart' });
  assert.match(r.message, /restarted \(Up/);
  r = await P.runStep('exec', { server: 'Test', container: 'shop-db-1', command: 'echo $((40 + 2))' });
  assert.equal(r.values.dockerOutput, '42');
  r = await P.runStep('compose', { server: 'Test', file: '/home/fp/shop/compose.yaml', action: 'up' });
  assert.match(r.message, /3 containers running/);
  r = await P.runStep('prune', { server: 'Test', what: 'images' });
  assert.match(r.values.dockerFreed, /B$/);
});

test('a real Docker for a user who needs sudo for it', { skip: skip || (process.env.FP_DOCKER_SSH_SUDO ? false : 'FP_DOCKER_SSH_SUDO not set') }, async () => {
  const log = [];
  const P = await loadPlugin({ dir, ssh: liveSsh(process.env.FP_DOCKER_SSH_SUDO, log) });
  const side = html(await P.renderPanel('containers', { server: 'Sudo' }));
  assert.match(side, /shop-web-1/);
  assert.ok(log.some((c) => c.startsWith('sudo -n docker ps')), 'tried sudo -n after permission denied');
});
