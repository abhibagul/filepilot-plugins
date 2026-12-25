// Workflow steps: pull, check, info, what changed, commit, switch, tag.

import { SEP, parseChanges, parseStatus } from './parse.js';
import { gitSaid, run } from './git.js';

/** The repository a step works in: its "repository" folder, checked. */
async function stepRepo(params, ctx) {
  const where = params.repo && params.repo.path;
  if (!where) throw new Error('Choose the repository’s folder');
  const r = await ctx.git(['rev-parse', '--show-toplevel']);
  if (r.code !== 0) throw new Error(`${where} is not in a Git repository${/not installed/i.test(r.stderr) ? ' (Git is not installed there)' : ''}`);
  return { where: `${where}${params.repo.server ? ` on ${params.repo.server}` : ''}` };
}

async function headInfo(ctx) {
  const [log, br] = await Promise.all([ctx.git(['log', '-1', `--format=%H${'%x1f'}%h${'%x1f'}%s${'%x1f'}%an`]), ctx.git(['rev-parse', '--abbrev-ref', 'HEAD'])]);
  const [hash = '', short = '', subject = '', author = ''] = log.stdout.trim().split(SEP);
  return { hash, short, subject, author, branch: br.code === 0 ? br.stdout.trim() : '' };
}

/** A branch, tag or commit from a step's settings: git must not take it for an option. */
function refWord(/** @type {unknown} */ value) {
  const v = String(value || '').trim();
  if (v.startsWith('-')) throw new Error(`Not a branch, tag or commit: ${v}`);
  return v;
}

const dirtyList = async (ctx) => parseChanges((await ctx.git(['status', '--porcelain=v1'])).stdout);

FilePilotAPI.registerStep('pull', async (params, ctx) => {
  const { where } = await stepRepo(params, ctx);
  const dirty = await dirtyList(ctx);
  if (dirty.length && params.stopIfDirty !== false) {
    return { status: 'error', message: `${dirty.length} uncommitted change${dirty.length === 1 ? '' : 's'} in ${where}: not pulled`, details: dirty.slice(0, 20).map((f) => `${f.code} ${f.path}`) };
  }
  const args = params.mode === 'merge' ? ['pull', '--no-rebase', '--no-edit'] : ['pull', '--ff-only'];
  const before = (await run(ctx, ['rev-parse', 'HEAD'])).trim();
  const r = await ctx.git(args);
  if (r.code !== 0) return { status: 'error', message: `git pull did not work in ${where}: ${gitSaid(r)}` };
  const after = (await run(ctx, ['rev-parse', 'HEAD'])).trim();
  const count = before === after ? 0 : Number((await run(ctx, ['rev-list', '--count', `${before}..${after}`])).trim()) || 0;
  const message = count ? `Pulled ${count} commit${count === 1 ? '' : 's'} into ${where}: ${before.slice(0, 7)} → ${after.slice(0, 7)}` : `${where} was already up to date`;
  return { message, values: { gitCommit: after.slice(0, 7), gitPulled: count } };
});

FilePilotAPI.registerStep('check', async (params, ctx) => {
  const { where } = await stepRepo(params, ctx);
  if (params.behind !== false) await ctx.git(['fetch', '--quiet']);
  const s = parseStatus((await ctx.git(['status', '-b', '--porcelain=v1'])).stdout);
  const head = await headInfo(ctx);
  const problems = [];
  const wanted = refWord(params.branch);
  if (wanted && s.branch !== wanted) problems.push(`on ${s.branch || 'no branch'}, not ${wanted}`);
  if (params.dirty !== false && s.changed + s.untracked) problems.push(`${s.changed + s.untracked} uncommitted change${s.changed + s.untracked === 1 ? '' : 's'}`);
  if (params.behind !== false && s.behind) problems.push(`${s.behind} commit${s.behind === 1 ? '' : 's'} behind ${s.upstream}`);
  if (params.ahead === true && s.ahead) problems.push(`${s.ahead} commit${s.ahead === 1 ? '' : 's'} not pushed`);
  const values = { gitBranch: s.branch || '', gitCommit: head.short };
  if (problems.length) return { status: 'error', message: `${where}: ${problems.join(', ')}`, values };
  return { message: `${where} is ready: ${s.branch || 'detached'} at ${head.short}`, values };
});

