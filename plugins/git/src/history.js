// The History tab: commits, uncommitted changes, branches.

import { esc, icon } from '../../../shared/html.js';
import { CHANGE_KIND, CHANGE_TEXT, FORMAT_BRANCH, PAGE, STATUS_KIND, STATUS_TEXT, ago, parseBranches, parseChanges, parseStatus } from './parse.js';
import { commitDetail, commits, gitSaid, joinPath, nameOf, pull, run, textAt, web } from './git.js';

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
