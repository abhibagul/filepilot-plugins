// Reading what git prints: status, log, the files of a commit, branches; links to the web host.

export const SEP = '\x1f';
export const PAGE = 60;

/** An address's user and password (https://user:token@host/…) left out of what is shown: git's errors quote the remote. */
export const hideCredentials = (/** @type {string} */ text) => String(text || '').replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/@]+@/gi, '$1***@');

/** "3 hours ago" from a Unix time. */
export function ago(/** @type {number} */ seconds, now = Date.now()) {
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
export function parseStatus(/** @type {string} */ text) {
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
export function parseLog(/** @type {string} */ text) {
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
export function parseFiles(/** @type {string} */ nameStatus, /** @type {string} */ numstat) {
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
export function webOf(/** @type {string} */ origin) {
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
export function relative(/** @type {string} */ root, /** @type {string} */ path) {
  const n = (/** @type {string} */ p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const r = n(root);
  const p = n(path);
  if (p.toLowerCase() === r.toLowerCase()) return '';
  return p.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? p.slice(r.length + 1) : p;
}

export const STATUS_TEXT = { A: 'Added', M: 'Changed', D: 'Deleted', R: 'Renamed', C: 'Copied', T: 'Type changed' };
export const STATUS_KIND = { A: 'ok', M: 'info', D: 'error', R: 'warn', C: 'warn', T: 'info' };

/**
 * Uncommitted files from `git status --porcelain=v1` (after its "## branch" line). With -z (names as they are,
 * not quoted, so "café.txt" stays itself): entries end with NUL, and a rename's old name is the entry after it.
 */
export function parseChanges(/** @type {string} */ text) {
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
export function parseBranches(/** @type {string} */ text) {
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
export const FORMAT_BRANCH = ['%(refname)', '%(refname:short)', '%(objectname:short)', '%(committerdate:unix)', '%(contents:subject)', '%(HEAD)', '%(upstream:short)', '%(upstream:track)'].join('%1f');

export const CHANGE_TEXT = { M: 'Changed', A: 'Added', D: 'Deleted', R: 'Renamed', C: 'Copied', '?': 'New, not tracked', U: 'In conflict', T: 'Type changed' };
export const CHANGE_KIND = { M: 'info', A: 'ok', D: 'error', R: 'warn', C: 'warn', '?': '', U: 'error', T: 'info' };
