// Git - FilePilot: run as FilePilot runs it, against a real repository
// (git itself answers ctx.git), with a fake origin on GitHub.
// node --test scripts/tests/*.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { loadPlugin } from '../harness.mjs';

const dir = new URL('../../plugins/git/', import.meta.url);
const plain = (v) => JSON.parse(JSON.stringify(v));

async function helpers() {
  const code = await readFile(new URL('index.js', dir), 'utf8');
  const module = { exports: {} };
  const noop = () => {};
  vm.runInNewContext(code, { module, FilePilotAPI: new Proxy({}, { get: () => noop }) });
  return module.exports;
}
const H = await helpers();

let repo = '';
const g = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: '2026-12-20T10:00:00Z', GIT_COMMITTER_DATE: '2026-12-20T10:00:00Z' } });
const commit = (msg) => g('-c', 'user.name=Abhi', '-c', 'user.email=abhi@example.com', 'commit', '-q', '-m', msg);

before(async () => {
  repo = (await mkdtemp(join(tmpdir(), 'fp-git-'))).replace(/\\/g, '/');
  g('init', '-q', '-b', 'main');
  g('remote', 'add', 'origin', 'https://abhi:ghp_SECRET@github.com/abhibagul/site.git');
  await mkdir(join(repo, 'src'));
  await writeFile(join(repo, 'index.php'), '<?php echo "one";\n');
  await writeFile(join(repo, 'src/app.js'), 'let a = 1;\n');
  g('add', '.');
  commit('First version');
  await writeFile(join(repo, 'index.php'), '<?php echo "two";\n');
  await writeFile(join(repo, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  g('add', '.');
  commit('Change the greeting\n\nAnd add the logo.');
  g('mv', 'src/app.js', 'src/main.js');
  g('rm', '-q', 'logo.png');
  commit('Rename app.js');
  await writeFile(join(repo, 'index.php'), '<?php echo "three";\n');
  await writeFile(join(repo, 'new.txt'), 'not added\n');
});
after(async () => {
  await rm(repo, { recursive: true, force: true });
});

/** The plugin, with git answering from the real repository (as FilePilot runs it, no -c options). */
async function load(extra = {}) {
  return loadPlugin({
    dir,
    files: { [`${repo}/index.php`]: '<?php echo "three";\n' },
    git: (args, cwd) => {
      try {
        const out = execFileSync('git', ['--no-pager', '-c', 'core.quotepath=false', '-c', 'color.ui=never', ...args], { cwd, encoding: 'utf8' });
        // FilePilot leaves tokens out of what git prints about remotes.
        return { code: 0, stdout: args[0] === 'remote' ? out.replace(/:\/\/[^@/\s]+@/g, '://') : out };
      } catch (e) {
        return { code: e.status ?? 1, stdout: String(e.stdout || ''), stderr: String(e.stderr || '') };
      }
    },
    ...extra,
  });
}
const folder = (path) => ({ root: repo, path: path || repo });

test('the bar: branch, uncommitted changes, last commit, History and GitHub', async () => {
  const p = await load();
  const html = await p.renderFolderView('bar', folder());
  assert.match(html, /<strong[^>]*>main<\/strong>/);
  assert.match(html, /2 uncommitted/); // index.php changed, new.txt new
  assert.match(html, /Rename app\.js · Abhi/);
  assert.match(html, /href="https:\/\/github\.com\/abhibagul\/site"/);
  assert.doesNotMatch(html, /SECRET/);
  const r = await p.folderViewAction('bar', 'history', {}, folder(`${repo}/src`));
  assert.equal(r.redraw, false);
  assert.deepEqual(plain(p.record.tabs[0]), { panelId: 'history', title: `History · ${repo.split('/').pop()}`, state: { path: 'src' }, folder: { root: repo, path: `${repo}/src`, pane: 'local', server: null, connection: null } });
  // Everything it ran only read.
  assert.ok(p.record.git.every((c) => !c.confirmed));
});

test('the History tab: commits, a commit’s files with counts, compare before and after', async () => {
  const p = await load();
  const place = { folder: folder(), state: { path: '' } };
  let html = await p.renderPanel('history', place);
  assert.match(html, /All commits/);
  for (const m of ['Rename app.js', 'Change the greeting', 'First version']) assert.match(html, new RegExp(m));
  // The newest is shown: a rename and a deletion.
  assert.match(html, /src\/main\.js/);
  assert.match(html, /from src\/app\.js/);
  assert.match(html, />D<\/span>[\s\S]*logo\.png/);
  const hashes = [...html.matchAll(/data-action="commit:([0-9a-f]{40})"/g)].map((m) => m[1]);
  assert.equal(hashes.length, 3);
  ({ html } = await p.panelAction('history', `commit:${hashes[1]}`, {}, place));
  assert.match(html, /And add the logo\./);
  assert.match(html, /binary/);
  assert.match(html, /git-add">\+1<\/span> <span class="git-del">−1/);
  assert.match(html, /github\.com\/abhibagul\/site\/commit\/[0-9a-f]{40}/);
  // Compare index.php: before and after that commit.
  const diffAction = /data-action="(diff:\d+)"/.exec(html.slice(html.indexOf('index.php') - 400))[1];
  await p.panelAction('history', diffAction, {}, place);
  const d = p.record.diffs[0];
  assert.equal(d.left.text, '<?php echo "one";\n');
  assert.equal(d.right.text, '<?php echo "two";\n');
  assert.match(d.title, /^index\.php in [0-9a-f]{7}$/);
  // Search.
  ({ html } = await p.panelAction('history', 'search', { query: 'greeting', author: '' }, place));
  assert.match(html, /Change the greeting/);
  assert.doesNotMatch(html, /First version<\/span>/);
});

test('the side panel follows the repository you are in', async () => {
  const p = await load();
  assert.match(await p.renderPanel('commits', { folder: null }), /No Git folder open/);
  const html = await p.renderPanel('commits', { folder: folder() });
  assert.match(html, /On this computer/);
  assert.equal([...html.matchAll(/data-action="commit:/g)].length, 3);
  const hash = /data-action="commit:([0-9a-f]+)"/.exec(html)[1];
  await p.panelAction('commits', `commit:${hash}`, {}, { folder: folder() });
  assert.deepEqual(plain(p.record.tabs[0].state), { path: '', commit: hash });
});

test('History of this file, through its rename', async () => {
  const p = await load();
  await p.runCommand('file-history', [{ path: `${repo}/src/main.js`, isDir: false }]);
  const t = p.record.tabs[0];
  assert.equal(t.title, 'History · main.js');
  assert.deepEqual(plain(t.state), { file: 'src/main.js' });
  assert.equal(t.folder.root, repo);
  const html = await p.renderPanel('history', { folder: folder(), state: t.state });
  assert.match(html, /History of <span class="fp-mono">src\/main\.js/);
  assert.match(html, /Rename app\.js/);
  assert.match(html, /First version/); // followed through the rename
  assert.doesNotMatch(html, /Change the greeting<\/span>/);
});

test('compare a file with an earlier version (the file as it is now)', async () => {
  const p = await load();
  const hashes = g('log', '--format=%H').trim().split('\n');
  const r = await p.runCommand('compare-earlier', [`${repo}/index.php`], { answers: { commit: hashes[2] } });
  assert.equal(r.asked[0].fields[0].options.length, 2); // the commits that touched index.php
  const d = p.record.diffs[0];
  assert.equal(d.left.text, '<?php echo "one";\n');
  assert.equal(d.right.text, '<?php echo "three";\n');
  assert.equal(d.right.title, 'Now');
  const outside = await load();
  await assert.rejects(outside.runCommand('compare-earlier', [`${tmpdir().replace(/\\/g, '/')}/elsewhere.txt`]), /not in a Git repository|may only run git/);
});

test('reading the repository text: status, log, files and remote addresses', () => {
  assert.deepEqual(plain(H.parseStatus('## main...origin/main [ahead 2, behind 1]\n M a.txt\n?? b.txt\nUU c.txt\n')), {
    branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1, gone: false, changed: 2, untracked: 1, conflicts: 1,
  });
  assert.equal(H.parseStatus('## HEAD (no branch)\n').branch, null);
  assert.equal(H.parseStatus('## No commits yet on main\n').branch, 'main');
  assert.equal(H.parseStatus('## feature...origin/feature [gone]\n').gone, true);
  const web = (u) => { const w = H.webOf(u); return w && [w.host, w.base, w.commit('abc'), w.file('abc', 'a/b.php')]; };
  assert.deepEqual(plain(web('git@github.com:abhibagul/site.git')), ['GitHub', 'https://github.com/abhibagul/site', '/commit/abc', '/blob/abc/a/b.php']);
  assert.deepEqual(plain(web('https://gitlab.com/group/sub/proj.git')), ['GitLab', 'https://gitlab.com/group/sub/proj', '/-/commit/abc', '/-/blob/abc/a/b.php']);
  assert.deepEqual(plain(web('ssh://git@bitbucket.org:22/team/repo.git')), ['Bitbucket', 'https://bitbucket.org/team/repo', '/commits/abc', '/src/abc/a/b.php']);
  assert.equal(web('git@codeberg.org:me/x.git')[0], 'codeberg.org');
  assert.equal(H.webOf(''), null);
  assert.deepEqual(plain(H.parseFiles('R100\told/a.js\tnew/a.js\nM\tb.txt\nA\tc.png', '0\t0\told/a.js => new/a.js\n3\t1\tb.txt\n-\t-\tc.png')), [
    { status: 'R', path: 'new/a.js', from: 'old/a.js', add: 0, del: 0, binary: false },
    { status: 'M', path: 'b.txt', from: 'b.txt', add: 3, del: 1, binary: false },
    { status: 'A', path: 'c.png', from: 'c.png', add: null, del: null, binary: true },
  ]);
  assert.equal(H.relative('D:/work/site', 'D:\\work\\site\\src\\a.js'), 'src/a.js');
  assert.equal(H.ago(1000, 1000 * 1000 + 7200 * 1000), '2 hours ago');
});

test('without git: the bar says so instead of failing', async () => {
  const p = await loadPlugin({ dir, git: () => ({ code: 127, stderr: 'Git is not installed on this computer (git-scm.com)' }) });
  assert.match(await p.renderFolderView('bar', folder()), /Git is not installed here/);
});
