// Git - FilePilot: built by scripts/bundle.mjs from plugins/git/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── plugins/git/src/parse.js ──────────────────────────────────────────────────

// Reading what git prints: status, log, the files of a commit, branches; links to the web host.

const SEP = '\x1f';
const PAGE = 60;

/** An address's user and password (https://user:token@host/…) left out of what is shown: git's errors quote the remote. */
const hideCredentials = (/** @type {string} */ text) => String(text || '').replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/@]+@/gi, '$1***@');

/** "3 hours ago" from a Unix time. */
function ago(/** @type {number} */ seconds, now = Date.now()) {
  const s = Math.max(0, Math.round(now / 1000 - seconds));
  const units = [
    [31536000, 'year'],
    [2592000, 'month'],
    [604800, 'week'],
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ];
  for (const [size, name] of units) {
    const n = Math.floor(s / /** @type {number} */ (size));
    if (n >= 1) return `${n} ${name}${n === 1 ? '' : 's'} ago`;
  }
  return 'just now';
}

/** "## main...origin/main [ahead 2, behind 1]" and the change lines of `git status -b --porcelain`. */
function parseStatus(/** @type {string} */ text) {
  const lines = String(text || '').split('\n').filter(Boolean);
  const head = lines[0] && lines[0].startsWith('## ') ? lines[0].slice(3) : '';
  // A branch name may hold dots (release-0.9), never two in a row: "..." ends it.
  const m = /^(?:No commits yet on )?((?:[^.\s]|\.(?!\.))+)(?:\.\.\.(\S+))?(?: \[([^\]]*)\])?/.exec(head);
  const tracking = (m && m[3]) || '';
  const n = (/** @type {string} */ word) => Number((new RegExp(`${word} (\\d+)`).exec(tracking) || [])[1] || 0);
  const changes = lines.slice(head ? 1 : 0);
  return {
    branch: head.startsWith('HEAD (no branch)') ? null : m ? m[1] : null,
    upstream: (m && m[2]) || null,
    ahead: n('ahead'),
    behind: n('behind'),
    gone: /gone/.test(tracking),
    changed: changes.filter((l) => !l.startsWith('??')).length,
    untracked: changes.filter((l) => l.startsWith('??')).length,
    conflicts: changes.filter((l) => /^(DD|AU|UD|UA|DU|AA|UU)/.test(l)).length,
  };
}

/** Commits from `git log --format=%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s`. */
function parseLog(/** @type {string} */ text) {
  return String(text || '')
    .split('\n')
    .filter((l) => l.includes(SEP))
    .map((l) => {
      const [hash, short, author, email, at, refs, ...subject] = l.split(SEP);
      return {
        hash,
        short,
        author,
        email,
        at: Number(at) || 0,
        refs: refs ? refs.split(', ').map((r) => r.replace(/^HEAD -> /, '')).filter((r) => r && r !== 'HEAD') : [],
        subject: subject.join(SEP),
      };
    });
}

/** The files a commit changed: `--name-status -M` and `--numstat` together. */
function parseFiles(/** @type {string} */ nameStatus, /** @type {string} */ numstat) {
  const counts = new Map();
  for (const l of String(numstat || '').split('\n').filter(Boolean)) {
    const [add, del, ...rest] = l.split('\t');
    const path = rest.join('\t').replace(/^(.*)\{(.*) => (.*)\}(.*)$/, '$1$3$4').replace(/^.* => /, '');
    counts.set(path, { add: add === '-' ? null : Number(add), del: del === '-' ? null : Number(del) });
  }
  return String(nameStatus || '')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const parts = l.split('\t');
      const code = parts[0][0];
      const path = parts[parts.length - 1];
      const from = code === 'R' || code === 'C' ? parts[1] : path;
      const c = counts.get(path) || { add: 0, del: 0 };
      return { status: code, path, from, add: c.add, del: c.del, binary: c.add === null };
    });
}

/**
 * The web pages of a repository from its origin address (GitHub, GitLab,
 * Bitbucket, Gitea/Forgejo, Azure DevOps, Codeberg…), or null.
 */
