// The side panel: recent commits of the repository you are in.

import { esc, icon } from '../../../shared/html.js';
import { ago, parseStatus } from './parse.js';
import { commits, historyTitle, nameOf } from './git.js';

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