FilePilotAPI.registerStep('info', async (params, ctx) => {
  const { where } = await stepRepo(params, ctx);
  const head = await headInfo(ctx);
  const tag = await ctx.git(['describe', '--tags', '--abbrev=0']);
  await ctx.log(`${where}: ${head.branch} at ${head.short}, “${head.subject}” by ${head.author}`);
  return {
    message: `${head.branch || 'detached'} at ${head.short}: ${head.subject}`,
    values: { gitCommit: head.hash, gitShortCommit: head.short, gitBranch: head.branch, gitMessage: head.subject, gitAuthor: head.author, gitTag: tag.code === 0 ? tag.stdout.trim() : '' },
  };
});

FilePilotAPI.registerStep('changed', async (params, ctx) => {
  const { where } = await stepRepo(params, ctx);
  const since = refWord(params.since);
  if (!since) throw new Error('Since which commit, tag or branch? (e.g. v1.2.0)');
  const r = await ctx.git(['diff', '--name-status', '-M', `${since}..HEAD`]);
  if (r.code !== 0) return { status: 'error', message: `${since} is not a commit, tag or branch of ${where}` };
  const files = parseChanges(r.stdout.split('\n').filter(Boolean).map((l) => {
    const [code, a, b] = l.split('\t');
    return `${code[0]}  ${b ? `${a} -> ${b}` : a}`;
  }).join('\n'));
  return {
    message: `${files.length} file${files.length === 1 ? '' : 's'} changed in ${where} since ${since}`,
    details: files.slice(0, 50).map((f) => `${f.code} ${f.path}`),
    values: { gitChangedFiles: files.filter((f) => f.code !== 'D').map((f) => f.path).join('\n'), gitChangedCount: files.length },
  };
});

FilePilotAPI.registerStep('commit', async (params, ctx) => {
  const { where } = await stepRepo(params, ctx);
  const message = String(params.message || '').trim();
  if (!message) throw new Error('A commit message is needed');
  await run(ctx, params.include === 'tracked' ? ['add', '-u'] : ['add', '-A']);
  const staged = await ctx.git(['diff', '--cached', '--name-only']);
  const count = staged.stdout.split('\n').filter(Boolean).length;
  if (!count) return { status: 'ok', message: `Nothing to commit in ${where}` };
  const r = await ctx.git(['commit', '-m', message]);
  if (r.code !== 0) return { status: 'error', message: `git commit did not work: ${gitSaid(r)}` };
  const head = await headInfo(ctx);
  if (params.push === true) {
    const p = await ctx.git(['push']);
    if (p.code !== 0) return { status: 'error', message: `Committed ${head.short}, but git push did not work: ${gitSaid(p)}`, values: { gitCommit: head.short } };
  }
  return { message: `Committed ${count} file${count === 1 ? '' : 's'} in ${where} as ${head.short}${params.push === true ? ', pushed' : ''}`, values: { gitCommit: head.short } };
});

FilePilotAPI.registerStep('checkout', async (params, ctx) => {
  const { where } = await stepRepo(params, ctx);
  const ref = refWord(params.ref);
  if (!ref) throw new Error('Which branch or tag?');
  const dirty = await dirtyList(ctx);
  if (dirty.length) return { status: 'error', message: `${dirty.length} uncommitted change${dirty.length === 1 ? '' : 's'} in ${where}: not switched` };
  const r = await ctx.git(['checkout', ref]);
  if (r.code !== 0) return { status: 'error', message: `Could not switch ${where} to ${ref}: ${gitSaid(r, 1)}` };
  const head = await headInfo(ctx);
  return { message: `${where} is now at ${ref} (${head.short})`, values: { gitCommit: head.short } };
});

FilePilotAPI.registerStep('tag', async (params, ctx) => {
  const { where } = await stepRepo(params, ctx);
  const name = refWord(params.name);
  if (!name || /\s/.test(name)) throw new Error('A tag name without spaces is needed, e.g. deploy-{date}');
  const note = String(params.note || '').trim();
  const r = await ctx.git(note ? ['tag', '-a', name, '-m', note] : ['tag', name]);
  if (r.code !== 0) return { status: 'error', message: `Could not tag ${where}: ${gitSaid(r, 1)}` };
  if (params.push === true) {
    const p = await ctx.git(['push', 'origin', name]);
    if (p.code !== 0) return { status: 'error', message: `Tagged ${name}, but pushing it did not work: ${gitSaid(p, 1)}`, values: { gitTag: name } };
  }
  const head = await headInfo(ctx);
  return { message: `Tagged ${head.short} in ${where} as ${name}${params.push === true ? ', pushed' : ''}`, values: { gitTag: name } };
});
