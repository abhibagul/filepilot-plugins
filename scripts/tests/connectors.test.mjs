// PuTTY connector, Open in Terminal, Editor over SSH and Compare files: run
// as FilePilot runs them, with programs "installed" in the harness and the
// command lines FilePilot would start recorded.
// node --test scripts/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

// PuTTY is in the catalogue; the others wait in drafts/.
const dir = (name) => new URL(name === 'putty' ? '../../plugins/putty/' : `../../drafts/${name}/`, import.meta.url);

/** A plugin's helpers (module.exports), without FilePilot. */
async function helpers(name) {
  const code = await readFile(new URL('index.js', dir(name)), 'utf8');
  const module = { exports: {} };
  const noop = () => {};
  vm.runInNewContext(code, { module, TextEncoder, FilePilotAPI: new Proxy({}, { get: () => noop }) });
  return module.exports;
}

const SFTP = { protocol: 'sftp', host: 'shop.example.com', port: 22, user: 'deploy', auth: 'password', hasPassword: true, hostKey: { algorithm: 'ssh-ed25519', fingerprint: 'SHA256:abc' } };
const plain = (v) => JSON.parse(JSON.stringify(v));

// ── PuTTY connector ───────────────────────────────────────────────────────

const PUTTY = 'C:/Program Files/PuTTY/putty.exe';

test('putty: signed in with the password file and the trusted host key, in the folder', async () => {
  const plugin = await loadPlugin({ dir: dir('putty'), programs: [PUTTY] });
  const r = await plugin.runCommand('open', [{ path: '/var/www/shop', isDir: true }], { server: 'Shop', details: { ...SFTP, port: 2222 } });
  assert.match(r.message, /PuTTY opened for deploy@shop\.example\.com in \/var\/www\/shop/);
  const [l] = plugin.record.launches;
  assert.equal(l.program, PUTTY);
  assert.deepEqual(plain(l.args), [
    '-ssh', '-P', '2222', '-l', 'deploy', '-hostkey', 'SHA256:abc', '-pwfile', '<password file>',
    '-t', '-m', `<file start.sh: cd '/var/www/shop' 2>/dev/null || cd; exec "\${SHELL:-/bin/sh}" -l\n>`, 'shop.example.com',
  ]);
});

test('putty: a key goes as a .ppk, a file opens its folder, settings are followed', async () => {
  const plugin = await loadPlugin({ dir: dir('putty'), programs: [PUTTY], settings: { session: 'Dark', hostKey: 'false' } });
  await plugin.runCommand('open', ['/var/www/shop/index.php'], { server: 'Shop', details: { ...SFTP, auth: 'key', keyFormat: 'openssh', hasPassword: false } });
  const args = plain(plugin.record.launches[0].args);
  assert.deepEqual(args.slice(0, 2), ['-load', 'Dark']);
  assert.ok(args.includes('<key file: ppk>') && !args.includes('-hostkey') && !args.includes('-pwfile'));
  assert.match(args.find((a) => a.startsWith('<file')), /cd '\/var\/www\/shop'/);
});

test('putty: says what is missing instead of failing', async () => {
  const none = await loadPlugin({ dir: dir('putty'), programs: [] });
  const r = await none.runCommand('open', [{ path: '/srv', isDir: true }], { server: 'Shop', details: SFTP });
  assert.equal(r.outcome.status, 'error');
  assert.match(r.outcome.title, /not installed/);
  const plugin = await loadPlugin({ dir: dir('putty'), programs: [PUTTY] });
  const jump = await plugin.runCommand('open', [{ path: '/srv', isDir: true }], { server: 'Shop', details: { ...SFTP, jump: { host: 'bastion', port: 22, user: null } } });
  assert.match(jump.outcome.title, /jump host/);
  await assert.rejects(plugin.runCommand('open', [{ path: '/srv', isDir: true }], { server: 'Files', details: { ...SFTP, protocol: 'ftp' } }), /not offer “open” on ftp/);
  await assert.rejects(plugin.runCommand('open', [{ path: 'C:/x', isDir: true }]), /not offer “open” on this computer/);
  assert.equal(plugin.record.launches.length, 0);
});

test('putty: KiTTY gets no -pwfile, and the person may refuse', async () => {
  const kitty = await loadPlugin({ dir: dir('putty'), programs: ['C:/Tools/kitty.exe'], settings: { program: 'C:/Tools/kitty.exe' } });
  const r = await kitty.runCommand('open', [{ path: '/srv', isDir: true }], { server: 'Shop', details: SFTP });
  assert.match(r.message, /KiTTY opened .* \(type the password when it asks\)/);
  assert.ok(!kitty.record.launches[0].args.includes('-pwfile'));
  const refused = await loadPlugin({ dir: dir('putty'), programs: [PUTTY], allowPrograms: false });
  await assert.rejects(refused.runCommand('open', [{ path: '/srv', isDir: true }], { server: 'Shop', details: SFTP }), /did not allow/);
  const H = await helpers('putty');
  assert.equal(H.shellWord("it's"), `'it'\\''s'`);
  assert.equal(H.folderOf({ path: '/a.txt', isDir: false }), '/');
});

