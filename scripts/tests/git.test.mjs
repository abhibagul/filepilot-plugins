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
  assert.match(html, new RegExp(`<h2 style="margin:0">${repo.split('/').pop()}</h2>`));
  assert.match(html, /aria-selected="true" data-action="tab:commits">Commits/);
  for (const m of ['Rename app.js', 'Change the greeting', 'First version']) assert.match(html, new RegExp(m));
  // The commit list beside a commit's files: its width is dragged (FilePilot draws the handle).
  assert.match(html, /class="fp-stack git-commits" data-resize="commits" data-resize-min="260"/);
  assert.match(html, /class="fp-stack git-detail"/);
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
  assert.deepEqual(plain(H.parseStatus('## release-0.9...origin/release-0.9 [behind 3]\n')).upstream, 'origin/release-0.9');
  assert.equal(H.parseStatus('## v1.2.x\n').branch, 'v1.2.x');
  assert.equal(H.parseStatus('## No commits yet on main\n').branch, 'main');
  assert.equal(H.parseStatus('## feature...origin/feature [gone]\n').gone, true);
  const web = (u) => { const w = H.webOf(u); return w && [w.host, w.base, w.commit('abc'), w.file('abc', 'a/b.php')]; };
  assert.deepEqual(plain(web('git@github.com:abhibagul/site.git')), ['GitHub', 'https://github.com/abhibagul/site', '/commit/abc', '/blob/abc/a/b.php']);
  assert.deepEqual(plain(web('https://gitlab.com/group/sub/proj.git')), ['GitLab', 'https://gitlab.com/group/sub/proj', '/-/commit/abc', '/-/blob/abc/a/b.php']);
  assert.deepEqual(plain(web('ssh://git@bitbucket.org:22/team/repo.git')), ['Bitbucket', 'https://bitbucket.org/team/repo', '/commits/abc', '/src/abc/a/b.php']);
  assert.equal(web('git@codeberg.org:me/x.git')[0], 'codeberg.org');
  assert.equal(H.webOf(''), null);
  // git's errors quote the remote: its user and token are not shown.
  assert.equal(H.hideCredentials("fatal: unable to access 'https://abhi:ghp_Secret123@github.com/a/b.git/': 403"), "fatal: unable to access 'https://***@github.com/a/b.git/': 403");
  assert.equal(H.hideCredentials('ssh://git@host:22/x and https://github.com/a/b'), 'ssh://***@host:22/x and https://github.com/a/b');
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

// ── Uncommitted changes, branches, pull, and the workflow blocks ─────────

