// Running git in the folder the panel or step is about.

import { PAGE, SEP, hideCredentials, parseFiles, parseLog, webOf } from './parse.js';

/** git's own words, its last lines, without the password or token of an address in them. */
export const gitSaid = (/** @type {{ stderr?: string, stdout?: string }} */ r, lines = 2) => hideCredentials(String(r.stderr || r.stdout || '').trim().split('\n').slice(-lines).join(' '));

/** git, failing with git's own words. */
export async function run(ctx, /** @type {string[]} */ args, options) {
  const r = await ctx.git(args, options);
  if (r.code !== 0) throw new Error(gitSaid(r) || `git ${args[0]} failed`);
  return r.stdout;
}

/** Remote web pages by repository root (asked once). */
const webCache = new Map();
export async function web(ctx) {
  const key = `${ctx.folder.server || ''}|${ctx.folder.root}`;
  if (!webCache.has(key)) {
    const r = await ctx.git(['remote', 'get-url', 'origin']).catch(() => null);
    webCache.set(key, r && r.code === 0 ? webOf(r.stdout) : null);
  }
  return webCache.get(key);
}

export const LOG_FORMAT = ['%H', '%h', '%an', '%ae', '%at', '%D', '%s'].join('%x1f');

export async function commits(ctx, { limit = PAGE, path = '', query = '', author = '', follow = false } = {}) {
  const args = ['log', `-n`, String(limit), `--format=${LOG_FORMAT}`];
  if (query) args.push(`--grep=${query}`, '-i');
  if (author) args.push(`--author=${author}`);
  // --follow (through renames) works for one file only.
  if (path) args.push(...(follow ? ['--follow'] : []), '--', path);
  const r = await ctx.git(args);
  // An empty repository has no history yet: not an error.
  if (r.code !== 0) {
    if (/does not have any commits|bad default revision/.test(r.stderr)) return [];
    throw new Error(gitSaid(r, 3) || 'git log failed');
  }
  return parseLog(r.stdout);
}

/** Commits already read, by repository and full id (a commit never changes); the last few only. */
const details = new Map();

/** A commit's message and files: one `git show` (--raw for the status of each file, --numstat for its lines). */
export async function commitDetail(ctx, /** @type {string} */ hash) {
  if (String(hash).startsWith('-')) throw new Error(`Not a commit: ${hash}`);
  const key = `${ctx.folder.server || ''}|${ctx.folder.root}|${hash}`;
  if (details.has(key)) return details.get(key);
  const out = await run(ctx, ['show', '--raw', '--numstat', '-M', `--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%B%x1e`, hash]);
  const cut = out.indexOf('\x1e');
  const [full, parents, author, email, at, refs, ...body] = out.slice(0, cut < 0 ? out.length : cut).split(SEP);
  const lines = cut < 0 ? [] : out.slice(cut + 1).split('\n').filter(Boolean);
  // ":100644 100644 abc def R096\tfrom\tto" (merges: "::…") → "R096\tfrom\tto", as --name-status prints it.
  const nameStatus = lines
    .filter((l) => l.startsWith(':'))
    .map((l) => {
      const [meta, ...paths] = l.split('\t');
      return [meta.split(' ').pop(), ...paths].join('\t');
    })
    .join('\n');
  const numstat = lines.filter((l) => !l.startsWith(':')).join('\n');
  const d = {
    hash: full.trim(),
    parents: parents.trim() ? parents.trim().split(' ') : [],
    author,
    email,
    at: Number(at) || 0,
    refs: refs ? refs.split(', ').map((r) => r.replace(/^HEAD -> /, '').replace(/^tag: /, '')).filter((r) => r && r !== 'HEAD') : [],
    message: body.join(SEP).trim(),
    files: parseFiles(nameStatus, numstat),
  };
  // Only a full id names the same commit for ever (HEAD, a branch move on).
  if (/^[0-9a-f]{40,64}$/i.test(hash)) {
    details.set(key, d);
    if (details.size > 40) details.delete(details.keys().next().value);
  }
  return d;
}

/** A file's text at a commit ("" when it did not exist then). */
export async function textAt(ctx, /** @type {string} */ hash, /** @type {string} */ path) {
  const r = await ctx.git(['show', `${hash}:${path}`]);
  return r.code === 0 ? r.stdout : '';
}

export const nameOf = (/** @type {string} */ root) => root.split(/[\\/]/).filter(Boolean).pop() || root;
export const joinPath = (/** @type {string} */ root, /** @type {string} */ rel) => `${String(root).replace(/[\\/]+$/, '')}/${rel}`;
export const historyTitle = (ctx) => `History · ${nameOf(ctx.folder.root)}`;

/** Pull the branch, fast-forward only (never a merge by surprise). */
export async function pull(ctx, options) {
  const before = (await run(ctx, ['rev-parse', 'HEAD'], options)).trim();
  await run(ctx, ['pull', '--ff-only'], options);
  const after = (await run(ctx, ['rev-parse', 'HEAD'], options)).trim();
  const count = before === after ? 0 : Number((await run(ctx, ['rev-list', '--count', `${before}..${after}`], options)).trim()) || 0;
  return { before, after, count };
}
