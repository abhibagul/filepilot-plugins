// Git - FilePilot: the history of Git folders, on this computer and on SFTP
// servers. A bar above the file list (branch, ahead/behind, changes, last
// commit), a side panel of recent commits, a History tab (search, the files
// a commit changed, compare before and after), the history of a single file,
// and links to the commit on GitHub, GitLab, Bitbucket and others.

const SEP = '\x1f';
const PAGE = 60;

// ── Helpers (exported for tests) ──────────────────────────────────────────

const esc = (/** @type {unknown} */ s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
const icon = (/** @type {string} */ name) => `<i data-icon="${name}"></i>`;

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
  const m = /^(?:No commits yet on )?([^.\s]+)(?:\.\.\.(\S+))?(?: \[([^\]]*)\])?/.exec(head);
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

// ── Git calls ────────────────────────────────────────────────────────────

/** git, failing with git's own words. */
async function run(ctx, /** @type {string[]} */ args, options) {
  const r = await ctx.git(args, options);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `git ${args[0]} failed`).trim().split('\n').slice(-2).join(' '));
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
    throw new Error(r.stderr.trim() || 'git log failed');
  }
  return parseLog(r.stdout);
}

async function commitDetail(ctx, /** @type {string} */ hash) {
  const head = await run(ctx, ['show', '--no-patch', `--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%B`, hash]);
  const [full, parents, author, email, at, refs, ...body] = head.split(SEP);
  const [nameStatus, numstat] = await Promise.all([
    run(ctx, ['show', '--format=', '--name-status', '-M', hash]),
    run(ctx, ['show', '--format=', '--numstat', '-M', hash]),
  ]);
  return {
    hash: full.trim(),
    parents: parents.trim() ? parents.trim().split(' ') : [],
    author,
    email,
    at: Number(at) || 0,
    refs: refs ? refs.split(', ').map((r) => r.replace(/^HEAD -> /, '').replace(/^tag: /, '')).filter((r) => r && r !== 'HEAD') : [],
    message: body.join(SEP).trim(),
    files: parseFiles(nameStatus, numstat),
  };
}

/** A file's text at a commit ("" when it did not exist then). */
async function textAt(ctx, /** @type {string} */ hash, /** @type {string} */ path) {
  const r = await ctx.git(['show', `${hash}:${path}`]);
  return r.code === 0 ? r.stdout : '';
}

// ── The bar ──────────────────────────────────────────────────────────────

