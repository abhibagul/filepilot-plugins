// Commands on files: their history, and comparing them with an earlier version.

import { ago, parseLog, relative } from './parse.js';
import { LOG_FORMAT } from './git.js';

/** The repository a chosen file or folder is in: { root, rel }. */
async function repoOf(ctx) {
  const f = ctx.files[0];
  // A file at a drive's root (C:\a.txt): its folder is C:\ ("C:" alone is the current folder on C).
  const dir = f.isDir ? f.path : f.path.replace(/[\\/][^\\/]*$/, '').replace(/^([A-Za-z]:)$/, '$1\\') || '/';
  const r = await ctx.git(['rev-parse', '--show-toplevel'], { cwd: dir });
  if (r.code !== 0) throw new Error(`${f.name} is not in a Git repository`);
  const root = r.stdout.trim();
  return { root, rel: relative(root, f.path) };
}

FilePilotAPI.registerCommand('file-history', async (ctx) => {
  const { root, rel } = await repoOf(ctx);
  const f = ctx.files[0];
  await ctx.openTab('history', { title: `History · ${f.name}`, folder: root, state: f.isDir ? { path: rel } : { file: rel } });
});

FilePilotAPI.registerCommand('compare-earlier', async (ctx) => {
  const { root, rel } = await repoOf(ctx);
  const f = ctx.files[0];
  const r = await ctx.git(['log', '-n', '30', `--format=${LOG_FORMAT}`, '--follow', '--', rel], { cwd: root });
  const list = parseLog(r.stdout);
  if (!list.length) return { status: 'warn', message: `${f.name} has no commits yet` };
  const answer = await ctx.ask({
    title: `Compare ${f.name} with an earlier version`,
    facts: [rel, `${list.length} commit${list.length === 1 ? '' : 's'}`],
    submit: 'Compare',
    fields: [
      {
        key: 'commit',
        label: 'Version from',
        type: 'select',
        options: list.map((c) => ({ value: c.hash, label: `${c.short} · ${c.subject}`.slice(0, 90), hint: `${c.author}, ${ago(c.at)}` })),
        default: list[0].hash,
      },
    ],
  });
  if (!answer) return;
  const commit = String(answer.commit);
  // The path may have been different then (renames): ask git where it was.
  const then = await ctx.git(['log', '-n', '1', '--format=', '--name-only', '--follow', commit, '--', rel], { cwd: root });
  const oldPath = (then.stdout.trim().split('\n').filter(Boolean)[0] || rel).trim();
  const [before, now] = await Promise.all([ctx.git(['show', `${commit}:${oldPath}`], { cwd: root }), ctx.readText(f.path)]);
  const c = list.find((x) => x.hash === commit);
  await ctx.showDiff({
    title: `${f.name}: ${c ? c.short : commit.slice(0, 7)} and now`,
    fileName: f.name,
    left: { title: `${c ? c.short : commit.slice(0, 7)} · ${c ? c.subject : ''}`.slice(0, 120), text: before.code === 0 ? before.stdout : '' },
    right: { title: 'Now', text: now },
  });
});
