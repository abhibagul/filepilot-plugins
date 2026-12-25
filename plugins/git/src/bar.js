// The bar above the files of a Git folder: branch, ahead and behind, changes, the last commit.

import { esc, icon } from '../../../shared/html.js';
import { ago, hideCredentials, parseLog, parseStatus, relative } from './parse.js';
import { LOG_FORMAT, historyTitle, pull, web } from './git.js';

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