FilePilotAPI.registerFolderView('bar', {
  render: async (ctx) => {
    const [st, lastR, w] = await Promise.all([
      ctx.git(['status', '-b', '--porcelain=v1', '--untracked-files=normal']),
      ctx.git(['log', '-1', `--format=${LOG_FORMAT}`]),
      web(ctx),
    ]);
    if (st.code !== 0) {
      const missing = /not found|is not installed/i.test(st.stderr);
      return `<div class="fp-row fp-small">${icon('GitBranch')}<span class="fp-muted">${missing ? 'Git is not installed here, so its history cannot be shown.' : esc(st.stderr.trim().split('\n')[0] || 'Git could not read this folder')}</span></div>`;
    }
    const s = parseStatus(st.stdout);
    const last = parseLog(lastR.stdout)[0];
    const sync = s.upstream
      ? s.gone
        ? `<span class="fp-badge warn" data-tip="Its branch on the remote was deleted">remote gone</span>`
        : `${s.ahead ? `<span class="fp-badge info" data-tip="Commits here not on ${esc(s.upstream)} yet">↑${s.ahead}</span>` : ''}${s.behind ? `<span class="fp-badge warn" data-tip="Commits on ${esc(s.upstream)} not here yet">↓${s.behind}</span>` : ''}${!s.ahead && !s.behind ? `<span class="fp-badge ok" data-tip="Same as ${esc(s.upstream)} (as of the last fetch)">up to date</span>` : ''}`
      : '';
    const dirty =
      s.changed || s.untracked
        ? `<span class="fp-badge ${s.conflicts ? 'error' : 'warn'}" data-tip="${s.changed} changed, ${s.untracked} new, not committed${s.conflicts ? `; ${s.conflicts} in conflict` : ''}">${s.changed + s.untracked} uncommitted</span>`
        : '';
    const lastText = last ? `<span class="fp-truncate fp-muted" style="min-width:0;flex:1" data-tip="${esc(`${last.subject} · ${last.author} · ${last.short}`)}">${esc(last.subject)} · ${esc(last.author)}, ${esc(ago(last.at))}</span>` : '<span class="fp-muted" style="flex:1">No commits yet</span>';
    return `<div class="fp-row fp-small" style="flex-wrap:nowrap;min-width:0">
      ${icon('GitBranch')}<strong style="white-space:nowrap">${esc(s.branch || 'detached')}</strong>${sync}${dirty}
      ${lastText}
      <button class="small" data-action="history">${icon('History')} History</button>
      ${w ? `<a class="fp-btn small" href="${esc(w.base)}" data-tip="Open the repository on ${esc(w.host)}">${icon('ExternalLink')} ${esc(w.host)}</a>` : ''}
      <button class="small quiet icon" data-action="refresh" aria-label="Refresh">${icon('RefreshCw')}</button>
    </div>`;
  },
  onAction: async (action, values, ctx) => {
    if (action === 'history') {
      const here = relative(ctx.folder.root, ctx.folder.path);
      await ctx.openTab('history', { title: `History · ${ctx.folder.root.split(/[\\/]/).filter(Boolean).pop() || ctx.folder.root}`, state: { path: here } });
      return false;
    }
    return true;
  },
});

// ── The side panel: recent commits of the repository you are in ─────────

FilePilotAPI.registerPanel('commits', {
  title: 'Git',
  icon: 'GitBranch',
  render: async (ctx) => {
    if (!ctx || !ctx.folder) {
      return `<div class="fp-empty">${icon('GitBranch')}<h2>No Git folder open</h2><p>Open a folder that is a Git repository (on this computer or an SFTP server): its commits show here.</p></div>`;
    }
    const list = await commits(ctx, { limit: 30 });
    const name = ctx.folder.root.split(/[\\/]/).filter(Boolean).pop() || ctx.folder.root;
    const rows = list
      .map(
        (c) => `<li><button class="fp-item" data-action="commit:${esc(c.hash)}">
          <span class="fp-item-main"><span class="fp-item-title fp-truncate">${esc(c.subject)}</span>
          <span class="fp-item-sub fp-truncate">${esc(c.author)} · ${esc(ago(c.at))} · <span class="fp-mono">${esc(c.short)}</span></span></span></button></li>`,
      )
      .join('');
    return `<div class="fp-between"><h2 style="margin:0" class="fp-truncate">${esc(name)}</h2><button class="small" data-action="all">${icon('History')} Full history</button></div>
      <div class="fp-hint">${esc(ctx.folder.server ? `On ${ctx.folder.server}` : 'On this computer')}</div>
      ${list.length ? `<ul class="fp-list">${rows}</ul>` : '<div class="fp-hint">No commits yet.</div>'}`;
  },
  onAction: async (action, values, ctx) => {
    if (!ctx || !ctx.folder) return true;
    const title = `History · ${ctx.folder.root.split(/[\\/]/).filter(Boolean).pop() || ctx.folder.root}`;
    if (action === 'all') await ctx.openTab('history', { title, state: { path: '' } });
    if (action.startsWith('commit:')) await ctx.openTab('history', { title, state: { path: '', commit: action.slice(7) } });
    return false;
  },
});

// ── The History tab ──────────────────────────────────────────────────────

