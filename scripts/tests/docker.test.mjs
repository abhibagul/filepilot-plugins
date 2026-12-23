// Containers for Docker: the helpers, and the plugin run as FilePilot runs
// it against a pretend server whose ssh answers like docker does.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/docker/', import.meta.url);
const plain = (v) => JSON.parse(JSON.stringify(v));

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => {};
  vm.runInNewContext(code, { module, FilePilotAPI: new Proxy({}, { get: () => noop }) });
  return module.exports;
}
const H = await helpers();

const PS = [
  { ID: 'a1b2c3d4e5f6a1b2c3d4e5f6', Names: 'shop-web-1', Image: 'nginx:1.27', Status: 'Up 3 hours (healthy)', State: 'running', Ports: '0.0.0.0:8080->80/tcp, :::8080->80/tcp', Labels: 'com.docker.compose.project=shop,com.docker.compose.service=web,com.docker.compose.project.working_dir=/srv/shop', RunningFor: '3 hours ago' },
  { ID: 'f6e5d4c3b2a1f6e5d4c3b2a1', Names: 'old-worker', Image: 'busybox', Status: 'Exited (0) 2 days ago', State: 'exited', Ports: '', Labels: '', RunningFor: '2 days ago' },
];
const PROJECTS = [{ Name: 'shop', Status: 'running(1)', ConfigFiles: '/srv/shop/compose.yaml' }];

/** A pretend server: answers docker commands; records them. */
function server(commands, { denied = false, sudoOk = true } = {}) {
  return (cmd) => {
    commands.push(cmd);
    const sudo = cmd.startsWith('sudo -n ');
    const c = cmd.replace(/^sudo -n /, '');
    if (denied && !sudo) throw new Error('Command failed: permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock');
    if (sudo && !sudoOk) throw new Error('Command failed: sudo: a password is required');
    // The containers and the Compose projects in one call, as the panel asks.
    if (c.includes('__FILEPILOT_COMPOSE__')) return PS.map((p) => JSON.stringify(p)).join('\n') + '\n__FILEPILOT_COMPOSE__\n' + JSON.stringify(PROJECTS) + '\n';
    if (c.startsWith('docker ps -a --no-trunc')) return PS.map((p) => JSON.stringify(p)).join('\n') + '\n';
    if (c === 'docker compose ls -a --format json') return JSON.stringify(PROJECTS);
    if (c.startsWith('docker stats')) return JSON.stringify({ Name: 'shop-web-1', CPUPerc: '0.50%', MemUsage: '12MiB / 1GiB', MemPerc: '1.2%' }) + '\n';
    if (c.startsWith('docker logs')) return '2026-12-22T10:00:00.123Z GET / 200\n2026-12-22T10:00:01.000Z GET /missing 404\n';
    if (c.startsWith('docker inspect')) return JSON.stringify([{ Mounts: [{ Type: 'bind', Source: '/srv/shop/html', Destination: '/usr/share/nginx/html', RW: false }], Config: { Env: ['DB_PASSWORD=hunter2', 'TZ=UTC'] } }]);
    if (c.startsWith('docker system df')) return JSON.stringify({ Type: 'Images', TotalCount: '3', Active: '1', Size: '300MB', Reclaimable: '200MB (66%)' }) + '\n';
    if (c.startsWith('docker image prune')) return 'Deleted Images:\n…\nTotal reclaimed space: 200MB\n';
    return '';
  };
}

test('helpers read what docker prints', () => {
  const c = H.toContainer(PS[0]);
  assert.deepEqual(plain({ name: c.name, state: c.state, health: c.health, project: c.project, service: c.service }), { name: 'shop-web-1', state: 'running', health: 'healthy', project: 'shop', service: 'web' });
  assert.equal(H.toContainer({ Names: 'x', Status: 'Up 2 minutes (Paused)' }).state, 'paused');
  assert.deepEqual(plain(H.shortPorts(PS[0].Ports)), ['8080→80']);
  assert.deepEqual(plain(H.toProjects(PROJECTS)), [{ name: 'shop', status: 'running(1)', files: ['/srv/shop/compose.yaml'], running: 1 }]);
  assert.equal(H.composeCmd({ name: 'my app', files: ['/srv/a b/compose.yaml'] }, 'up -d'), "docker compose -f '/srv/a b/compose.yaml' -p 'my app' up -d");
  assert.equal(H.jsonLines('WARNING: x\n{"a":1}\nnot json\n{"b":2}').length, 2);
  assert.equal(H.explain(new Error('bash: docker: command not found')).kind, 'missing');
  assert.equal(H.explain(new Error('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?')).kind, 'stopped');
  assert.deepEqual(plain(H.envOf([{ Config: { Env: ['API_TOKEN=abc', 'PORT=80'] } }])), [{ key: 'API_TOKEN', value: '••••••' }, { key: 'PORT', value: '80' }]);
  assert.throws(() => H.checkName('web; rm -rf /'), /not a container name/);
  assert.equal(H.sh("it's"), `'it'\\''s'`);
});