test('putty: the settings test finds PuTTY', async () => {
  const plugin = await loadPlugin({ dir: dir('putty'), programs: [PUTTY] });
  assert.match(await plugin.registered.check(), /Found PuTTY: C:\/Program Files\/PuTTY\/putty\.exe/);
  const none = await loadPlugin({ dir: dir('putty'), programs: [] });
  assert.equal((await none.registered.check()).ok, false);
});

// ── Open in Terminal ──────────────────────────────────────────────────────

const SSH = 'C:/Windows/System32/OpenSSH/ssh.exe';
const WT = 'C:/Users/me/AppData/Local/Microsoft/WindowsApps/wt.exe';

test('terminal: Windows Terminal with ssh, no ";" left for it to split at', async () => {
  const plugin = await loadPlugin({ dir: dir('terminal'), programs: [SSH, WT] });
  const r = await plugin.runCommand('open', [{ path: "/var/www/bob's; site", isDir: true }], { server: 'Shop', details: { ...SFTP, port: 2200 } });
  assert.match(r.message, /Opened Windows Terminal for deploy@shop\.example\.com .* \(ssh asks for the password\)/);
  const { program, args } = plugin.record.launches[0];
  assert.equal(program, WT);
  assert.deepEqual(plain(args.slice(0, 7)), ['-w', '0', 'new-tab', '--title', 'Shop', '--', SSH]);
  assert.deepEqual(plain(args.slice(7, 11)), ['-t', '-p', '2200', 'deploy@shop.example.com']);
  assert.equal(args[11], `cd '/var/www/bob'\\''s\\; site' 2>/dev/null || cd && exec \${SHELL:-/bin/sh} -l`);
});

test('terminal: a console window, a key and a jump host', async () => {
  const plugin = await loadPlugin({ dir: dir('terminal'), programs: [SSH], settings: { terminal: 'console' } });
  await plugin.runCommand('open', [{ path: '/srv', isDir: true }], { server: 'Shop', details: { ...SFTP, auth: 'key', keyFormat: 'ppk', jump: { host: 'bastion', port: 2022, user: 'me' } } });
  const { program, args } = plugin.record.launches[0];
  assert.equal(program, SSH);
  assert.deepEqual(plain(args.slice(0, 6)), ['-t', '-i', '<key file: openssh>', '-o', 'IdentitiesOnly=yes', '-J']);
  assert.equal(args[6], 'me@bastion:2022');
});

