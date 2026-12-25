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
const html = (r) => String(r && r.html !== undefined ? r.html : r);
/** What people read: the HTML without its style and tags. */
const words = (r) =>
  html(r)
    .replace(/<style>[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => {};
  vm.runInNewContext(code, { module, TextEncoder, btoa, atob, setTimeout, FilePilotAPI: new Proxy({}, { get: () => noop }) });
  return module.exports;
}
const H = await helpers();

const PS = [
  { ID: 'a1b2c3d4e5f6a1b2c3d4e5f6', Names: 'shop-web-1', Image: 'nginx:1.27', Status: 'Up 3 hours (healthy)', State: 'running', Ports: '0.0.0.0:8080->80/tcp, :::8080->80/tcp', Labels: 'com.docker.compose.project=shop,com.docker.compose.service=web,com.docker.compose.project.working_dir=/srv/shop', RunningFor: '3 hours ago', Mounts: '/srv/shop/html' },
  { ID: 'b1b2c3d4e5f6a1b2c3d4e5f6', Names: 'sick', Image: 'busybox', Status: 'Up 12 minutes (unhealthy)', State: 'running', Ports: '', Labels: '', RunningFor: '12 minutes ago', Mounts: '' },
  { ID: 'f6e5d4c3b2a1f6e5d4c3b2a1', Names: 'old-worker', Image: 'busybox', Status: 'Exited (0) 2 days ago', State: 'exited', Ports: '', Labels: '', RunningFor: '2 days ago', Mounts: '' },
];
const PROJECTS = [{ Name: 'shop', Status: 'running(1)', ConfigFiles: '/srv/shop/compose.yaml' }];
const ABOUT = '29.1.3|8|16686661632|Ubuntu 24.04.5 LTS\ncompose:2.40.3+ds1\nid:fp:fp docker\nup:7200.5\n';
const INSPECT = {
  Name: '/shop-web-1',
  Created: '2026-12-20T10:00:00Z',
  RestartCount: 0,
  Image: 'sha256:65645c7bb6a0',
  State: { Status: 'running', Running: true, StartedAt: '2026-12-22T09:00:00Z', Health: { Status: 'healthy', FailingStreak: 0, Log: [] } },
  Config: { Image: 'nginx:1.27', Env: ['DB_PASSWORD=hunter2', 'TZ=UTC'], Cmd: ['nginx', '-g', 'daemon off;'], WorkingDir: '/', Labels: { 'com.docker.compose.project': 'shop' }, Healthcheck: { Test: ['CMD', 'wget', '-qO-', 'http://localhost/'], Interval: 10e9, Retries: 3 } },
  HostConfig: { RestartPolicy: { Name: 'unless-stopped' }, Memory: 0, NanoCpus: 0 },
  Mounts: [{ Type: 'bind', Source: '/srv/shop/html', Destination: '/usr/share/nginx/html', RW: false }],
  NetworkSettings: { Networks: { shop_default: { IPAddress: '172.18.0.2' } } },
};
const SICK = { Name: '/sick', State: { Status: 'running', Running: true, ExitCode: 0, Health: { Status: 'unhealthy', FailingStreak: 58, Log: [{ Start: '2026-12-24T10:41:29Z', End: '2026-12-24T10:41:29.16Z', ExitCode: 1, Output: '' }] } }, Config: { Healthcheck: { Test: ['CMD-SHELL', 'false'], Interval: 5e9, Retries: 1 } }, RestartCount: 0 };
const YAML = 'services:\n  web:\n    image: nginx:1.27\n';
const DFV = {
  Images: [
    { Repository: 'nginx', Tag: '1.27', ID: 'sha256:65645c7bb6a0aaaa', Size: '74.5MB', Containers: '1', CreatedSince: '20 months ago' },
    { Repository: 'busybox', Tag: 'latest', ID: 'sha256:850f8d5ddea5bbbb', Size: '6.8MB', Containers: '2', CreatedSince: '7 months ago' },
    { Repository: 'hello-world', Tag: 'latest', ID: 'sha256:1b44b5a3e06acccc', Size: '10.1kB', Containers: '0', CreatedSince: '1 year ago' },
  ],
  Containers: [
    { Names: 'shop-web-1', State: 'running', Size: '2kB' },
    { Names: 'old-worker', State: 'exited', Size: '114kB' },
  ],
  Volumes: [{ Name: 'shop_dbdata', Links: '1', Size: '156MB', Labels: 'com.docker.compose.project=shop' }],
  BuildCache: [],
};

/** A pretend server: answers docker commands; records them. */
function server(commands, { denied = false, sudoOk = true, files = {} } = {}) {
  return (cmd) => {
    commands.push(cmd);
    const sudo = /(^|[;&|{(]\s*)sudo -n docker/.test(cmd);
    const c = cmd.replace(/sudo -n docker/g, 'docker');
    if (denied && !sudo && /docker /.test(cmd)) throw new Error('Command failed: permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock');
    if (sudo && !sudoOk) throw new Error('Command failed: sudo: a password is required');
    // The environment of Run it, written to a file of its own.
    if (/^umask 077; f=\$\(mktemp\) && printf %s \S+ \| base64 -d > "\$f" && echo "\$f"$/.test(cmd)) return '/tmp/tmp.Env123\n';
    const ps = PS.map((p) => JSON.stringify(p)).join('\n') + '\n';
    // The containers and the Compose projects in one call, as the panels ask.
    if (c.includes('__FILEPILOT_COMPOSE__')) return ps + '__FILEPILOT_COMPOSE__\n' + JSON.stringify(PROJECTS) + '\n' + (c.includes('__FILEPILOT_ABOUT__') ? `__FILEPILOT_ABOUT__\n${ABOUT}` : '');
    // The overview's extras.
    if (c.startsWith('docker stats --no-stream') && c.includes('__FP_4__'))
      return [
        JSON.stringify({ Name: 'shop-web-1', CPUPerc: '0.50%', MemUsage: '12MiB / 1GiB', MemPerc: '1.2%' }),
        '__FP_1__',
        JSON.stringify([SICK]),
        '__FP_2__',
        '@@sick',
        '2026-12-24T10:41:00Z nothing to say',
        '__FP_3__',
        JSON.stringify({ Type: 'container', Action: 'die', Actor: { Attributes: { name: 'crashy', exitCode: '1' } }, time: 1798100000 }),
        JSON.stringify({ Type: 'container', Action: 'die', Actor: { Attributes: { name: 'crashy', exitCode: '1' } }, time: 1798100060 }),
        JSON.stringify({ Type: 'image', Action: 'pull', Actor: { Attributes: { name: 'hello-world:latest' } }, time: 1798100100 }),
        '__FP_4__',
        JSON.stringify(DFV),
      ].join('\n');
    // A container's tab: inspect, its image, then what the view shows.
    if (c.startsWith('docker inspect shop-web-1; echo __FP_1__')) {
      let body = '';
      if (c.includes('docker logs')) body = '2026-12-22T10:00:00.123Z 172.18.0.1 - - "GET / HTTP/1.1" 200 615 "-" "Wget"\n2026-12-22T10:00:01.000Z [warn] slow upstream\n2026-12-22T10:00:02.000Z 172.18.0.1 - - "GET /missing HTTP/1.1" 404 153 "-" "curl"\n';
      if (c.includes('ls -lA')) body = 'total 8\ndrwxr-xr-x    2 root     root          4096 May 13 02:21 conf.d\n-rw-r--r--    1 root     root           615 May 13 02:21 index.html\n__FP_4__\n' + (c.includes('head -c 65536') ? '<h1>hi</h1>' : '');
      if (c.includes('docker top')) body = 'PID USER %CPU RSS ELAPSED COMMAND\n12254 root 0.1 109184 22:44 nginx: master process nginx -g daemon off;\n';
      return `${JSON.stringify([INSPECT])}\n__FP_1__\n2025-04-16T14:50:31Z|74500000\n__FP_2__\n${body}__FP_3__\n${c.includes('docker stats') ? JSON.stringify({ Name: 'shop-web-1', CPUPerc: '2.50%', MemUsage: '12MiB / 1GiB', NetIO: '1kB / 2kB', BlockIO: '0B / 0B', PIDs: '3' }) : ''}\n`;
    }
    if (c.startsWith('docker inspect shop-web-1')) return JSON.stringify([INSPECT]);
    // The side panel's CPU and memory (read on its own when the overview has not).
    if (c === "docker stats --no-stream --format '{{json .}}'") return JSON.stringify({ Name: 'shop-web-1', CPUPerc: '0.50%', MemUsage: '12MiB / 1GiB' }) + '\n';
    // The Images tab.
    if (c.startsWith('docker system df -v')) return `${JSON.stringify(DFV)}\n__FP_1__\n__FP_2__\n${JSON.stringify({ Name: 'shop_default', Driver: 'bridge', Scope: 'local', Id: 'abc', IPAM: { Config: [{ Subnet: '172.18.0.0/16' }] }, Containers: { x: { Name: 'shop-web-1', IPv4Address: '172.18.0.2/16' } } })}\n`;
    // A Compose project's tab: its log, its compose.yaml.
    if (c.includes(' -p shop logs ')) return `shop-web-1  | 2026-12-22T10:00:00Z GET / 200\n__FP_1__\n${files['/srv/shop/compose.yaml'] ?? YAML}__FP_2__\n`;
    if (c.includes('config --quiet')) return 'web\n__FP_1__\nweb\n__FP_2__\n__FP_3__\n DRY-RUN MODE -  web Pulling \n DRY-RUN MODE -  Container shop-web-1  Recreate\n';
    if (c.startsWith('head -c 524288 -- /srv/shop/compose.yaml')) return files['/srv/shop/compose.yaml'] ?? YAML;
    if (c.startsWith('cp -p -- /srv/shop/compose.yaml')) {
      files['/srv/shop/compose.yaml'] = Buffer.from(c.match(/printf %s (\S+) \| base64 -d/)[1].replace(/'/g, ''), 'base64').toString('utf8');
      return '';
    }
    if (c.includes(' run --env-file') || c.includes('docker run -d')) return 'f00dbabe1234f00dbabe1234\n';
    if (c.startsWith("docker inspect --format '{{.Name}}'")) return '/brave_turing\n';
    if (c.startsWith('docker ps -a --no-trunc')) return ps;
    if (c === 'docker compose ls -a --format json') return JSON.stringify(PROJECTS);
    if (c.startsWith('docker image prune') || c.startsWith('docker container prune')) return 'Deleted Images:\n…\nTotal reclaimed space: 200MB\n';
    // The Activity tab: a container stopped, an image pulled.
    if (c.startsWith('docker events --since 1h'))
      return [JSON.stringify({ Type: 'container', Action: 'die', Actor: { Attributes: { name: 'crashy', exitCode: '1' } }, time: 1798100000 }), JSON.stringify({ Type: 'image', Action: 'pull', Actor: { Attributes: { name: 'hello-world:latest' } }, time: 1798100100 })].join('\n');
    return '';
  };
}

test('helpers read what docker prints', () => {
  const c = H.toContainer(PS[0]);
  assert.deepEqual(plain({ name: c.name, state: c.state, health: c.health, project: c.project, service: c.service }), { name: 'shop-web-1', state: 'running', health: 'healthy', project: 'shop', service: 'web' });
  assert.equal(H.toContainer({ Names: 'x', Status: 'Up 2 minutes (Paused)' }).state, 'paused');
  assert.equal(H.toContainer({ Names: 'x', Status: 'Restarting (1) 3 seconds ago' }).state, 'restarting');
  assert.deepEqual(plain(H.shortPorts(PS[0].Ports)), ['8080→80']);
  assert.deepEqual(plain(H.toProjects(PROJECTS)), [{ name: 'shop', status: 'running(1)', files: ['/srv/shop/compose.yaml'], running: 1 }]);
  assert.equal(H.composeCmd({ name: 'my app', files: ['/srv/a b/compose.yaml'] }, 'up -d'), "docker compose -f '/srv/a b/compose.yaml' -p 'my app' up -d");
  assert.equal(H.jsonLines('WARNING: x\n{"a":1}\nnot json\n{"b":2}').length, 2);
  assert.equal(H.explain(new Error('bash: docker: command not found')).kind, 'missing');
  assert.equal(H.explain(new Error('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?')).kind, 'stopped');
  assert.deepEqual(plain(H.envOf([{ Config: { Env: ['API_TOKEN=abc', 'PORT=80'] } }])), [
    { key: 'API_TOKEN', value: '••••••', secret: true },
    { key: 'PORT', value: '80', secret: false },
  ]);
  assert.equal(H.envOf([{ Config: { Env: ['API_TOKEN=abc'] } }], new Set(['API_TOKEN']))[0].value, 'abc', 'shown when asked');
  assert.throws(() => H.checkName('web; rm -rf /'), /not a container name/);
  assert.equal(H.sh("it's"), `'it'\\''s'`);
});

test('helpers: sizes, problems, logs, processes, files, disk', () => {
  assert.equal(H.parseSize('1.703MiB'), 1.703 * 1024 ** 2);
  assert.equal(H.parseSize('456MB'), 456e6);
  assert.equal(H.parseSize('12.3kB'), 12300);
  assert.equal(H.parseSize('0B'), 0);
  assert.equal(H.human(9.6e6), '9.6 MB');
  assert.equal(H.human(456e6), '456 MB');
  assert.equal(H.span(6 * 60e3), '6 minutes');
  const t = (Status, State) => H.toContainer({ Names: 'x', Status, State });
  assert.equal(H.problemOf(t('Up 1 minute (unhealthy)', 'running')).kind, 'unhealthy');
  assert.equal(H.problemOf(t('Restarting (1) 3 seconds ago', 'restarting')).kind, 'restarting');
  assert.equal(H.problemOf(t('Exited (2) 1 minute ago', 'exited')).kind, 'failed');
  assert.equal(H.problemOf(t('Exited (0) 1 minute ago', 'exited')), null, 'stopped as asked');
  assert.equal(H.problemOf(t('Exited (137) 1 minute ago', 'exited')), null, 'killed by docker stop');
  const log = H.parseLog('2026-12-22T10:00:00.123Z [Warning] slow\n2026-12-22T10:00:01Z 2026-12-22 10:00:01 [ERROR] broke\nplain');
  assert.deepEqual(
    plain(log.map((l) => [!!l.at, l.level])),
    [
      [true, 'warn'],
      [false, 'error'],
      [false, ''],
    ],
    'a line with its own time is not given Docker’s',
  );
  const top = H.parseTop('PID USER %CPU RSS ELAPSED COMMAND\n1 root 0.0 100 1:00 nginx: master process nginx -g daemon off;');
  assert.equal(top.rows[0][5], 'nginx: master process nginx -g daemon off;');
  const ls = H.parseLs('total 4\ndrwxr-xr-x 2 root root 4096 May 13 02:21 my dir\nlrwxrwxrwx 1 root root 7 May 13 02:21 bin -> usr/bin\ncrw-rw-rw- 1 root root 1, 3 Dec 23 18:52 null\n-rw-r--r-- 1 root root 615 May 13  2026 index.html');
  assert.deepEqual(
    plain(ls.map((e) => [e.name, e.dir, e.link, e.size])),
    [
      ['my dir', true, null, 4096],
      ['bin', false, 'usr/bin', 7],
      ['index.html', false, null, 615],
      ['null', false, null, 0],
    ],
  );
  const df = H.dfOfVerbose(DFV);
  assert.equal(df.Images.free, 10100, 'only the image no container uses');
  assert.equal(df.Containers.free, 114000);
  assert.equal(df['Local Volumes'].free, 0);
  const a = H.toAbout(ABOUT);
  assert.deepEqual(plain({ v: a.version, c: a.compose, u: a.user, g: a.groups, cpus: a.cpus }), { v: '29.1.3', c: '2.40.3', u: 'fp', g: ['fp', 'docker'], cpus: 8 });
  assert.deepEqual(plain(H.parts('a\n__FP_1__\nb\n__FP_2__\nc', 2)), ['a\n', 'b\n', 'c']);
  assert.equal(H.describeEvent({ Type: 'image', Action: 'pull', Actor: { Attributes: { name: 'nginx:1.27' } }, time: 1 }).kind, 'image');
  // A line with its own time keeps only that one; MariaDB pads an hour before 10 with a space.
  assert.deepEqual(plain(H.parseLog('2026-12-25T04:13:59.88Z 2026-12-25  4:13:59 0 [Note] ready\n2026-12-25T04:13:59.88Z plain line').map((l) => l.at === '')), [true, false]);
  const ev = H.groupEvents([H.describeEvent({ Type: 'container', Action: 'die', Actor: { Attributes: { name: 'x', exitCode: '1' } }, time: 1 }), H.describeEvent({ Type: 'container', Action: 'die', Actor: { Attributes: { name: 'x', exitCode: '1' } }, time: 2 })]);
  assert.deepEqual(plain(ev.map((e) => [e.who, e.what, e.times])), [['x', 'stopped with exit code 1', 2]]);
  // v2: what applying a compose.yaml does, the yaml's changed lines, states in a few words, a container's folder.
  const members = [{ name: 'shop-web-1', service: 'web' }, { name: 'shop-db-1', service: 'db' }, { name: 'shop-cache-1', service: 'cache' }];
  assert.equal(H.dryRunPlan(' DRY-RUN MODE -  web Pulling \n DRY-RUN MODE -  Container shop-db-1  Running\n DRY-RUN MODE -  Container shop-cache-1  Running\n DRY-RUN MODE -  Container shop-web-1  Recreate\n DRY-RUN MODE -  Container shop-web-1  Recreated\n', members), 'Applying it makes web again (new image); db and cache stay as they are.');
  assert.equal(H.dryRunPlan(' DRY-RUN MODE -  Container shop-db-1  Running\n', members), 'Applying it changes nothing that runs.');
  assert.equal(H.dryRunPlan(' DRY-RUN MODE -  Container shop-worker-1  Creating\n DRY-RUN MODE -  Container shop-web-1  Running\n', members), 'Applying it makes shop-worker-1; web stays as it is.');
  assert.equal(H.linesChanged('a\nb\nc', 'a\nB\nc\nd'), 2);
  assert.equal(H.shortState(t('Up 4 minutes (healthy)', 'running')), 'healthy · 4 min');
  assert.equal(H.shortState(t('Up About an hour', 'running')), 'up 1 h');
  assert.equal(H.shortState(t('Exited (0) 2 hours ago', 'exited')), 'exited (0) · 2 h ago');
  assert.equal(H.httpCode('172.18.0.1 - - [24/Dec/2026:10:00:00 +0000] "GET /x HTTP/1.1" 404 153 "-" "curl"'), 404);
  assert.equal(H.httpCode('no status here 404'), 0);
  assert.deepEqual(plain(H.parseEntries('d|4096|1700000000|drwxr-xr-x|root|root|conf.d\nf|12|1700000000|-rw-r--r--|www|www|a b.txt\n__junk\n', '/etc/')).map((e) => [e.path, e.entry_type, e.size, e.owner]), [
    ['/etc/conf.d', 'directory', null, 'root'],
    ['/etc/a b.txt', 'file', 12, 'www'],
  ]);
  assert.equal(H.describeEvent({ Type: 'image', Action: 'delete', Actor: { ID: 'sha256:8c1bdbe92e92a6c632bd8ece95b3547a40c7607df1e44fd91f649a030a4abdd1', Attributes: { name: 'sha256:8c1bdbe92e92a6c632bd8ece95b3547a40c7607df1e44fd91f649a030a4abdd1' } }, time: 1 }).who, '8c1bdbe92e92');
  assert.deepEqual([...H.fromB64(H.bytesB64(new Uint8Array([0, 255, 10])))], [0, 255, 10]);
  assert.deepEqual(plain(H.parseEnvFile('# c\nexport A=1\nB="two words"\nC=x # note\n\nbad line')), [
    { k: 'A', v: '1' },
    { k: 'B', v: 'two words' },
    { k: 'C', v: 'x' },
  ]);
});

test('Run a container: the command, checked; passwords not on the command line', () => {
  const f = { image: 'postgres:17', name: 'reports-db', ports: [{ host: '5433', cont: '5432', ip: '127.0.0.1' }], env: [{ k: 'POSTGRES_PASSWORD', v: "it's secret" }, { k: 'POSTGRES_DB', v: 'reports' }], dirs: [{ kind: 'volume', src: 'reports-data', dst: '/var/lib/postgresql/data', ro: false }], restart: 'unless-stopped', network: '', command: '' };
  const s = H.runSpec(f);
  assert.equal(s.args, '-d --name reports-db -p 127.0.0.1:5433:5432 -v reports-data:/var/lib/postgresql/data --restart unless-stopped postgres:17');
  assert.equal(s.env, "POSTGRES_PASSWORD=it's secret\nPOSTGRES_DB=reports\n");
  assert.ok(!s.preview.includes('secret'), 'the preview hides it');
  assert.match(s.preview, /-e POSTGRES_DB=reports/);
  assert.throws(() => H.runSpec({ ...f, ports: [{ host: '70000', cont: '80' }] }), /not a port of the server/);
  assert.throws(() => H.runSpec({ ...f, dirs: [{ kind: 'bind', src: 'relative', dst: '/x' }] }), /full path of a folder/);
  assert.throws(() => H.runSpec({ ...f, image: 'x; reboot' }), /Write an image/);
  // The command goes to the container word by word: nothing of it runs on the server.
  assert.match(H.runSpec({ ...f, command: 'npm start && echo done > /tmp/x' }).args, / postgres:17 npm start '&&' echo done '>' \/tmp\/x$/);
  assert.match(H.runSpec({ ...f, command: `sh -c "echo \\"hi\\" && sleep 5" 'it''s'` }).args, / postgres:17 sh -c 'echo "hi" && sleep 5' its$/);
  assert.throws(() => H.runSpec({ ...f, command: 'sh -c "echo' }), /double quote in the command is not closed/);
  assert.throws(() => H.runSpec({ ...f, env: [{ k: 'A', v: 'two\nlines' }] }), /line break/);
  assert.equal(H.runSpec({ ...f, ports: [{ host: '80', cont: '80', ip: '0.0.0.0' }], env: [], dirs: [] }).args, '-d --name reports-db -p 80:80 --restart unless-stopped postgres:17');
});

test('the side panel follows the server; buttons run docker there; it opens the tab where asked', async () => {
  const commands = [];
  const P = await loadPlugin({ dir, ssh: server(commands) });
  assert.match(words(await P.renderPanel('containers', {})), /This connection has no SSH/);
  let h = html(await P.renderPanel('containers', { server: 'Live', production: true }));
  assert.match(words(h), /Live Docker 29\.1\.3 · 2 of 3 running/);
  assert.match(words(h), /All 3 Running 2 Look 1 Stopped 1/);
  assert.match(words(h), /Needs a look · 1 sick unhealthy · its check fails/);
  assert.match(words(h), /shop 1 \/ 1 up web healthy · 3 h · :8080/);
  assert.match(words(h), /Other containers old-worker exited \(0\) · 2 d ago/);
  assert.equal(commands.length, 1, 'one SSH call');
  // Drawn again by itself: CPU and memory of the rows read then.
  h = html(await P.renderPanel('containers', { server: 'Live', production: true }));
  assert.match(words(h), /web healthy · 3 h · :8080 12\.6 MB/);
  // Filters: only those that need a look.
  h = html(await P.panelAction('containers', 'side-filter:look', {}, { server: 'Live' }));
  assert.ok(!words(h).includes('old-worker'), 'stopped ones hidden');
  assert.match(words(h), /sick unhealthy/);
  await P.panelAction('containers', 'side-filter:all', {}, { server: 'Live' });
  // Production: restart is confirmed first.
  h = html(await P.renderPanel('containers', { server: 'Live', production: true }));
  assert.match(h, /data-action="restart:shop-web-1"[^>]*data-confirm="Restart shop-web-1 on a production server\?"/);

  commands.length = 0;
  h = html(await P.panelAction('containers', 'restart:shop-web-1', {}, { server: 'Live' }));
  assert.equal(commands[0], 'docker restart shop-web-1');
  assert.match(h, /shop-web-1: restarted\./);

  await P.panelAction('containers', 'shell:shop-web-1', {}, { server: 'Live' });
  assert.deepEqual(plain(P.record.terminals), [{ server: 'Live', command: "docker exec -it shop-web-1 sh -c 'command -v bash >/dev/null && exec bash || exec sh'", title: 'shop-web-1 (shell)' }]);

  commands.length = 0;
  await P.panelAction('containers', 'p-update:shop', {}, { server: 'Live' });
  assert.deepEqual(
    commands.filter((c) => c.includes(' -p shop ')),
    ['docker compose -f /srv/shop/compose.yaml -p shop pull --quiet', 'docker compose -f /srv/shop/compose.yaml -p shop up -d --remove-orphans'],
  );

  // Its files: in FilePilot's file pane, through this server.
  await P.panelAction('containers', 'files:shop-web-1', {}, { server: 'Live' });
  assert.deepEqual(plain(P.record.connections), [{ server: 'Live', title: 'shop-web-1 · container', options: { container: 'shop-web-1', server: 'profile-Live', serverName: 'Live' } }]);

  // A container's name: the server's tab opens on it.
  await P.panelAction('containers', 'go:c:sick', {}, { server: 'Live' });
  const tab = P.record.tabs[0];
  assert.deepEqual(plain({ panelId: tab.panelId, state: tab.state, server: tab.server }), { panelId: 'docker', state: { view: 'all' }, server: 'Live' });
  h = html(await P.renderPanel('docker', { server: 'Live', state: tab.state }));
  assert.match(h, /class="dk-tab on"><button role="tab" aria-selected="true" data-action="tab:c:sick"/);
});

test('the tab: overview, a container (log, details, environment, processes, health, files), production', async () => {
  const commands = [];
  const P = await loadPlugin({ dir, ssh: server(commands) });
  const place = { server: 'Live', state: { view: 'all' } };
  const A = (a, v = {}, p = place) => P.panelAction('docker', a, v, p);
  let h = await P.renderPanel('docker', place);
  const w = words(h);
  assert.match(w, /Docker on Live Ubuntu 24\.04\.5 LTS Docker 29\.1\.3 Compose 2\.40\.3 up 2 hours 8 CPUs 16\.7 GB memory your user is in the docker group/);
  assert.match(w, /Containers 2 of 3 running 1 needs a look · 1 stopped/);
  assert.match(w, /CPU 0\.5% of 8 CPUs highest: shop-web-1, 0\.5%/);
  assert.match(w, /Disk 237 MB used by Docker 124 kB can be freed · Clean up/, 'what nothing uses, not Docker’s "reclaimable"');
  assert.match(w, /sick unhealthy busybox Its health check \(false\) has failed 58 times in a row, every 5 s\. The container still runs; only the check fails\. Last 1 check Log Details Restart/);
  assert.match(html(h), /<span class="sq"><i class="bad"><\/i><\/span>/, 'its last check, failed');
  assert.match(w, /Everything running here .* web shop healthy · 3 h nginx:1\.27 · :8080 0\.5% 12\.6 MB/);
  assert.match(w, /crashy stopped with exit code 1 · 2×/, 'the same thing in a row said once');
  assert.ok(!html(h).includes('data-resize="list"'), 'no list of its own: the Docker panel beside the files is the list');
  assert.match(html(h), /data-action="tool:images"/, 'its tools stay at hand');

  // A container: its log, warnings picked out.
  h = await A('open:shop-web-1');
  assert.match(words(h), /shop-web-1 healthy nginx:1\.27 · running for/);
  assert.match(words(h), /Warnings · 1/);
  assert.match(html(h), /class="dk-ln warn" data-filter-item="log">/);
  assert.match(words(h), /CPU 2\.5% reading every 10 s Memory 12\.6 MB no limit Network 1 kB in 2 kB out · since it started Restarts 0 since it was made/);
  assert.match(words(h), /Following All Warnings · 1 Errors · 0 4xx and 5xx · 1/);
  assert.match(html(h), /<b class="code e4">404<\/b>/);
  assert.match(words(h), /Its files Inside the container browse and edit in the file pane Open html server folder · read only \/srv\/shop\/html → \/usr\/share\/nginx\/html Open/);
  assert.match(words(h), /Health check All wget -qO- http:\/\/localhost\/ every 10 s/);
  h = await A('level:warn');
  assert.ok(!words(h).includes('GET /missing'), 'only warnings');
  h = await A('level:http');
  assert.ok(words(h).includes('GET /missing') && !words(h).includes('"GET / HTTP/1.1" 200'), 'only 4xx and 5xx');
  // Environment: secrets hidden until shown.
  h = await A('view:env');
  assert.match(words(h), /Environment · 2/);
  assert.ok(!html(h).includes('hunter2'), 'secret values are hidden');
  h = await A('show-env:DB_PASSWORD');
  assert.ok(html(h).includes('hunter2'), 'shown when asked');
  assert.match(words(await A('view:details')), /What it runs Command nginx -g daemon off;/);
  assert.match(words(await A('view:health')), /Health check healthy Runs wget -qO- http:\/\/localhost\//);
  // Processes.
  assert.match(words(await A('view:top')), /12254 root 0\.1 112 MB 22:44 nginx: master process nginx -g daemon off;/);
  // Its files: the file pane, inside the container (or at a folder it keeps).
  await A('files:shop-web-1:/usr/share/nginx/html');
  assert.deepEqual(plain(P.record.connections), [{ server: 'Live', title: 'shop-web-1 · container', options: { container: 'shop-web-1', server: 'profile-Live', serverName: 'Live' }, path: '/usr/share/nginx/html' }]);
  await A('folder:/srv/shop/html');
  assert.deepEqual(plain(P.record.folders), [{ server: 'Live', path: '/srv/shop/html' }]);

  // Production: buttons that change something ask first.
  h = html(await P.renderPanel('docker', { ...place, production: true }));
  assert.match(h, /data-action="stop:shop-web-1"[^>]*data-confirm="Stop: This is a production server\. Go ahead\?"/);
  assert.match(h, /data-action="remove:shop-web-1"[^>]*data-confirm="Remove the container shop-web-1\? It is stopped first\. Its volumes stay\. This is a production server\."/);
  assert.ok(!/data-action="view:details"[^>]*data-confirm/.test(h), 'looking asks nothing');

  // Remove: stopped first, then removed; its tab closes.
  commands.length = 0;
  h = await A('remove:shop-web-1');
  assert.match(commands[0], /docker stop shop-web-1 .* && docker rm shop-web-1/);
  assert.match(words(h), /shop-web-1 removed\./);
});

test('the tab: a Compose project’s file, checked and saved (refused when changed on the server)', async () => {
  const commands = [];
  const files = {};
  const P = await loadPlugin({ dir, ssh: server(commands, { files }) });
  const place = { server: 'Live', state: { view: 'all' } };
  const A = (a, v = {}) => P.panelAction('docker', a, v, place);
  let r = await A('open-project:shop');
  assert.match(html(r), /<fp-code name="yaml" data-language="yaml">services:/);
  assert.deepEqual(plain(P.record.code), { yaml: { language: 'yaml' } });
  const text = 'services:\n  web:\n    image: nginx:1.28\n';
  r = await A('yaml-check', { yaml: text });
  assert.match(words(r), /Docker read it: 1 service\. Applying it makes web again \(new image\)\./);
  assert.match(words(r), /compose\.yaml · 1 line changed/);
  assert.match(words(r), /web healthy · 3 h :8080 nginx:1\.27 .* Log Restart Shell Files/);
  assert.match(commands.find((c) => c.includes('config --quiet')), /up -d --dry-run --no-build/);
  const check = commands.find((c) => c.includes('config --quiet'));
  assert.match(check, /-f \/srv\/shop\/\.filepilot-check-\w+\.yaml --project-directory \/srv\/shop -p shop config --quiet/);
  // The text written by a call of its own before (not on the long command line), the file removed after.
  const at = commands.indexOf(check);
  assert.match(commands[at - 1], /^umask 077; printf %s \S+ \| base64 -d > \/srv\/shop\/\.filepilot-check-\w+\.yaml$/);
  assert.ok(!check.includes('base64'));
  assert.match(commands[at + 1], /^rm -f \/srv\/shop\/\.filepilot-check-\w+\.yaml$/);
  r = await A('yaml-save', { yaml: text });
  assert.equal(files['/srv/shop/compose.yaml'], text);
  assert.match(words(r), /Saved; the old file is kept as compose\.yaml\.bak\./);
  // Someone changed it on the server meanwhile: not overwritten.
  files['/srv/shop/compose.yaml'] = 'services: {}\n';
  r = await A('yaml-save', { yaml: 'services:\n  x: {}\n' });
  assert.match(words(r), /The file changed on the server since you opened it/);
  assert.equal(files['/srv/shop/compose.yaml'], 'services: {}\n');
});

test('the tab: images, clean-up, Run a container, sudo only when docker needs it', async () => {
  const commands = [];
  const P = await loadPlugin({ dir, ssh: server(commands, { denied: true }) });
  const place = { server: 'Box', state: { view: 'all' } };
  const A = (a, v = {}) => P.panelAction('docker', a, v, place);
  let h = await P.renderPanel('docker', place);
  assert.match(words(h), /Docker on Box/);
  assert.match(words(h), /docker runs with sudo/);
  assert.ok(commands.some((c) => c.startsWith('sudo -n docker ps')), 'tried sudo -n after permission denied');
  h = await A('tool:images');
  assert.match(words(h), /hello-world :latest .* nothing .* Run… Remove/);
  assert.match(html(h), /data-action="img-rm:1b44b5a3e06acccc"/);
  assert.match(html(h), /disabled title="A container uses it: remove the container first">Remove/);
  commands.length = 0;
  h = await A('prune:images');
  assert.equal(commands[0], 'sudo -n docker image prune -f', 'sudo is remembered for this server');
  assert.match(words(h), /200MB freed/);

  // Run: the form kept between clicks; the environment in a file, not on the command line.
  await A('tool:run');
  h = await A('run-add:ports', { image: 'nginx:1.27', cname: 'web2', ph0: '8081', pc0: '80', pi0: '127.0.0.1', ek0: 'API_TOKEN', ev0: 's3cret', dk0: 'volume', ds0: '', dd0: '', dr0: false, restart: 'no', network: '', command: '' });
  assert.match(html(h), /name="ph1"/);
  assert.match(words(h), /docker run -d \\ --name web2 \\ -p 127\.0\.0\.1:8081:80 \\ -e 'API_TOKEN=••••••' \\ nginx:1\.27/);
  commands.length = 0;
  h = await A('run-go', { ph1: '', pc1: '', pi1: '127.0.0.1' });
  const run = commands.find((c) => c.includes('run --env-file'));
  assert.ok(run && !run.includes('s3cret') && !run.includes(Buffer.from('API_TOKEN=s3cret').toString('base64').slice(0, 12)), 'the password is not on the long command line');
  assert.match(run, /&& sudo -n docker run --env-file \/tmp\/tmp\.Env123 -d --name web2 -p 127\.0\.0\.1:8081:80 nginx:1\.27$/);
  // Written by a call of its own before, removed after.
  const write = commands.findIndex((c) => c.startsWith('umask 077; f=$(mktemp)'));
  assert.ok(write >= 0 && write < commands.indexOf(run));
  assert.equal(Buffer.from(commands[write].match(/printf %s (\S+)/)[1], 'base64').toString(), 'API_TOKEN=s3cret\n');
  assert.equal(commands[commands.indexOf(run) + 1], 'rm -f /tmp/tmp.Env123');
  assert.match(words(h), /web2 is running\./);
  assert.match(html(h), /data-action="tab:c:web2"/, 'its tab opens');

  // sudo wants a password: say what to do.
  const P2 = await loadPlugin({ dir, ssh: server([], { denied: true, sudoOk: false }) });
  h = await P2.renderPanel('containers', { server: 'Box' });
  assert.match(words(h), /Your user may not use Docker .* sudo usermod -aG docker \$USER/);
  await P2.panelAction('containers', 'term:group', {}, { server: 'Box' });
  assert.equal(P2.record.terminals[0].command, 'sudo usermod -aG docker $USER');
});

test('the Activity tab: a container’s name opens its tab, an image’s is only said', async () => {
  const P = await loadPlugin({ dir, ssh: server([]) });
  const place = { server: 'Box', state: { view: 'all' } };
  const h = await P.panelAction('docker', 'tool:activity', {}, place);
  assert.match(html(h), /data-action="open:crashy"/);
  assert.match(html(h), /<b>hello-world:latest<\/b> image pulled/);
  assert.doesNotMatch(html(h), /data-action="open:hello-world/);
});

test('a container’s files in FilePilot’s file pane: listed, read and written through docker exec', async () => {
  const commands = [];
  const got = { tmp: '' };
  const ssh = (cmd) => {
    commands.push(cmd);
    if (cmd.startsWith('docker inspect shop-web-1')) return JSON.stringify([INSPECT]);
    if (cmd.includes('for f in')) return 'd|4096|1739487851|drwxr-xr-x|root|root|conf.d\nf|615|1739487851|-rw-r--r--|root|root|index.html\nl|7|1739487851|lrwxrwxrwx|root|root|bin\n';
    if (cmd.includes('tail -c +')) return Buffer.from('<h1>hi</h1>').toString('base64');
    if (cmd === 'umask 077; mktemp') return '/tmp/tmp.abc\n';
    if (cmd.startsWith('printf %s')) {
      got.tmp += Buffer.from(cmd.split(' ')[2].replace(/'/g, ''), 'base64').toString();
      return '';
    }
    if (cmd.includes('cat > "$1"')) {
      got.written = got.tmp;
      return '';
    }
    if (cmd.includes('if [ -d "$f" ]') && cmd.includes('__FP_NONE__')) return 'f|615|1739487851|-rw-r--r--|root|root|/usr/share/nginx/html/index.html\n';
    if (cmd === 'docker restart shop-web-1') return 'shop-web-1\n';
    return '';
  };
  const P = await loadPlugin({ dir, ssh });
  const conn = await P.connect({ host: 'shop-web-1 · container', options: { container: 'shop-web-1', server: 'Live', serverName: 'Live' } });
  assert.match(conn.banner.text, /You are inside the running container shop-web-1\. Changes apply at once\. Only \/usr\/share\/nginx\/html \(\/srv\/shop\/html on the server\) is kept when the container is made again/);
  assert.deepEqual(plain(conn.banner.actions), [{ id: 'restart', label: 'Restart shop-web-1', confirm: 'Restart shop-web-1? It stops and starts again, e.g. to read a changed configuration.' }]);
  assert.equal(conn.capabilities.atomic_upload, true, 'written whole, in place (its owner and rights stay)');
  const list = await conn.list('/etc');
  assert.deepEqual(plain(list.map((e) => [e.name, e.path, e.entry_type, e.size, e.permissions])), [
    ['conf.d', '/etc/conf.d', 'directory', null, 'rwxr-xr-x'],
    ['index.html', '/etc/index.html', 'file', 615, 'rw-r--r--'],
    ['bin', '/etc/bin', 'symlink', 7, 'rwxrwxrwx'],
  ]);
  assert.match(commands.find((c) => c.includes('for f in')), /^docker exec -u 0 shop-web-1 sh -c '.*' sh \/etc$/);
  const st = await conn.stat('/usr/share/nginx/html/index.html');
  assert.deepEqual(plain([st.name, st.path, st.size]), ['index.html', '/usr/share/nginx/html/index.html', 615]);
  assert.equal(await conn.readText('/usr/share/nginx/html/index.html'), '<h1>hi</h1>');
  await conn.write('/etc/nginx/conf.d/x.conf', 'server { listen 80; }\n');
  assert.equal(got.written, 'server { listen 80; }\n');
  assert.ok(commands.some((c) => c.startsWith(`docker exec -i -u 0 shop-web-1 sh -c 'cat > "$1"' sh /etc/nginx/conf.d/x.conf < /tmp/tmp.abc; r=$?; rm -f /tmp/tmp.abc`)));
  await conn.rename('/etc/a b', '/etc/c');
  assert.ok(commands.some((c) => c.endsWith(`sh -c 'mv -- "$1" "$2"' sh '/etc/a b' /etc/c`)), 'names are quoted');
  assert.equal(await conn.action('restart'), 'shop-web-1 restarted.');
  await assert.rejects(conn.list('relative'), /Not a path in the container/);
  await assert.rejects(conn.rmdir('/', true), /not removed/);
  // A stopped container: said plainly.
  const P2 = await loadPlugin({ dir, ssh: (c) => (c.startsWith('docker inspect') ? JSON.stringify([{ ...INSPECT, State: { Status: 'exited', Running: false } }]) : '') });
  await assert.rejects(P2.connect({ options: { container: 'shop-web-1' } }), /shop-web-1 is not running: start it to see its files\./);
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