function webOf(/** @type {string} */ origin) {
  const url = String(origin || '').trim();
  if (!url) return null;
  let host = '';
  let repoPath = '';
  let m = /^(?:[\w.-]+@)?([\w.-]+):(?!\/)(.+)$/.exec(url); // git@github.com:owner/repo.git
  if (m && !/^[a-z]+:\/\//i.test(url)) [host, repoPath] = [m[1], m[2]];
  else {
    m = /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(url);
    if (!m) return null;
    [host, repoPath] = [m[1], m[2]];
  }
  repoPath = repoPath.replace(/\.git$/, '').replace(/\/+$/, '');
  if (host === 'ssh.dev.azure.com') {
    // v3/org/project/repo
    const [, org, project, repo] = repoPath.split('/');
    return { host: 'Azure DevOps', base: `https://dev.azure.com/${org}/${project}/_git/${repo}`, commit: (/** @type {string} */ h) => `/commit/${h}`, file: (/** @type {string} */ h, /** @type {string} */ p) => `?path=/${p}&version=GC${h}` };
  }
  const base = `https://${host}/${repoPath}`;
  if (/(^|\.)github\.com$/.test(host)) return { host: 'GitHub', base, commit: (h) => `/commit/${h}`, file: (h, p) => `/blob/${h}/${p}` };
  if (/gitlab/.test(host)) return { host: 'GitLab', base, commit: (h) => `/-/commit/${h}`, file: (h, p) => `/-/blob/${h}/${p}` };
  if (/(^|\.)bitbucket\.org$/.test(host)) return { host: 'Bitbucket', base, commit: (h) => `/commits/${h}`, file: (h, p) => `/src/${h}/${p}` };
  return { host, base, commit: (h) => `/commit/${h}`, file: (h, p) => `/src/commit/${h}/${p}` };
}

/** The repository-relative path of `path` under `root` ("" for the root itself). */
function relative(/** @type {string} */ root, /** @type {string} */ path) {
  const n = (/** @type {string} */ p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const r = n(root);
  const p = n(path);
  if (p.toLowerCase() === r.toLowerCase()) return '';
  return p.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? p.slice(r.length + 1) : p;
}

const STATUS_TEXT = { A: 'Added', M: 'Changed', D: 'Deleted', R: 'Renamed', C: 'Copied', T: 'Type changed' };
const STATUS_KIND = { A: 'ok', M: 'info', D: 'error', R: 'warn', C: 'warn', T: 'info' };

/**
 * Uncommitted files from `git status --porcelain=v1` (after its "## branch" line). With -z (names as they are,
 * not quoted, so "café.txt" stays itself): entries end with NUL, and a rename's old name is the entry after it.
 */
function parseChanges(/** @type {string} */ text) {
  const t = String(text || '');
  const one = (/** @type {string} */ x, /** @type {string} */ y, /** @type {string} */ path, /** @type {string} */ from) => ({
    code: x === '?' ? '?' : /U/.test(x + y) || (x === 'A' && y === 'A') || (x === 'D' && y === 'D') ? 'U' : y !== ' ' ? y : x,
    staged: x !== ' ' && x !== '?',
    path,
    from,
  });
  if (t.includes('\0')) {
    const parts = t.split('\0');
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      const l = parts[i];
      if (!l || l.startsWith('## ')) continue;
      const path = l.slice(3);
      out.push(one(l[0], l[1], path, /[RC]/.test(l[0] + l[1]) ? parts[++i] || path : path));
    }
    return out;
  }
  return t
    .split('\n')
    .filter((l) => l && !l.startsWith('## '))
    .map((l) => {
      const rest = l.slice(3);
      const [from, to] = rest.includes(' -> ') ? rest.split(' -> ') : [rest, rest];
      const unq = (/** @type {string} */ p) => p.replace(/^"(.*)"$/, '$1');
      return one(l[0], l[1], unq(to), unq(from));
    });
}

/** Branches from `git for-each-ref` with FORMAT_BRANCH. */
function parseBranches(/** @type {string} */ text) {
  return String(text || '')
    .split('\n')
    .filter((l) => l.includes(SEP))
    .map((l) => {
      const [ref, name, short, at, subject, head, upstream, track] = l.split(SEP);
      return {
        remote: ref.startsWith('refs/remotes/'),
        name,
        short,
        at: Number(at) || 0,
        subject,
        current: head === '*',
        upstream: upstream || null,
        ahead: Number((/ahead (\d+)/.exec(track) || [])[1] || 0),
        behind: Number((/behind (\d+)/.exec(track) || [])[1] || 0),
      };
    })
    .filter((b) => !(b.remote && /\/HEAD$/.test(b.name)));
}
const FORMAT_BRANCH = ['%(refname)', '%(refname:short)', '%(objectname:short)', '%(committerdate:unix)', '%(contents:subject)', '%(HEAD)', '%(upstream:short)', '%(upstream:track)'].join('%1f');

const CHANGE_TEXT = { M: 'Changed', A: 'Added', D: 'Deleted', R: 'Renamed', C: 'Copied', '?': 'New, not tracked', U: 'In conflict', T: 'Type changed' };
const CHANGE_KIND = { M: 'info', A: 'ok', D: 'error', R: 'warn', C: 'warn', '?': '', U: 'error', T: 'info' };

// ── shared/html.js (esc, icon) ────────────────────────────────────────────────

// Writing the HTML of panels, side panels and previews.

/** Text made safe inside HTML, also inside an attribute's quotes. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** One of FilePilot's icons, by its Lucide name (e.g. "RefreshCw"). */
const icon = (name) => `<i data-icon="${name}"></i>`;

// ── plugins/git/src/git.js ────────────────────────────────────────────────────

// Running git in the folder the panel or step is about.

/** git's own words, its last lines, without the password or token of an address in them. */
const gitSaid = (/** @type {{ stderr?: string, stdout?: string }} */ r, lines = 2) => hideCredentials(String(r.stderr || r.stdout || '').trim().split('\n').slice(-lines).join(' '));

/** git, failing with git's own words. */
async function run(ctx, /** @type {string[]} */ args, options) {
  const r = await ctx.git(args, options);
  if (r.code !== 0) throw new Error(gitSaid(r) || `git ${args[0]} failed`);
  return r.stdout;
}

/** Remote web pages by repository root (asked once). */
const webCache = new Map();
async function web(ctx) {
  const key = `${ctx.folder.server || ''}|${ctx.folder.root}`;
  if (!webCache.has(key)) {
    const r = await ctx.git(['remote', 'get-url', 'origin']).catch(() => null);
    webCache.set(key, r && r.code === 0 ? webOf(r.stdout) : null);
  }
  return webCache.get(key);
}

const LOG_FORMAT = ['%H', '%h', '%an', '%ae', '%at', '%D', '%s'].join('%x1f');

async function commits(ctx, { limit = PAGE, path = '', query = '', author = '', follow = false } = {}) {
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
async function commitDetail(ctx, /** @type {string} */ hash) {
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
async function textAt(ctx, /** @type {string} */ hash, /** @type {string} */ path) {
  const r = await ctx.git(['show', `${hash}:${path}`]);
  return r.code === 0 ? r.stdout : '';
}

const nameOf = (/** @type {string} */ root) => root.split(/[\\/]/).filter(Boolean).pop() || root;
const joinPath = (/** @type {string} */ root, /** @type {string} */ rel) => `${String(root).replace(/[\\/]+$/, '')}/${rel}`;
const historyTitle = (ctx) => `History · ${nameOf(ctx.folder.root)}`;

/** Pull the branch, fast-forward only (never a merge by surprise). */
async function pull(ctx, options) {
  const before = (await run(ctx, ['rev-parse', 'HEAD'], options)).trim();
  await run(ctx, ['pull', '--ff-only'], options);
  const after = (await run(ctx, ['rev-parse', 'HEAD'], options)).trim();
  const count = before === after ? 0 : Number((await run(ctx, ['rev-list', '--count', `${before}..${after}`], options)).trim()) || 0;
  return { before, after, count };
}

// ── plugins/git/src/bar.js ────────────────────────────────────────────────────

// The bar above the files of a Git folder: branch, ahead and behind, changes, the last commit.

FilePilotAPI.registerFolderView('bar', {
  render: async (ctx) => {
    const [st, lastR, w] = await Promise.all([
      ctx.git(['status', '-b', '--porcelain=v1', '--untracked-files=normal']),
      ctx.git(['log', '-1', `--format=${LOG_FORMAT}`]),
      web(ctx),
    ]);
    if (st.code !== 0) {
      const missing = /not found|is not installed/i.test(st.stderr);
      return `<div class="fp-row fp-small">${icon('GitBranch')}<span class="fp-muted">${missing ? 'Git is not installed here, so its history cannot be shown.' : esc(hideCredentials(st.stderr.trim().split('\n')[0]) || 'Git could not read this folder')}</span></div>`;
    }
    const s = parseStatus(st.stdout);
    const last = parseLog(lastR.stdout)[0];
    const onServer = !!ctx.folder.server;
    const sync = s.upstream
      ? s.gone
        ? `<span class="fp-badge warn" data-tip="Its branch on the remote was deleted">remote gone</span>`
        : `${s.ahead ? `<span class="fp-badge info" data-tip="${s.ahead} commit${s.ahead === 1 ? '' : 's'} here not on ${esc(s.upstream)} yet">↑${s.ahead}</span>` : ''}${s.behind ? `<span class="fp-badge warn" data-tip="${s.behind} commit${s.behind === 1 ? '' : 's'} on ${esc(s.upstream)} not here yet">↓${s.behind}</span>` : ''}${!s.ahead && !s.behind ? `<span class="fp-badge ok" data-tip="Same as ${esc(s.upstream)} when it was last checked">up to date</span>` : ''}`
      : '<span class="fp-badge" data-tip="This branch follows no branch of a remote">local only</span>';
    const dirtyCount = s.changed + s.untracked;
    const dirty = dirtyCount
      ? `<button class="small quiet" data-action="changes" data-tip="${onServer ? 'Changed on the server and not committed (hand edits?)' : 'Changed and not committed'}: ${s.changed} changed, ${s.untracked} new${s.conflicts ? `, ${s.conflicts} in conflict` : ''}"><span class="fp-badge ${s.conflicts || onServer ? 'error' : 'warn'}">${dirtyCount} uncommitted${onServer ? ' on the server' : ''}</span></button>`
      : '';
    const lastText = last ? `<span class="fp-truncate fp-muted" style="min-width:40px;flex:1" data-tip="${esc(`${last.subject} · ${last.author} · ${last.short}`)}">${esc(last.subject)} · ${esc(last.author)}, ${esc(ago(last.at))}</span>` : '<span class="fp-muted" style="flex:1">No commits yet</span>';
    // Narrow panes: icons only for the buttons, so the branch and what is waiting stay in sight.
    return `<style>@container fp (max-width: 640px) { .git-wide { display: none; } }</style>
    <div class="fp-row fp-small" style="flex-wrap:nowrap;min-width:0">
      ${icon('GitBranch')}<button class="small quiet" data-action="branches" data-tip="Branches"><strong style="white-space:nowrap">${esc(s.branch || 'detached')}</strong></button>${sync}${dirty}
      ${lastText}
      ${s.behind && !s.gone ? `<button class="small primary" data-action="pull" data-tip="git pull --ff-only: get the ${s.behind} new commit${s.behind === 1 ? '' : 's'} (asks first)">${icon('Download')}<span class="git-wide"> Pull</span></button>` : ''}
      <button class="small" data-action="history" data-tip="All commits, changes and branches">${icon('History')}<span class="git-wide"> History</span></button>
      ${w ? `<a class="fp-btn small" href="${esc(w.base)}" data-tip="Open the repository on ${esc(w.host)}">${icon('ExternalLink')}<span class="git-wide"> ${esc(w.host)}</span></a>` : ''}
      ${s.upstream ? `<button class="small quiet icon" data-action="fetch" aria-label="Check origin" data-tip="Check ${esc(s.upstream)} for new commits (git fetch)">${icon('RefreshCw')}</button>` : `<button class="small quiet icon" data-action="refresh" aria-label="Refresh">${icon('RefreshCw')}</button>`}
    </div>`;
  },
  onAction: async (action, values, ctx) => {
    if (action === 'history') {
      await ctx.openTab('history', { title: historyTitle(ctx), state: { path: relative(ctx.folder.root, ctx.folder.path) } });
      return false;
    }
    if (action === 'changes' || action === 'branches') {
      await ctx.openTab('history', { title: historyTitle(ctx), state: { path: '', view: action } });
      return false;
    }
    if (action === 'fetch') await ctx.git(['fetch', '--quiet', '--prune']);
    if (action === 'pull') {
      const r = await pull(ctx).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
      if ('error' in r) {
        // A declined question needs no message; git's own reason does.
        if (!/did not allow/.test(r.error)) await FilePilotAPI.notify('Git: pull did not work', r.error);
      } else await FilePilotAPI.notify('Git', r.count ? `Pulled ${r.count} commit${r.count === 1 ? '' : 's'}: now at ${r.after.slice(0, 7)}` : 'Already up to date');
    }
    return true;
  },
});

// ── plugins/git/src/side-panel.js ─────────────────────────────────────────────

// The side panel: recent commits of the repository you are in.

FilePilotAPI.registerPanel('commits', {
  title: 'Git',
  icon: 'GitBranch',
  render: async (ctx) => {
    if (!ctx || !ctx.folder) {
      return `<div class="fp-empty">${icon('GitBranch')}<h2>No Git folder open</h2><p>Open a folder that is a Git repository (on this computer or an SFTP server): its commits show here.</p></div>`;
    }
    const [list, st] = await Promise.all([commits(ctx, { limit: 30 }), ctx.git(['status', '-b', '--porcelain=v1'])]);
    const s = parseStatus(st.stdout);
    const rows = list
      .map(
        (c) => `<li><button class="fp-item" data-action="commit:${esc(c.hash)}">
          <span class="fp-item-main"><span class="fp-item-title fp-truncate">${esc(c.subject)}</span>
          <span class="fp-item-sub fp-truncate">${esc(c.author)} · ${esc(ago(c.at))} · <span class="fp-mono">${esc(c.short)}</span></span></span></button></li>`,
      )
      .join('');
    return `<div class="fp-between"><h2 style="margin:0" class="fp-truncate">${esc(nameOf(ctx.folder.root))}</h2><button class="small" data-action="all">${icon('History')} Full history</button></div>
      <div class="fp-hint">${esc(ctx.folder.server ? `On ${ctx.folder.server}` : 'On this computer')} · <strong>${esc(s.branch || 'detached')}</strong>${s.ahead ? ` · ↑${s.ahead}` : ''}${s.behind ? ` · ↓${s.behind}` : ''}</div>
      ${s.changed + s.untracked ? `<button class="small" data-action="changes">${icon('Pencil')} ${s.changed + s.untracked} uncommitted change${s.changed + s.untracked === 1 ? '' : 's'}</button>` : ''}
      ${list.length ? `<ul class="fp-list">${rows}</ul>` : '<div class="fp-hint">No commits yet.</div>'}`;
  },
  onAction: async (action, values, ctx) => {
    if (!ctx || !ctx.folder) return true;
    if (action === 'all') await ctx.openTab('history', { title: historyTitle(ctx), state: { path: '' } });
    if (action === 'changes') await ctx.openTab('history', { title: historyTitle(ctx), state: { path: '', view: 'changes' } });
    if (action.startsWith('commit:')) await ctx.openTab('history', { title: historyTitle(ctx), state: { path: '', commit: action.slice(7) } });
    return false;
  },
});

// ── plugins/git/src/history.js ────────────────────────────────────────────────

// The History tab: commits, uncommitted changes, branches.

/** What each History tab shows now (by repository and its tab's state). */
const views = new Map();
function viewOf(ctx) {
  const key = `${ctx.folder.server || ''}|${ctx.folder.root}|${JSON.stringify(ctx.state || {})}`;
  if (!views.has(key)) {
    const st = ctx.state || {};
    views.set(key, { tab: st.view || 'commits', path: st.path || '', file: st.file || '', commit: st.commit || '', query: '', author: '', limit: PAGE, note: null });
  }
  return views.get(key);
}

const HISTORY_STYLE = `<style>
  /* The commits beside a commit's files; the list's width is dragged (data-resize). */
  .git-cols { display: flex; gap: 12px; align-items: flex-start; }
  .git-cols > .git-commits { flex: 0 0 40%; min-width: 260px; }
  .git-cols > .git-detail { flex: 1; min-width: 0; }
  @container fp (max-width: 720px) { .git-cols { flex-direction: column; align-items: stretch; } .git-cols > .git-commits { width: auto !important; flex: none !important; min-width: 0; } .git-cols > .fp-resize { display: none; } }
  .git-list { max-height: calc(100vh - 250px); overflow: auto; }
  .git-list li.on { background: var(--fp-hover); box-shadow: inset 3px 0 0 var(--fp-brand); }
  .git-msg { white-space: pre-wrap; margin: 0; font-size: 12px; line-height: 1.5; }
  .git-num { font-variant-numeric: tabular-nums; font-size: 11px; white-space: nowrap; }
  .git-add { color: var(--fp-ok); } .git-del { color: var(--fp-error); }
  .git-ref { font-size: 10px; }
</style>`;

async function commitsView(ctx, v, w) {
  const scope = v.file || v.path;
  const list = await commits(ctx, { limit: v.limit, path: scope, query: v.query, author: v.author, follow: !!v.file });
  if (!v.commit && list[0]) v.commit = list[0].hash;
  const rows = list
    .map(
      (c) => `<li class="${c.hash === v.commit ? 'on' : ''}"><button class="fp-item" data-action="commit:${esc(c.hash)}">
        <span class="fp-item-main"><span class="fp-item-title fp-truncate">${esc(c.subject)}</span>
        <span class="fp-item-sub fp-truncate">${esc(c.author)} · ${esc(ago(c.at))} · <span class="fp-mono">${esc(c.short)}</span>${c.refs
          .slice(0, 3)
          .map((r) => ` <span class="fp-badge git-ref ${r.startsWith('tag:') ? 'warn' : 'info'}">${esc(r.replace(/^tag: /, ''))}</span>`)
          .join('')}</span></span></button></li>`,
    )
    .join('');
  let detail = '<div class="fp-hint">Choose a commit.</div>';
  if (v.commit) {
    try {
      const d = await commitDetail(ctx, v.commit);
      const [subject, ...bodyLines] = d.message.split('\n');
      const body = bodyLines.join('\n').trim();
      const files = d.files
        .map((f, i) => {
          const nums = f.binary ? '<span class="fp-muted git-num">binary</span>' : `<span class="git-num"><span class="git-add">+${f.add}</span> <span class="git-del">−${f.del}</span></span>`;
          const page = w && f.status !== 'D' ? `<a class="fp-btn small quiet" href="${esc(w.base + w.file(d.hash, f.path))}" data-tip="Open on ${esc(w.host)}">${icon('ExternalLink')}</a>` : '';
          return `<li><span class="fp-badge ${STATUS_KIND[f.status] || ''}" data-tip="${esc(STATUS_TEXT[f.status] || f.status)}">${esc(f.status)}</span>
            <span class="fp-item-main"><span class="fp-item-title fp-truncate fp-mono" data-tip="${esc(f.from !== f.path ? `${f.from} → ${f.path}` : f.path)}">${esc(f.path)}</span>${f.from !== f.path ? `<span class="fp-item-sub fp-truncate">from ${esc(f.from)}</span>` : ''}</span>
            ${nums}
            ${f.binary ? '' : `<button class="small" data-action="diff:${i}">${icon('GitCompareArrows')} Compare</button>`}${page}</li>`;
        })
        .join('');
      const totalAdd = d.files.reduce((n, f) => n + (f.add || 0), 0);
      const totalDel = d.files.reduce((n, f) => n + (f.del || 0), 0);
      detail = `<div class="fp-card">
          <div class="fp-between"><h2 style="margin:0">${esc(subject)}</h2>${w ? `<a class="fp-btn small" href="${esc(w.base + w.commit(d.hash))}">${icon('ExternalLink')} ${esc(w.host)}</a>` : ''}</div>
          <div class="fp-hint">${esc(d.author)} &lt;${esc(d.email)}&gt; · ${esc(new Date(d.at * 1000).toLocaleString())} (${esc(ago(d.at))})</div>
          <div class="fp-row fp-small"><span class="fp-mono" data-tip="The commit's full id">${esc(d.hash)}</span>${d.parents.length > 1 ? '<span class="fp-badge">merge</span>' : ''}${d.refs.map((r) => `<span class="fp-badge info">${esc(r)}</span>`).join('')}</div>
          ${body ? `<p class="git-msg">${esc(body)}</p>` : ''}
        </div>
        <div class="fp-between"><div class="fp-card-title">${d.files.length} file${d.files.length === 1 ? '' : 's'} changed</div><span class="git-num"><span class="git-add">+${totalAdd}</span> <span class="git-del">−${totalDel}</span></span></div>
        ${d.files.length ? `<ul class="fp-list">${files}</ul>` : '<div class="fp-hint">No file changes (a merge, or an empty commit).</div>'}`;
    } catch (e) {
      detail = `<div class="fp-notice error">${icon('CircleAlert')}<div>${esc(e instanceof Error ? e.message : String(e))}</div></div>`;
    }
  }
  return `<div class="git-cols">
      <div class="fp-stack git-commits" data-resize="commits" data-resize-min="260" data-resize-label="Width of the commit list">
        <div class="fp-row"><input name="query" placeholder="Search messages" value="${esc(v.query)}" style="flex:1;min-width:0"><input name="author" placeholder="Author" value="${esc(v.author)}" style="width:110px"><button class="small" data-action="search">${icon('Search')}</button></div>
        ${list.length ? `<ul class="fp-list git-list">${rows}</ul>` : '<div class="fp-hint">No commits match.</div>'}
        ${list.length >= v.limit ? `<button class="small" data-action="more">Show ${PAGE} more</button>` : ''}
      </div>
      <div class="fp-stack git-detail">${detail}</div>
    </div>`;
}

async function changesView(ctx) {
  const st = await ctx.git(['status', '-b', '--porcelain=v1', '-z', '--untracked-files=all']);
  const list = parseChanges(st.stdout);
  const onServer = !!ctx.folder.server;
  if (!list.length) return `<div class="fp-empty">${icon('CircleCheck')}<h2>Nothing uncommitted</h2><p>Every file is as in the last commit.</p></div>`;
  const rows = list
    .map(
      (f, i) => `<li><span class="fp-badge ${CHANGE_KIND[f.code] || ''}" data-tip="${esc(CHANGE_TEXT[f.code] || f.code)}${f.staged ? ' (staged)' : ''}">${esc(f.code === '?' ? 'new' : f.code)}</span>
        <span class="fp-item-main"><span class="fp-item-title fp-truncate fp-mono">${esc(f.path)}</span>${f.from !== f.path ? `<span class="fp-item-sub fp-truncate">from ${esc(f.from)}</span>` : ''}</span>
        ${f.code === 'D' ? '' : `<button class="small" data-action="wdiff:${i}" data-tip="The last commit and the file as it is now">${icon('GitCompareArrows')} Compare</button>`}</li>`,
    )
    .join('');
  return `${onServer ? `<div class="fp-notice warn">${icon('TriangleAlert')}<div>These files were changed on the server and are not in any commit: often edits made there by hand, which the next pull may clash with or a deploy may overwrite.</div></div>` : ''}
    <div class="fp-card-title">${list.length} uncommitted change${list.length === 1 ? '' : 's'}</div>
    <ul class="fp-list">${rows}</ul>`;
}

async function branchesView(ctx) {
  const [r, st] = await Promise.all([ctx.git(['for-each-ref', '--sort=-committerdate', `--format=${FORMAT_BRANCH}`, 'refs/heads', 'refs/remotes']), ctx.git(['status', '--porcelain=v1'])]);
  const list = parseBranches(r.stdout);
  const dirty = parseChanges(st.stdout).length > 0;
  const localNames = new Set(list.filter((b) => !b.remote).map((b) => b.name));
  const row = (b) => `<li><span class="fp-item-main"><span class="fp-item-title fp-truncate">${b.current ? '<span class="fp-badge ok">current</span> ' : ''}<strong>${esc(b.name)}</strong>
      ${b.ahead ? `<span class="fp-badge info">↑${b.ahead}</span>` : ''}${b.behind ? `<span class="fp-badge warn">↓${b.behind}</span>` : ''}</span>
      <span class="fp-item-sub fp-truncate">${esc(b.subject)} · ${esc(ago(b.at))} · <span class="fp-mono">${esc(b.short)}</span></span></span>
      ${b.current ? '' : `<button class="small" data-action="switch:${esc(b.remote ? b.name.replace(/^[^/]+\//, '') : b.name)}" ${dirty ? 'disabled data-tip="Commit or put aside the uncommitted changes first"' : 'data-tip="git switch (asks first)"'}>Switch</button>`}</li>`;
  const locals = list.filter((b) => !b.remote);
  // Remote branches that have no local branch of the same name.
  const remotes = list.filter((b) => b.remote && !localNames.has(b.name.replace(/^[^/]+\//, '')));
  return `<div class="fp-card-title">Branches here</div>
    ${locals.length ? `<ul class="fp-list">${locals.map(row).join('')}</ul>` : '<div class="fp-hint">None.</div>'}
    ${remotes.length ? `<div class="fp-card-title">Only on the remote</div><ul class="fp-list">${remotes.map(row).join('')}</ul>` : ''}`;
}

async function renderHistory(ctx) {
  if (!ctx || !ctx.folder) return `<div class="fp-empty">${icon('GitBranch')}<h2>No repository</h2><p>Open this from the Git bar of a folder.</p></div>`;
  const v = viewOf(ctx);
  const [w, st] = await Promise.all([web(ctx), ctx.git(['status', '-b', '--porcelain=v1'])]);
  const s = parseStatus(st.stdout);
  const body = v.tab === 'changes' ? await changesView(ctx) : v.tab === 'branches' ? await branchesView(ctx) : await commitsView(ctx, v, w);
  const scopeText = v.file ? `History of <span class="fp-mono">${esc(v.file)}</span>` : v.path ? `Commits that touch <span class="fp-mono">${esc(v.path)}/</span>` : esc(nameOf(ctx.folder.root));
  const tab = (id, label) => `<button aria-selected="${v.tab === id}" data-action="tab:${id}">${label}</button>`;
  const dirtyCount = s.changed + s.untracked;
  return `${HISTORY_STYLE}
    <div class="fp-between"><div><h2 style="margin:0">${scopeText}</h2><div class="fp-hint">${esc(ctx.folder.root)}${ctx.folder.server ? ` on ${esc(ctx.folder.server)}` : ''} · <strong>${esc(s.branch || 'detached')}</strong>${s.ahead ? ` · ↑${s.ahead}` : ''}${s.behind ? ` · ↓${s.behind}` : ''}</div></div>
      <div class="fp-row">${v.file || v.path ? `<button class="small" data-action="scope:all">${icon('History')} All commits</button>` : ''}
        ${s.behind && !s.gone ? `<button class="small primary" data-action="pull">${icon('Download')} Pull ${s.behind}</button>` : ''}
        ${s.upstream ? `<button class="small quiet icon" data-action="fetch" aria-label="Check origin" data-tip="Check ${esc(s.upstream)} for new commits">${icon('RefreshCw')}</button>` : `<button class="small quiet icon" data-action="refresh" aria-label="Refresh">${icon('RefreshCw')}</button>`}</div></div>
    <div class="fp-tabs">${tab('commits', 'Commits')}${tab('changes', `Changes${dirtyCount ? ` · ${dirtyCount}` : ''}`)}${tab('branches', 'Branches')}</div>
    ${v.note ? `<div class="fp-notice ${v.note.kind}">${icon(v.note.kind === 'error' ? 'CircleAlert' : 'Info')}<div>${esc(v.note.text)}</div></div>` : ''}
    ${body}`;
}

FilePilotAPI.registerPanel('history', {
  title: 'Git history',
  icon: 'History',
  render: renderHistory,
  onAction: async (action, values, ctx) => {
    if (!ctx || !ctx.folder) return true;
    const v = viewOf(ctx);
    v.note = null;
    const say = (/** @type {'info' | 'error'} */ kind, /** @type {string} */ text) => (v.note = { kind, text });
    const failed = (e) => {
      const m = e instanceof Error ? e.message : String(e);
      if (!/did not allow/.test(m)) say('error', m);
    };
    if (action.startsWith('tab:')) v.tab = action.slice(4);
    else if (action.startsWith('commit:')) v.commit = action.slice(7);
    else if (action === 'search') {
      v.query = String(values.query || '').trim();
      v.author = String(values.author || '').trim();
      v.limit = PAGE;
      v.commit = '';
    } else if (action === 'more') v.limit += PAGE;
    else if (action === 'scope:all') {
      v.file = '';
      v.path = '';
      v.commit = '';
    } else if (action === 'fetch') {
      const r = await ctx.git(['fetch', '--quiet', '--prune']);
      if (r.code !== 0) say('error', gitSaid(r, 3) || 'git fetch did not work');
    } else if (action === 'pull') {
      await pull(ctx)
        .then((r) => {
          say('info', r.count ? `Pulled ${r.count} commit${r.count === 1 ? '' : 's'}: now at ${r.after.slice(0, 7)}.` : 'Already up to date.');
          v.commit = '';
        })
        .catch(failed);
    } else if (action.startsWith('switch:')) {
      const name = action.slice(7);
      await run(ctx, ['switch', name])
        .then(() => {
          say('info', `Now on ${name}.`);
          v.commit = '';
        })
        .catch(failed);
    } else if (action.startsWith('diff:')) {
      const d = await commitDetail(ctx, v.commit);
      const f = d.files[Number(action.slice(5))];
      if (!f) return true;
      const parent = d.parents[0];
      const [before, after] = await Promise.all([parent && f.status !== 'A' ? textAt(ctx, parent, f.from) : Promise.resolve(''), f.status === 'D' ? Promise.resolve('') : textAt(ctx, d.hash, f.path)]);
      await ctx.showDiff({
        title: `${f.path} in ${d.hash.slice(0, 7)}`,
        fileName: f.path,
        left: { title: parent ? `Before (${parent.slice(0, 7)})${f.from !== f.path ? ` ${f.from}` : ''}` : 'Before (nothing)', text: before },
        right: { title: f.status === 'D' ? 'Deleted' : `After (${d.hash.slice(0, 7)})`, text: after },
      });
      return false;
    } else if (action.startsWith('wdiff:')) {
      const st = await ctx.git(['status', '-b', '--porcelain=v1', '-z', '--untracked-files=all']);
      const f = parseChanges(st.stdout)[Number(action.slice(6))];
      if (!f) return true;
      const [before, now] = await Promise.all([f.code === '?' || f.code === 'A' ? Promise.resolve('') : textAt(ctx, 'HEAD', f.from), ctx.readText(joinPath(ctx.folder.root, f.path))]);
      await ctx.showDiff({
        title: `${f.path}: last commit and now`,
        fileName: f.path,
        left: { title: f.code === '?' || f.code === 'A' ? 'Not in the last commit' : 'Last commit (HEAD)', text: before },
        right: { title: ctx.folder.server ? `Now, on ${ctx.folder.server}` : 'Now', text: now },
      });
      return false;
    }
    return true;
  },
});

// ── plugins/git/src/commands.js ───────────────────────────────────────────────

// Commands on files: their history, and comparing them with an earlier version.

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

// ── plugins/git/src/steps.js ──────────────────────────────────────────────────

// Workflow steps: pull, check, info, what changed, commit, switch, tag.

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

// ── plugins/git/src/main.js ───────────────────────────────────────────────────

// Git - FilePilot: the history of Git folders, on this computer and on SFTP
// servers. A bar above the file list (branch, ahead/behind, changes, last
// commit), a side panel of recent commits, a History tab (search, the files
// a commit changed, compare before and after), the history of a single file,
// and links to the commit on GitHub, GitLab, Bitbucket and others.

if (typeof module !== 'undefined') module.exports = { ago, hideCredentials, parseStatus, parseLog, parseFiles, parseChanges, parseBranches, webOf, relative };
