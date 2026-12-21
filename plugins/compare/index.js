// Compare files: two files (or two folders on this computer) side by side in
// your compare tool: WinMerge, Beyond Compare, Meld, KDiff3 or VS Code. A
// server's file is downloaded to a temporary copy first (opened read-only
// where the tool can), so comparing changes nothing.

const TOOLS = {
  winmerge: {
    label: 'WinMerge',
    folders: true,
    windows: ['%ProgramFiles%\\WinMerge\\WinMergeU.exe', '%LOCALAPPDATA%\\Programs\\WinMerge\\WinMergeU.exe', '%ProgramFiles(x86)%\\WinMerge\\WinMergeU.exe', 'winmergeu'],
    /** /e: Esc closes it; /u: not added to its recent list; /wl, /wr: that side read-only. */
    args: (l, r) => ['/e', '/u', ...(l.readOnly ? ['/wl'] : []), ...(r.readOnly ? ['/wr'] : []), '/dl', l.title, '/dr', r.title, l.path, r.path],
  },
  beyond: {
    label: 'Beyond Compare',
    folders: true,
    windows: ['%ProgramFiles%\\Beyond Compare 5\\BCompare.exe', '%ProgramFiles%\\Beyond Compare 4\\BCompare.exe', '%ProgramFiles(x86)%\\Beyond Compare 4\\BCompare.exe', 'bcompare'],
    mac: ['/Applications/Beyond Compare.app/Contents/MacOS/bcomp', '/usr/local/bin/bcomp', 'bcomp'],
    linux: ['bcompare', '/usr/bin/bcompare'],
    args: (l, r) => [l.path, r.path, `/lefttitle=${l.title}`, `/righttitle=${r.title}`, ...(l.readOnly ? ['/leftreadonly'] : []), ...(r.readOnly ? ['/rightreadonly'] : [])],
  },
  meld: {
    label: 'Meld',
    folders: true,
    windows: ['%ProgramFiles%\\Meld\\Meld.exe', '%LOCALAPPDATA%\\Programs\\Meld\\Meld.exe', '%ProgramFiles(x86)%\\Meld\\Meld.exe', 'meld'],
    mac: ['/Applications/Meld.app/Contents/MacOS/Meld', 'meld'],
    linux: ['meld', '/usr/bin/meld'],
    args: (l, r) => ['--label', l.title, '--label', r.title, l.path, r.path],
  },
  kdiff3: {
    label: 'KDiff3',
    folders: true,
    windows: ['%ProgramFiles%\\KDiff3\\bin\\kdiff3.exe', '%ProgramFiles%\\KDiff3\\kdiff3.exe', 'kdiff3'],
    mac: ['/Applications/kdiff3.app/Contents/MacOS/kdiff3', 'kdiff3'],
    linux: ['kdiff3', '/usr/bin/kdiff3'],
    args: (l, r) => [l.path, r.path, '--L1', l.title, '--L2', r.title],
  },
  vscode: {
    label: 'VS Code',
    folders: false,
    windows: ['%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\Code.exe', '%ProgramFiles%\\Microsoft VS Code\\Code.exe', 'code'],
    mac: ['/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code', '/usr/local/bin/code', 'code'],
    linux: ['code', '/usr/bin/code', '/snap/bin/code'],
    args: (l, r) => ['--new-window', '--diff', l.path, r.path],
  },
};
const AUTO_ORDER = ['winmerge', 'beyond', 'meld', 'kdiff3', 'vscode'];

FilePilotAPI.registerSetting('tool', {
  label: 'Compare tool',
  type: 'select',
  default: 'auto',
  options: [
    { value: 'auto', label: 'The one installed' },
    ...AUTO_ORDER.map((id) => ({ value: id, label: TOOLS[id].label })),
    { value: 'other', label: 'Another program (below)' },
  ],
});
FilePilotAPI.registerSetting('program', {
  label: 'Compare program',
  type: 'program',
  placeholder: 'Found by itself',
  help: 'For “Another program”, or when the tool is somewhere else.',
});
FilePilotAPI.registerSetting('args', {
  label: 'Its arguments (another program)',
  placeholder: '{left} {right}',
  default: '{left} {right}',
  help: '{left} and {right} are the files, {leftTitle} and {rightTitle} what they are.',
});

// ── Helpers (exported for tests) ──────────────────────────────────────────