test('the side panel follows the server; buttons run docker there', async () => {
  const commands = [];
  const P = await loadPlugin({ dir, ssh: server(commands) });
  assert.match(await P.renderPanel('containers', {}), /Open an SFTP connection/);
  let html = await P.renderPanel('containers', { server: 'Live', production: true });
  assert.match(html, /shop-web-1/);
  assert.match(html, /8080→80/);
  assert.match(html, /healthy/);
  assert.match(html, /1 container running, 1 stopped/);
  assert.match(html, /Compose projects/);
  // Production: restart is confirmed first.
  assert.match(html, /data-action="restart:shop-web-1"[^>]*data-confirm="Restart shop-web-1 on a production server\?"/);

  commands.length = 0;
  html = (await P.panelAction('containers', 'restart:shop-web-1', {}, { server: 'Live' })).html;
  assert.equal(commands[0], 'docker restart shop-web-1');
  assert.match(html, /shop-web-1: restarted\./);

  // A shell: FilePilot's terminal on that server.
  await P.panelAction('containers', 'shell:shop-web-1', {}, { server: 'Live' });
  assert.deepEqual(plain(P.record.terminals), [{ server: 'Live', command: "docker exec -it shop-web-1 sh -c 'command -v bash >/dev/null && exec bash || exec sh'", title: 'shop-web-1 (shell)' }]);

  // Compose update: pull, then up -d, with the project's files.
  commands.length = 0;
  await P.panelAction('containers', 'p-update:shop', {}, { server: 'Live' });
  assert.deepEqual(commands.filter((c) => c.includes(' -p shop ')), ['docker compose -f /srv/shop/compose.yaml -p shop pull --quiet', 'docker compose -f /srv/shop/compose.yaml -p shop up -d --remove-orphans']);

  // A container's tab: log, details with secrets hidden, a folder in the file pane.
  await P.panelAction('containers', 'logs:shop-web-1', {}, { server: 'Live' });
  const tab = P.record.tabs[0];
  assert.deepEqual(plain({ panelId: tab.panelId, state: tab.state, server: tab.server }), { panelId: 'docker', state: { view: 'container', name: 'shop-web-1' }, server: 'Live' });
  html = await P.renderPanel('docker', { server: 'Live', state: tab.state });
  assert.match(html, /GET \/missing 404/);
  html = (await P.panelAction('docker', 'inspect', {}, { server: 'Live', state: tab.state })).html;
  assert.match(html, /\/usr\/share\/nginx\/html/);
  assert.ok(!html.includes('hunter2'), 'secret values are hidden');
  await P.panelAction('docker', 'folder:/srv/shop/html', {}, { server: 'Live', state: tab.state });
  assert.deepEqual(plain(P.record.folders), [{ server: 'Live', path: '/srv/shop/html' }]);
  html = (await P.panelAction('docker', 'find', { find: '404' }, { server: 'Live', state: tab.state })).html;
  assert.match(html, /<mark>404<\/mark>/);
  assert.ok(!/GET \/ 200/.test(html));
});

test('the server tab: clean-up, and sudo only when docker needs it', async () => {
  const commands = [];
  const P = await loadPlugin({ dir, ssh: server(commands, { denied: true }) });
  const place = { server: 'Box', state: { view: 'all' } };
  let html = await P.renderPanel('docker', place);
  assert.match(html, /Docker on Box/);
  assert.ok(commands.some((c) => c.startsWith('sudo -n docker ps')), 'tried sudo -n after permission denied');
  await P.panelAction('docker', 'section:cleanup', {}, place);
  commands.length = 0;
  html = (await P.panelAction('docker', 'prune:images', {}, place)).html;
  assert.equal(commands[0], 'sudo -n docker image prune -f', 'sudo is remembered for this server');
  assert.match(html, /200MB freed/);

  // sudo wants a password: say what to do.
  const P2 = await loadPlugin({ dir, ssh: server([], { denied: true, sudoOk: false }) });
  html = await P2.renderPanel('containers', { server: 'Box' });
  assert.match(html, /add it to the docker group/);
});

test('workflow blocks', async () => {
  const commands = [];
  const P = await loadPlugin({ dir, ssh: server(commands), connections: [{ id: 'p1', name: 'Live', protocol: 'sftp' }] });
  let r = await P.runStep('restart', { server: 'Live', container: 'shop-web-1', action: 'restart' });
  assert.match(r.message, /shop-web-1 on Live: restarted/);
  assert.equal(commands[0], 'docker restart shop-web-1');
  commands.length = 0;
  r = await P.runStep('compose', { server: 'Live', file: '/srv/shop', action: 'update' });
  assert.equal(commands[0], 'docker compose --project-directory /srv/shop pull --quiet');
  assert.equal(commands[1], 'docker compose --project-directory /srv/shop up -d --remove-orphans');
  commands.length = 0;
  r = await P.runStep('exec', { server: 'Live', container: 'app', command: "php artisan cache:clear && echo 'done'" });
  assert.equal(commands[0], `docker exec app sh -c 'php artisan cache:clear && echo '\\''done'\\''' 2>&1`);
  r = await P.runStep('prune', { server: 'Live', what: 'images' });
  assert.equal(r.values.dockerFreed, '200MB');
  await assert.rejects(P.runStep('restart', { server: 'Live', container: 'x;reboot' }), /not a container name/);
});