test('terminal: Mac and Linux', async () => {
  const mac = await loadPlugin({ dir: dir('terminal'), platform: 'mac', programs: ['/usr/bin/ssh', '/System/Applications/Utilities/Terminal.app'] });
  await mac.runCommand('open', [{ path: '/srv/my site', isDir: true }], { server: 'Shop', details: { ...SFTP, auth: 'key' } });
  const m = mac.record.launches[0];
  assert.equal(m.program, '/System/Applications/Utilities/Terminal.app');
  assert.match(m.args[0], /^<file filepilot-ssh\.command: #!\/bin\/sh\nclear\nexec \/usr\/bin\/ssh -t -i '<key file: openssh>' -o IdentitiesOnly=yes deploy@shop\.example\.com 'cd /);
  const linux = await loadPlugin({ dir: dir('terminal'), platform: 'linux', programs: ['/usr/bin/ssh', '/usr/bin/gnome-terminal'] });
  await linux.runCommand('open', [{ path: '/srv', isDir: true }], { server: 'Shop', details: SFTP });
  assert.deepEqual(plain(linux.record.launches[0].args.slice(0, 3)), ['--', '/usr/bin/ssh', '-t']);
  const H = await helpers('terminal');
  assert.deepEqual(plain(H.linuxRun('/usr/bin/konsole', ['ssh'])), ['-e', 'ssh']);
  assert.deepEqual(plain(H.linuxRun('/usr/bin/kitty', ['ssh'])), ['ssh']);
});

// ── Editor over SSH ───────────────────────────────────────────────────────

const CODE = 'C:/Users/me/AppData/Local/Programs/Microsoft VS Code/Code.exe';

test('editor: opens the folder over Remote - SSH', async () => {
  const plugin = await loadPlugin({ dir: dir('editor-ssh'), programs: [CODE] });
  const r = await plugin.runCommand('open', [{ path: '/var/www/my shop', isDir: true }], { server: 'Shop', details: SFTP });
  assert.equal(r.outcome.title, 'Opening /var/www/my shop in VS Code');
  assert.deepEqual(plain(plugin.record.launches[0].args), ['--folder-uri', 'vscode-remote://ssh-remote+deploy@shop.example.com/var/www/my%20shop']);
});

test('editor: another port goes in the extension\'s hex form; Cursor when chosen', async () => {
  const H = await helpers('editor-ssh');
  const a = H.remoteAuthority({ host: 'h.example', user: 'u', port: 2222 });
  assert.equal(Buffer.from(a, 'hex').toString(), '{"hostName":"h.example","user":"u","port":2222}');
  const plugin = await loadPlugin({ dir: dir('editor-ssh'), programs: [CODE, 'C:/Users/me/AppData/Local/Programs/cursor/Cursor.exe'], settings: { editor: 'cursor' } });
  const r = await plugin.runCommand('open', ['/srv/app/index.js'], { server: 'Shop', details: { ...SFTP, auth: 'key' } });
  assert.match(plugin.record.launches[0].program, /Cursor\.exe$/);
  assert.match(plugin.record.launches[0].args[1], /\/srv\/app$/);
  assert.match(r.outcome.details[0], /Cursor signs in with your SSH keys/);
});

// ── Compare files ─────────────────────────────────────────────────────────

const WINMERGE = 'C:/Program Files/WinMerge/WinMergeU.exe';

test('compare: two server files as read-only copies in WinMerge', async () => {
  const plugin = await loadPlugin({ dir: dir('compare'), programs: [WINMERGE], files: { '/srv/a.php': 'a', '/srv/b.php': 'b' } });
  const r = await plugin.runCommand('two', ['/srv/a.php', '/srv/b.php'], { server: 'Shop' });
  assert.equal(r.message, 'Comparing a.php and b.php in WinMerge');
  assert.deepEqual(plain(plugin.record.launches[0].args), [
    '/e', '/u', '/wl', '/wr', '/dl', 'Shop: /srv/a.php', '/dr', 'Shop: /srv/b.php',
    '/tmp/filepilot-launch/copies/srv/a.php', '/tmp/filepilot-launch/copies/srv/b.php',
  ]);
  await assert.rejects(plugin.runCommand('two', ['/srv/a.php'], { server: 'Shop' }), /only when 2 are chosen/);
});

test('compare: with the file of the same name in the other pane', async () => {
  const files = { '/srv/site/Index.php': 'server', 'C:/work/site/index.php': 'mine', 'C:/work/site/other.php': 'x' };
  const plugin = await loadPlugin({ dir: dir('compare'), programs: [WINMERGE], files });
  await plugin.runCommand('other-side', ['/srv/site/Index.php'], { server: 'Shop', otherPane: { path: 'C:/work/site', server: null } });
  const args = plain(plugin.record.launches[0].args);
  assert.deepEqual(args.slice(-3), ['This computer: C:/work/site/index.php', '/tmp/filepilot-launch/copies/srv/site/Index.php', 'C:/work/site/index.php']);
  assert.ok(args.includes('/wl') && !args.includes('/wr'));
  assert.equal(args.at(-1), 'C:/work/site/index.php');
  const missing = await plugin.runCommand('other-side', ['/srv/site/Index.php'], { server: 'Shop', otherPane: { path: 'C:/work', server: null } });
  assert.match(missing.outcome.message, /no Index\.php in C:\/work/);
  const none = await plugin.runCommand('other-side', ['/srv/site/Index.php'], { server: 'Shop' });
  assert.match(none.outcome.message, /other pane first/);
});

test('compare: folders only on this computer; another program with its own arguments', async () => {
  const plugin = await loadPlugin({ dir: dir('compare'), programs: [WINMERGE] });
  await assert.rejects(plugin.runCommand('two', [{ path: '/srv/a', isDir: true }, { path: '/srv/b', isDir: true }], { server: 'Shop' }), /Folders can be compared on this computer only/);
  const vscode = await loadPlugin({ dir: dir('compare'), programs: [CODE], settings: { tool: 'vscode' } });
  const r = await vscode.runCommand('two', [{ path: 'C:/a', isDir: true }, { path: 'C:/b', isDir: true }]);
  assert.match(r.outcome.message, /VS Code compares files, not folders/);
  const other = await loadPlugin({ dir: dir('compare'), programs: ['C:/Tools/diff.exe'], settings: { tool: 'other', program: 'C:/Tools/diff.exe', args: '--title "{leftTitle}" {left} {right}' }, files: { 'C:/a.txt': '1', 'C:/b.txt': '2' } });
  await other.runCommand('two', ['C:/a.txt', 'C:/b.txt']);
  assert.deepEqual(plain(other.record.launches[0].args), ['--title', 'This computer: C:/a.txt', 'C:/a.txt', 'C:/b.txt']);
  const none = await loadPlugin({ dir: dir('compare'), programs: [], files: { 'C:/a.txt': '1', 'C:/b.txt': '2' } });
  assert.match((await none.runCommand('two', ['C:/a.txt', 'C:/b.txt'])).outcome.title, /No compare tool/);
});