const baseName = (p) => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(p);
const parentOf = (p) => {
  const s = String(p).replace(/[\\/]+$/, '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i > 0 ? s.slice(0, i) : s.startsWith('/') ? '/' : s;
};
const joinPath = (folder, name) => (/[\\/]$/.test(folder) ? folder + name : `${folder}${folder.includes('\\') && !folder.includes('/') ? '\\' : '/'}${name}`);

/** "{left} {right}" with the values; each word stays one argument. */
function customArgs(template, l, r) {
  const words = String(template || '{left} {right}').match(/"[^"]*"|\S+/g) || [];
  const values = { left: l.path, right: r.path, leftTitle: l.title, rightTitle: r.title };
  return words.map((w) => w.replace(/^"|"$/g, '').replace(/\{(left|right|leftTitle|rightTitle)\}/g, (_m, k) => values[k]));
}

/** How a side is named in the tool: "Shop: /var/www/index.php" or "This computer: C:\…". */
const titleOf = (server, path) => `${server || 'This computer'}: ${path}`;

// ── The commands ──────────────────────────────────────────────────────────

/** The tool to use: { path, name, label, args(l, r), folders }. */
async function findTool(find, platform) {
  const choice = (await FilePilotAPI.getSetting('tool')) || 'auto';
  const set = ((await FilePilotAPI.getSetting('program')) || '').trim();
  if (choice === 'other') {
    if (!set) throw new Error('Choose the compare program in this plugin’s settings.');
    const found = await find([set]);
    if (!found) throw new Error(`The compare program set in the settings is not there: ${set}`);
    const template = await FilePilotAPI.getSetting('args');
    return { ...found, label: found.name, folders: true, args: (l, r) => customArgs(template, l, r) };
  }
  for (const id of choice === 'auto' ? AUTO_ORDER : [choice]) {
    const t = TOOLS[id];
    if (!t) continue;
    const found = await find(set && choice !== 'auto' ? [set] : t[platform] || []);
    if (found) return { ...found, label: t.label, folders: t.folders, args: t.args };
  }
  return null;
}

/** @type {Outcome} */
const NO_TOOL = {
  status: 'error',
  title: 'No compare tool was found',
  message: 'Install WinMerge, Beyond Compare, Meld, KDiff3 or VS Code, or set your tool in this plugin’s settings.',
  link: { label: 'Get WinMerge (free)', url: 'https://winmerge.org/' },
};

/** A side as the tool gets it: a file on this computer (a server's is copied first). */
async function side(ctx, file, server, options) {
  if (file.isDir && server) throw new Error('Folders can be compared on this computer only (a server folder would have to be downloaded whole).');
  const path = await ctx.localCopy(file.path, options);
  return { path, title: titleOf(server, file.path), readOnly: !!server };
}

/** @returns {Promise<Outcome>} */
async function compare(ctx, a, b, aServer, bServer, bOptions) {
  const tool = await findTool(ctx.findProgram, ctx.platform);
  if (!tool) return NO_TOOL;
  if ((a.isDir || b.isDir) && !tool.folders) return { status: 'error', message: `${tool.label} compares files, not folders: choose another tool in the settings.` };
  if (a.isDir !== b.isDir) return { status: 'error', message: 'Compare a file with a file, or a folder with a folder.' };
  const l = await side(ctx, a, aServer);
  const r = await side(ctx, b, bServer, bOptions);
  await ctx.launch(tool.path, tool.args(l, r));
  return `Comparing ${baseName(a.path)} and ${baseName(b.path)} in ${tool.label}`;
}

FilePilotAPI.registerCommand('two', async (ctx) => {
  if (ctx.files.length !== 2) return { status: 'error', message: 'Select two files (or two folders on this computer) to compare.' };
  return compare(ctx, ctx.files[0], ctx.files[1], ctx.server, ctx.server);
});

FilePilotAPI.registerCommand('other-side', async (ctx) => {
  if (ctx.files.length !== 1 || ctx.files[0].isDir) return { status: 'error', message: 'Choose one file: it is compared with the file of the same name in the other pane.' };
  const other = ctx.otherPane;
  if (!other) return { status: 'error', message: 'Open a folder in the other pane first: the file of the same name there is compared.' };
  const file = ctx.files[0];
  const listing = (await ctx.list(other.path, { pane: 'other' })).filter((f) => !f.isDir);
  // The same name, else one that differs only in case (the same file on Windows and most Macs).
  const there = listing.find((f) => f.name === file.name) || listing.find((f) => f.name.toLowerCase() === file.name.toLowerCase());
  if (!there) return { status: 'error', message: `There is no ${file.name} in ${other.path} (the other pane).` };
  return compare(ctx, file, there, ctx.server, other.server, { pane: 'other' });
});

FilePilotAPI.registerCheck(async () => {
  const tool = await findTool(FilePilotAPI.findProgram, FilePilotAPI.platform);
  if (!tool) return { ok: false, message: 'No compare tool was found: install one (WinMerge is free), or choose its program above.' };
  return `Found ${tool.label}: ${tool.path}`;
});

if (typeof module !== 'undefined') module.exports = { TOOLS, customArgs, titleOf, baseName, parentOf, joinPath };