/** A "remote" (bare) repository and a clone of it, both real. */
async function remoteAndClone() {
  const base = (await mkdtemp(join(tmpdir(), 'fp-git-remote-'))).replace(/\\/g, '/');
  const run = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Abhi', '-c', 'user.email=abhi@example.com', ...args], { cwd, encoding: 'utf8' });
  run(base, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  run(base, 'clone', '-q', `${base}/origin.git`, 'work');
  run(base, 'clone', '-q', `${base}/origin.git`, 'other');
  const work = `${base}/work`;
  const other = `${base}/other`;
  await writeFile(join(work, 'index.php'), 'one\n');
  run(work, 'add', '.');
  run(work, 'commit', '-q', '-m', 'First');
  run(work, 'push', '-q', 'origin', 'main');
  run(other, 'pull', '-q', 'origin', 'main');
  return { base, work, other, run };
}

/** The plugin, with git answering in whatever folder it runs (as FilePilot runs it). */
async function loadReal(extra = {}) {
  return loadPlugin({
    dir,
    git: (args, cwd) => {
      try {
        return { code: 0, stdout: execFileSync('git', ['--no-pager', '-c', 'core.quotepath=false', '-c', 'user.name=Abhi', '-c', 'user.email=abhi@example.com', ...args], { cwd, encoding: 'utf8' }) };
      } catch (e) {
        return { code: e.status ?? 1, stdout: String(e.stdout || ''), stderr: String(e.stderr || '') };
      }
    },
    ...extra,
  });
}

test('Changes: uncommitted files, compared with the last commit', async () => {
  const p = await load();
  const place = { folder: folder(), state: { path: '', view: 'changes' } };
  const html = await p.renderPanel('history', place);
  assert.match(html, /aria-selected="true" data-action="tab:changes">Changes · 2/);
  assert.match(html, /index\.php/);
  assert.match(html, /new\.txt/);
  const i = /data-action="wdiff:(\d+)"[^]*?$/.exec(html.slice(0, html.indexOf('index.php') + 400)) ? /index\.php[\s\S]*?data-action="wdiff:(\d+)"/.exec(html)[1] : '0';
  await p.panelAction('history', `wdiff:${i}`, {}, place);
  const d = p.record.diffs[0];
  assert.equal(d.left.text, '<?php echo "two";\n');
  assert.equal(d.right.text, '<?php echo "three";\n');
  assert.equal(d.right.title, 'Now');
});

test('the bar on a branch behind its remote: Pull (asked first) gets the new commits', async () => {
  const { base, work, other, run } = await remoteAndClone();
  try {
    await writeFile(join(other, 'index.php'), 'two\n');
    run(other, 'commit', '-q', '-am', 'Second');
    run(other, 'push', '-q', 'origin', 'main');
    const p = await loadReal({ files: { [`${work}/index.php`]: 'one\n' } });
    const f = { root: work, path: work };
    let html = await p.renderFolderView('bar', f);
    assert.match(html, /up to date/); // not fetched yet
    ({ html } = await p.folderViewAction('bar', 'fetch', {}, f));
    assert.match(html, /↓1/);
    assert.match(html, /data-action="pull"/);
    ({ html } = await p.folderViewAction('bar', 'pull', {}, f));
    assert.match(html, /up to date/);
    assert.deepEqual(plain(p.record.notifications.at(-1)), { title: 'Git', body: `Pulled 1 commit: now at ${run(work, 'rev-parse', '--short=7', 'HEAD').trim()}` });
    assert.ok(p.record.git.some((c) => c.args[0] === 'pull' && c.confirmed));
    // Declined: nothing pulled, nothing said.
    run(other, 'commit', '-q', '--allow-empty', '-m', 'Third');
    run(other, 'push', '-q', 'origin', 'main');
    const no = await loadReal({ confirmGit: false });
    await no.folderViewAction('bar', 'fetch', {}, f);
    await no.folderViewAction('bar', 'pull', {}, f);
    assert.equal(no.record.notifications.length, 0);
    assert.match(await no.renderFolderView('bar', f), /↓1/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('Branches: here and only on the remote; switch (asked first)', async () => {
  const { base, work, other, run } = await remoteAndClone();
  try {
    run(other, 'switch', '-q', '-c', 'feature');
    run(other, 'commit', '-q', '--allow-empty', '-m', 'Feature work');
    run(other, 'push', '-q', 'origin', 'feature');
    run(work, 'fetch', '-q');
    const p = await loadReal();
    const place = { folder: { root: work, path: work }, state: { path: '', view: 'branches' } };
    let html = await p.renderPanel('history', place);
    assert.match(html, /<span class="fp-badge ok">current<\/span> <strong>main/);
    assert.match(html, /Only on the remote[\s\S]*origin\/feature/);
    ({ html } = await p.panelAction('history', 'switch:feature', {}, place));
    assert.match(html, /Now on feature\./);
    assert.equal(run(work, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'feature');
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('workflow blocks: check, pull, current commit, files changed, commit, tag, switch', async () => {
  const { base, work, other, run } = await remoteAndClone();
  try {
    const repo = { repo: { path: work, server: null } };
    const p = await loadReal();
    run(work, 'tag', 'v1.0.0');
    // Ready: nothing uncommitted, not behind.
    let r = await p.runStep('check', { ...repo, branch: 'main' });
    assert.match(r.message, /is ready: main at [0-9a-f]{7}/);
    assert.equal(r.values.gitBranch, 'main');
    // Someone pushed: the check stops the workflow, the pull gets it.
    await writeFile(join(other, 'index.php'), 'two\n');
    await writeFile(join(other, 'about.html'), '<h1>About</h1>\n');
    run(other, 'add', '.');
    run(other, 'commit', '-q', '-m', 'About page');
    run(other, 'push', '-q', 'origin', 'main');
    r = await p.runStep('check', { ...repo, branch: 'main' });
    assert.equal(r.outcome.status, 'error');
    assert.match(r.message, /1 commit behind origin\/main/);
    r = await p.runStep('pull', repo);
    assert.match(r.message, /^Pulled 1 commit into .+work: [0-9a-f]{7} → [0-9a-f]{7}$/);
    assert.equal(r.values.gitPulled, '1');
    assert.ok(p.record.git.some((c) => c.args[0] === 'pull' && c.change && !c.confirmed));
    r = await p.runStep('pull', repo);
    assert.match(r.message, /already up to date/);
    // What changed since the release.
    r = await p.runStep('changed', { ...repo, since: 'v1.0.0' });
    assert.equal(r.values.gitChangedCount, '2');
    assert.deepEqual(r.values.gitChangedFiles.split('\n').sort(), ['about.html', 'index.php']);
    assert.equal((await p.runStep('changed', { ...repo, since: 'no-such-tag' })).outcome.status, 'error');
    // The current commit, for later steps.
    r = await p.runStep('info', repo, { testRun: true });
    assert.equal(r.values.gitMessage, 'About page');
    assert.equal(r.values.gitTag, 'v1.0.0');
    assert.equal(r.values.gitShortCommit.length, 7);
    // Uncommitted: pull refuses, commit takes it, tag marks it, both pushed.
    await writeFile(join(work, 'notes.txt'), 'hello\n');
    assert.match((await p.runStep('pull', repo)).message, /1 uncommitted change .*: not pulled/);
    r = await p.runStep('commit', { ...repo, message: 'Notes of today', push: true });
    assert.match(r.message, /^Committed 1 file in .+ as [0-9a-f]{7}, pushed$/);
    assert.equal(run(other, 'ls-remote', 'origin', 'main').slice(0, 7), r.values.gitCommit);
    assert.match((await p.runStep('commit', { ...repo, message: 'Again' })).message, /Nothing to commit/);
    r = await p.runStep('tag', { ...repo, name: 'deploy-2026-12-22', note: 'Deployed', push: true });
    assert.equal(r.values.gitTag, 'deploy-2026-12-22');
    assert.match(run(other, 'ls-remote', '--tags', 'origin'), /deploy-2026-12-22/);
    // Switch to the release and back.
    r = await p.runStep('checkout', { ...repo, ref: 'v1.0.0' });
    assert.match(r.message, /is now at v1\.0\.0/);
    assert.equal(run(work, 'rev-parse', 'HEAD').trim(), run(work, 'rev-parse', 'v1.0.0^{commit}').trim());
    // Only declared values go to later steps.
    assert.deepEqual(Object.keys(r.values), ['gitCommit']);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('reading changes and branches text', () => {
  assert.deepEqual(plain(H.parseChanges('## main\n M a.txt\nM  b.txt\n?? c.txt\nR  old.txt -> new.txt\nUU d.txt\n D e.txt\n')), [
    { code: 'M', staged: false, path: 'a.txt', from: 'a.txt' },
    { code: 'M', staged: true, path: 'b.txt', from: 'b.txt' },
    { code: '?', staged: false, path: 'c.txt', from: 'c.txt' },
    { code: 'R', staged: true, path: 'new.txt', from: 'old.txt' },
    { code: 'U', staged: true, path: 'd.txt', from: 'd.txt' },
    { code: 'D', staged: false, path: 'e.txt', from: 'e.txt' },
  ]);
  // -z: names as they are (a quote, a backslash, " -> " in a name), a rename's old name after it.
  assert.deepEqual(plain(H.parseChanges('## main\0 M say "hi".txt\0R  new.txt\0old.txt\0?? a -> b.txt\0 M dir\\x.txt\0')), [
    { code: 'M', staged: false, path: 'say "hi".txt', from: 'say "hi".txt' },
    { code: 'R', staged: true, path: 'new.txt', from: 'old.txt' },
    { code: '?', staged: false, path: 'a -> b.txt', from: 'a -> b.txt' },
    { code: 'M', staged: false, path: 'dir\\x.txt', from: 'dir\\x.txt' },
  ]);
  const S = '\x1f';
  const b = H.parseBranches([
    ['refs/heads/main', 'main', 'abc1234', '1700000000', 'Fix', '*', 'origin/main', '[ahead 2, behind 1]'].join(S),
    ['refs/remotes/origin/HEAD', 'origin/HEAD', 'abc1234', '1700000000', 'Fix', ' ', '', ''].join(S),
    ['refs/remotes/origin/feature', 'origin/feature', 'def5678', '1700000100', 'New', ' ', '', ''].join(S),
  ].join('\n'));
  assert.deepEqual(plain(b.map((x) => [x.name, x.current, x.remote, x.ahead, x.behind])), [
    ['main', true, false, 2, 1],
    ['origin/feature', false, true, 0, 0],
  ]);
});