/** What each History tab shows now (by repository and its tab's state). */
const views = new Map();
function viewOf(ctx) {
  const key = `${ctx.folder.server || ''}|${ctx.folder.root}|${JSON.stringify(ctx.state || {})}`;
  if (!views.has(key)) {
    const st = ctx.state || {};
    views.set(key, { path: st.path || '', file: st.file || '', commit: st.commit || '', query: '', author: '', limit: PAGE });
  }
  return views.get(key);
}

const HISTORY_STYLE = `<style>
  .git-cols { display: grid; grid-template-columns: minmax(260px, 2fr) 3fr; gap: 12px; align-items: start; }
  @container fp (max-width: 720px) { .git-cols { grid-template-columns: 1fr; } }
  .git-list { max-height: calc(100vh - 210px); overflow: auto; }
  .git-list li.on { background: var(--fp-hover); box-shadow: inset 3px 0 0 var(--fp-brand); }
  .git-msg { white-space: pre-wrap; margin: 0; font-size: 12px; line-height: 1.5; }
  .git-num { font-variant-numeric: tabular-nums; font-size: 11px; white-space: nowrap; }
  .git-add { color: var(--fp-ok); } .git-del { color: var(--fp-error); }
  .git-ref { font-size: 10px; }
</style>`;

async function renderHistory(ctx) {
  if (!ctx || !ctx.folder) return `<div class="fp-empty">${icon('GitBranch')}<h2>No repository</h2><p>Open this from the Git bar of a folder.</p></div>`;
  const v = viewOf(ctx);
  const scope = v.file || v.path;
  const [list, w] = await Promise.all([commits(ctx, { limit: v.limit, path: scope, query: v.query, author: v.author, follow: !!v.file }), web(ctx)]);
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
  const scopeText = v.file ? `History of <span class="fp-mono">${esc(v.file)}</span>` : v.path ? `Commits that touch <span class="fp-mono">${esc(v.path)}/</span>` : 'All commits';
  return `${HISTORY_STYLE}
    <div class="fp-between"><div><h2 style="margin:0">${scopeText}</h2><div class="fp-hint">${esc(ctx.folder.root)}${ctx.folder.server ? ` on ${esc(ctx.folder.server)}` : ''}</div></div>
      <div class="fp-row">${v.file || v.path ? `<button class="small" data-action="scope:all">${icon('History')} All commits</button>` : ''}<button class="small quiet icon" data-action="refresh" aria-label="Refresh">${icon('RefreshCw')}</button></div></div>
    <div class="git-cols">
      <div class="fp-stack">
        <div class="fp-row"><input name="query" placeholder="Search messages" value="${esc(v.query)}" style="flex:1;min-width:0"><input name="author" placeholder="Author" value="${esc(v.author)}" style="width:110px"><button class="small" data-action="search">${icon('Search')}</button></div>
        ${list.length ? `<ul class="fp-list git-list">${rows}</ul>` : '<div class="fp-hint">No commits match.</div>'}
        ${list.length >= v.limit ? `<button class="small" data-action="more">Show ${PAGE} more</button>` : ''}
      </div>
      <div class="fp-stack">${detail}</div>
    </div>`;
}

FilePilotAPI.registerPanel('history', {
  title: 'Git history',
  icon: 'History',
  render: renderHistory,
  onAction: async (action, values, ctx) => {
    if (!ctx || !ctx.folder) return true;
    const v = viewOf(ctx);
    if (action.startsWith('commit:')) v.commit = action.slice(7);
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
    }
    return true;
  },
});

// ── Commands on files ────────────────────────────────────────────────────

/** The repository a chosen file or folder is in: { root, rel }. */
async function repoOf(ctx) {
  const f = ctx.files[0];
  const dir = f.isDir ? f.path : f.path.replace(/[\\/][^\\/]*$/, '') || '/';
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

if (typeof module !== 'undefined') module.exports = { ago, parseStatus, parseLog, parseFiles, webOf, relative };
