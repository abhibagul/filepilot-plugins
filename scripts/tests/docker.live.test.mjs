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
      // A long command (a file sent in parts) goes on stdin: Windows cuts a program's command line at 32 KB
      // (FilePilot sends it over SSH, where the server takes up to 128 KB).
      const long = cmd.length > 30000;
      const args = ['-p', port || '22', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null', '-o', 'LogLevel=ERROR', '-o', 'BatchMode=yes', ...(process.env.FP_DOCKER_KEY ? ['-i', process.env.FP_DOCKER_KEY] : []), `${user}@${host}`, long ? 'sh' : cmd];
      const p = spawn('ssh', args);
      if (long) p.stdin.end(cmd);
      let out = '';
      let err = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (err += d));
      p.on('close', (code) => (code !== 0 ? reject(new Error(`Command failed: ${err.trim() || out.trim() || `Command exited with status ${code}`}`)) : resolve(err ? `${out}${err}\n` : out)));
    });
}
const html = (r) => String(r && r.html !== undefined ? r.html : r);
const words = (r) =>
  html(r)
    .replace(/<style>[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
const said = (r) => html(r).match(/fp-notice[^"]*">([^<]*)/)?.[1] || '';
const noError = (r, what) => assert.ok(!/fp-notice error/.test(html(r)), `${what}: ${said(r)}`);

test('a real Docker: the side panel, the overview, every view of a container, the Images tab', { skip }, async () => {
  const log = [];
  const P = await loadPlugin({ dir, ssh: liveSsh(target, log) });
  const side = words(await P.renderPanel('containers', { server: 'Test' }));
  for (const name of ['web', 'db', 'cache', 'sick', 'crashy', 'paused-app', 'old-worker']) assert.match(side, new RegExp(name));
  assert.match(side, /Needs a look · 2 (sick unhealthy · its check fails crashy restarting|crashy restarting · again and again sick unhealthy)/);
  assert.match(side, /shop 3 \/ 3 up/);
  assert.equal(log.length, 1, 'containers, projects and the server in one SSH call');

  const place = { server: 'Test', state: { view: 'all' } };
  const A = (a, v = {}) => P.panelAction('docker', a, v, place);
  let r = await P.renderPanel('docker', place);
  noError(r, 'overview');
  assert.match(words(r), /Docker \d+\.\d+\.\d+ Compose \d/);
  assert.match(words(r), /sick unhealthy busybox\S* Its health check \(false\) has failed [\d,]+ times in a row, every 5 s\./);
  // Read between two of its starts, it is "exited (1)".
  assert.match(words(r), /crashy (restarting busybox\S* Exits with code 1 a moment after it starts; Docker has restarted it [\d,]+ times?\.|exited \(1\) busybox\S* Stopped with exit code 1)[^.]*\.? last log line: (oops|starting)/);
  assert.match(words(r), /CPU \d+(\.\d)?% of \d+ CPUs/);
  assert.match(words(r), /Everything running here/);
  // Its lines grow as it is read again.
  r = await A('refresh');
  assert.match(html(r), /<polyline class="info" points="[\d.]+,[\d.]+ [\d.]+,/);

  r = await A('open:shop-db-1');
  noError(r, 'log');
  assert.match(words(r), /ready for connections/);
  assert.ok(!/<time>[^<]*<\/time><span>\d{4}-\d\d-\d\d/.test(html(r)), 'MariaDB lines keep their own time only');
  assert.match(words(r), /Its files Inside the container .* shop_dbdata volume \/var\/lib\/mysql/);
  assert.match(words(r), /Memory \d+(\.\d)? MB no limit/);
  r = await A('view:env');
  noError(r, 'environment');
  assert.match(words(r), /MARIADB_ROOT_PASSWORD •••••• Show/);
  assert.ok(!html(r).includes('test-only-pw'), 'the password is hidden');
  r = await A('view:details');
  noError(r, 'details');
  assert.match(words(r), /Network shop_default · 172\./);
  r = await A('view:top');
  noError(r, 'processes');
  assert.match(words(r), /mariadbd/);
  r = await A('view:health');
  noError(r, 'health');

  r = await A('open:sick');
  r = await A('view:health');
  assert.match(words(r), /Health check failed [\d,]+ times? in a row Runs false Every 5 s/);
  r = await A('open:shop-web-1');
  assert.match(words(r), /Health check All .* every \d+ s/);

  for (const s of ['images', 'volumes', 'networks']) {
    r = await A(`tool:${s}`);
    noError(r, s);
  }
  assert.match(words(await A('tool:images')), /mariadb :11\.4 .* shop-db-1/);
  assert.match(words(await A('tool:volumes')), /shop_dbdata Compose project shop shop-db-1/);
  r = await A('tool:networks');
  assert.match(words(r), /shop_default bridge · local 172\.\d+\.0\.0\/16 shop-/);
  r = await A('tool:activity');
  noError(r, 'activity');
});

test('a real Docker: buttons, a Compose file checked and saved, Run a container, workflow blocks', { skip }, async () => {
  const ssh = liveSsh(target);
  const P = await loadPlugin({ dir, ssh, connections: [{ id: 'p1', name: 'Test', protocol: 'sftp' }] });
  const side = { server: 'Test' };
  const note = async (a, v = {}, place = side, panel = 'containers') => said(await P.panelAction(panel, a, v, place));
  assert.match(await note('restart:shop-cache-1'), /shop-cache-1: restarted/);
  assert.match(await note('stop:shop-cache-1'), /stopped/);
  assert.match(await note('start:shop-cache-1'), /started/);
  assert.match(await note('p-restart:shop'), /shop: restarted/);
  assert.match(await note('p-update:shop'), /images pulled, containers up to date/);

  // The project's compose.yaml: checked, a mistake said, saved as it was (with a .bak).
  const place = { server: 'Test', state: { view: 'all' } };
  const A = (a, v = {}) => P.panelAction('docker', a, v, place);
  let r = await A('open-project:shop');
  const text = html(r).match(/<fp-code name="yaml" data-language="yaml">([\s\S]*?)<\/fp-code>/)[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.match(text, /^services:/);
  r = await A('yaml-check', { yaml: text });
  assert.match(words(r), /Docker read it: 3 services, 1 volume\./);
  r = await A('yaml-check', { yaml: text.replace('services:', 'services:\n  broken: [') });
  assert.match(html(r), /class="bad"/);
  const before = await ssh('cat /home/fp/shop/compose.yaml');
  r = await A('yaml-save', { yaml: text });
  assert.match(words(r), /Saved; the old file is kept as compose\.yaml\.bak\./);
  assert.equal(await ssh('cat /home/fp/shop/compose.yaml'), before, 'the same file');
  assert.equal(await ssh('cat /home/fp/shop/compose.yaml.bak'), before);
  assert.equal((await ssh('ls -A /home/fp/shop')).includes('.filepilot-check'), false, 'no check file left');

  // Run a container, its password not on the command line; then remove it.
  await ssh('docker rm -f fp-live-run >/dev/null 2>&1 || true');
  await A('tool:run');
  r = await A('run-go', { image: 'busybox:latest', cname: 'fp-live-run', ph0: '', pc0: '', pi0: '127.0.0.1', ek0: 'APP_SECRET', ev0: "s3cr't value", dk0: 'volume', ds0: '', dd0: '', dr0: false, restart: 'no', network: '', command: 'sleep 300' });
  assert.match(said(r), /fp-live-run is running/);
  assert.match(html(r), /data-action="tab:c:fp-live-run"/);
  assert.equal((await ssh(`docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' fp-live-run`)).includes("APP_SECRET=s3cr't value"), true, 'the value reached Docker whole');
  r = await A('remove:fp-live-run');
  assert.match(said(r), /fp-live-run removed/);

  // An image pulled and removed.
  await A('tool:images');
  r = await A('pull', { pullRef: 'hello-world:latest' });
  assert.match(said(r), /Pulled hello-world:latest/);
  const id = html(await P.renderPanel('docker', place)).match(/data-action="(img-rm:[0-9a-f]+)"[^>]*data-confirm="Remove the image hello-world:latest\?/)?.[1];
  assert.ok(id, 'hello-world is not in use: it can be removed');
  assert.match(said(await A(id)), /Image removed/);

  let s = await P.runStep('restart', { server: 'Test', container: 'shop-cache-1', action: 'restart' });
  assert.match(s.message, /restarted \(Up/);
  s = await P.runStep('exec', { server: 'Test', container: 'shop-db-1', command: 'echo $((40 + 2))' });
  assert.equal(s.values.dockerOutput, '42');
  s = await P.runStep('compose', { server: 'Test', file: '/home/fp/shop/compose.yaml', action: 'up' });
  assert.match(s.message, /3 containers running/);
  s = await P.runStep('prune', { server: 'Test', what: 'images' });
  assert.match(s.values.dockerFreed, /B$/);
});

test('a real Docker: a container’s files through the file pane connection', { skip }, async () => {
  const ssh = liveSsh(target);
  const P = await loadPlugin({ dir, ssh });
  const web = await P.connect({ options: { container: 'shop-web-1', server: 'Test', serverName: 'Test' } });
  assert.match(web.banner.text, /Only \/usr\/share\/nginx\/html \(\/home\/fp\/shop\/html on the server\) is kept/);
  // Busybox (nginx:alpine) and Debian (mariadb): the same listing.
  const etc = await web.list('/etc');
  assert.ok(etc.some((e) => e.name === 'nginx' && e.entry_type === 'directory'));
  assert.ok(etc.some((e) => e.name === 'alpine-release' && e.entry_type === 'file' && e.size > 0));
  const db = await P.connect({ options: { container: 'shop-db-1', server: 'Test' } });
  assert.ok((await db.list('/etc/mysql')).some((e) => e.name === 'my.cnf'));
  assert.equal((await db.stat('/etc/mysql')).entry_type, 'directory');
  const bin = (await db.list('/')).find((e) => e.name === 'bin');
  assert.equal(bin.entry_type, 'directory', 'a link to a folder can be opened');
  assert.match(await db.readText('/etc/hostname'), /^[0-9a-f]{12}\n$/);
  // Written in place: its owner and rights stay; then put back.
  const conf = '/etc/nginx/conf.d/default.conf';
  const was = await web.read(conf);
  const before = (await ssh(`docker exec shop-web-1 stat -c '%U %a' ${conf}`)).trim();
  await web.write(conf, new TextEncoder().encode(new TextDecoder().decode(was) + '# FilePilot was here\n'));
  assert.match(await web.readText(conf), /# FilePilot was here\n$/);
  assert.equal((await ssh(`docker exec shop-web-1 stat -c '%U %a' ${conf}`)).trim(), before);
  await web.write(conf, was);
  assert.equal(await web.readText(conf), new TextDecoder().decode(was));
  // A file bigger than one part, both ways.
  const big = new Uint8Array(300 * 1024).map((_, i) => (i * 7) % 256);
  await web.write('/tmp/fp-big.bin', big, { chunkSize: 64 * 1024 });
  assert.deepEqual(Buffer.from(await web.read('/tmp/fp-big.bin')), Buffer.from(big));
  await web.mkdir('/tmp/fp dir/a', true);
  await web.rename('/tmp/fp-big.bin', '/tmp/fp dir/a/big.bin');
  assert.equal((await web.stat('/tmp/fp dir/a/big.bin')).size, big.length);
  await web.rmdir('/tmp/fp dir', true);
  await assert.rejects(web.stat('/tmp/fp dir'), /Not found/);
  assert.equal(await web.action('restart'), 'shop-web-1 restarted.');
  await assert.rejects(P.connect({ options: { container: 'old-worker' } }), /old-worker is not running: start it to see its files\./);
});

test('a real Docker for a user who needs sudo for it', { skip: skip || (process.env.FP_DOCKER_SSH_SUDO ? false : 'FP_DOCKER_SSH_SUDO not set') }, async () => {
  const log = [];
  const P = await loadPlugin({ dir, ssh: liveSsh(process.env.FP_DOCKER_SSH_SUDO, log) });
  const side = words(await P.renderPanel('containers', { server: 'Sudo' }));
  assert.match(side, /web/);
  assert.ok(log.some((c) => c.startsWith('sudo -n docker ps')), 'tried sudo -n after permission denied');
  const r = await P.renderPanel('docker', { server: 'Sudo', state: { view: 'all' } });
  assert.match(words(r), /docker runs with sudo/);
});
