// Editor over SSH: open the server folder you chose in VS Code (or Cursor,
// Windsurf, VSCodium) over its Remote - SSH extension, so the whole project
// is there: search, Git, the terminal. The editor signs in with ssh itself
// (your SSH config, ssh-agent and keys in ~/.ssh, or it asks for the password).

const EDITORS = {
  vscode: {
    label: 'VS Code',
    windows: ['%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\Code.exe', '%ProgramFiles%\\Microsoft VS Code\\Code.exe', 'code'],
    mac: ['/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code', '/usr/local/bin/code', '/opt/homebrew/bin/code', 'code'],
    linux: ['code', '/usr/bin/code', '/snap/bin/code', '/usr/share/code/bin/code'],
  },
  cursor: {
    label: 'Cursor',
    windows: ['%LOCALAPPDATA%\\Programs\\cursor\\Cursor.exe', 'cursor'],
    mac: ['/Applications/Cursor.app/Contents/Resources/app/bin/cursor', 'cursor'],
    linux: ['cursor', '/usr/bin/cursor'],
  },
  windsurf: {
    label: 'Windsurf',
    windows: ['%LOCALAPPDATA%\\Programs\\Windsurf\\Windsurf.exe', 'windsurf'],
    mac: ['/Applications/Windsurf.app/Contents/Resources/app/bin/windsurf', 'windsurf'],
    linux: ['windsurf', '/usr/bin/windsurf'],
  },
  vscodium: {
    label: 'VSCodium',
    windows: ['%LOCALAPPDATA%\\Programs\\VSCodium\\VSCodium.exe', '%ProgramFiles%\\VSCodium\\VSCodium.exe', 'codium'],
    mac: ['/Applications/VSCodium.app/Contents/Resources/app/bin/codium', 'codium'],
    linux: ['codium', '/usr/bin/codium', '/snap/bin/codium'],
  },
  insiders: {
    label: 'VS Code Insiders',
    windows: ['%LOCALAPPDATA%\\Programs\\Microsoft VS Code Insiders\\Code - Insiders.exe', 'code-insiders'],
    mac: ['/Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code', 'code-insiders'],
    linux: ['code-insiders', '/usr/bin/code-insiders'],
  },
};
const AUTO_ORDER = ['vscode', 'cursor', 'windsurf', 'vscodium', 'insiders'];

FilePilotAPI.registerSetting('editor', {
  label: 'Editor',
  type: 'select',
  default: 'auto',
  options: [{ value: 'auto', label: 'The one installed' }, ...AUTO_ORDER.map((id) => ({ value: id, label: EDITORS[id].label }))],
  help: 'It needs its Remote - SSH extension (FilePilot’s message says when it is missing).',
});
FilePilotAPI.registerSetting('program', {
  label: 'Editor program',
  type: 'program',
  placeholder: 'Found by itself',
  help: 'Only if the editor is somewhere else.',
});

// ── Helpers (exported for tests) ──────────────────────────────────────────

function hex(text) {
  return Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The Remote - SSH address of a server: user@host when that is enough, else
 * the extension's hex-encoded JSON form (a port, or an unusual name).
 */
function remoteAuthority(d) {
  const port = d.port || 22;
  const plain = /^[A-Za-z0-9._-]+$/;
  if (port === 22 && plain.test(d.host) && (!d.user || plain.test(d.user))) return `${d.user ? `${d.user}@` : ''}${d.host}`;
  /** @type {Record<string, unknown>} */
  const spec = { hostName: d.host };
  if (d.user) spec.user = d.user;
  if (port !== 22) spec.port = port;
  return hex(JSON.stringify(spec));
}

function folderOf(file, d) {
  if (!file) return d.folder || null;
  if (file.isDir) return file.path;
  const p = String(file.path).replace(/\/+$/, '');
  const i = p.lastIndexOf('/');
  return i > 0 ? p.slice(0, i) : '/';
}

/** vscode-remote://ssh-remote+<authority><folder>, each part of the folder escaped. */
function folderUri(d, folder) {
  const path = String(folder || '/')
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `vscode-remote://ssh-remote+${remoteAuthority(d)}${path.startsWith('/') ? path : `/${path}`}`;
}

// ── The command ───────────────────────────────────────────────────────────

function details(ctx) {
  const d = ctx.connection && ctx.connection.details;
  if (!d) throw new Error('Open an SFTP connection first: the editor connects to the server you are on.');
  if (d.protocol !== 'sftp') throw new Error(`Remote - SSH needs an SSH (SFTP) connection; ${ctx.connection.name} is ${d.protocol.toUpperCase()}.`);
  return d;
}

/** The editor to open: { path, name, label }. */
async function findEditor(find, platform) {
  const set = ((await FilePilotAPI.getSetting('program')) || '').trim();
  const choice = (await FilePilotAPI.getSetting('editor')) || 'auto';
  if (set) {
    const found = await find([set]);
    if (!found) throw new Error(`The editor program set in the settings is not there: ${set}`);
    return { ...found, label: EDITORS[choice] ? EDITORS[choice].label : found.name };
  }
  for (const id of choice === 'auto' ? AUTO_ORDER : [choice]) {
    const e = EDITORS[id];
    if (!e) continue;
    const found = await find(e[platform] || e.linux);
    if (found) return { ...found, label: e.label };
  }
  return null;
}

FilePilotAPI.registerCommand('open', async (ctx) => {
  if (ctx.files.length > 1) return { status: 'error', message: 'Choose one folder to open.' };
  const d = details(ctx);
  if (d.jump) {
    return {
      status: 'error',
      title: 'This server is reached through a jump host',
      message: `Add it to your SSH config (~/.ssh/config) with ProxyJump ${d.jump.host}, then open it from the editor's Remote Explorer.`,
    };
  }
  const editor = await findEditor(ctx.findProgram, ctx.platform);
  if (!editor) {
    return {
      status: 'error',
      title: 'No editor was found',
      message: 'Install VS Code (or Cursor, Windsurf, VSCodium) with its Remote - SSH extension, or set where it is in this plugin’s settings.',
      link: { label: 'Get VS Code', url: 'https://code.visualstudio.com/' },
    };
  }
  const folder = folderOf(ctx.files[0], d);
  await ctx.launch(editor.path, ['--folder-uri', folderUri(d, folder)]);
  const notes = [];
  if (d.auth === 'key') notes.push(`${editor.label} signs in with your SSH keys and config, not FilePilot's: if it asks for a password, add the key to ssh-agent or to ~/.ssh/config.`);
  else notes.push(`${editor.label} asks for the password.`);
  return {
    title: `Opening ${folder || 'the server'} in ${editor.label}`,
    message: `On ${ctx.connection.name}, over Remote - SSH.`,
    details: [...notes, 'The first time, the editor sets up its server part on the server (a minute).'],
  };
});

FilePilotAPI.registerCheck(async () => {
  const editor = await findEditor(FilePilotAPI.findProgram, FilePilotAPI.platform);
  if (!editor) return { ok: false, message: 'No editor was found: install VS Code (or Cursor, Windsurf, VSCodium), or choose its program above.' };
  return `Found ${editor.label}: ${editor.path}`;
});

if (typeof module !== 'undefined') module.exports = { hex, remoteAuthority, folderOf, folderUri, EDITORS };
