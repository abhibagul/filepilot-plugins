// PuTTY connector: built by scripts/bundle.mjs from plugins/putty/src/ and shared/.
// Change those modules, not this file, then run: node scripts/bundle.mjs
'use strict';

// ── plugins/putty/src/putty.js ────────────────────────────────────────────────

// Finding PuTTY (or KiTTY) and what to start it with.

const WINDOWS_PLACES = [
  '%ProgramFiles%\\PuTTY\\putty.exe',
  '%ProgramFiles(x86)%\\PuTTY\\putty.exe',
  '%LOCALAPPDATA%\\Programs\\PuTTY\\putty.exe',
  '%USERPROFILE%\\scoop\\apps\\putty\\current\\putty.exe',
  '%ProgramData%\\chocolatey\\bin\\putty.exe',
];

// ── Helpers (exported for tests) ──────────────────────────────────────────

/** `s` as one word for a POSIX shell: nothing in it is expanded. */
function shellWord(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/** The folder to open: a folder itself, else the one a file is in. */
function folderOf(file) {
  if (!file) return null;
  if (file.isDir) return file.path;
  const p = String(file.path).replace(/\/+$/, '');
  const i = p.lastIndexOf('/');
  return i > 0 ? p.slice(0, i) : '/';
}

/** The command PuTTY runs on the server: go to the folder, then an ordinary login shell. */
function startCommand(folder) {
  const shell = 'exec "${SHELL:-/bin/sh}" -l';
  return folder ? `cd ${shellWord(folder)} 2>/dev/null || cd; ${shell}\n` : `${shell}\n`;
}

/** KiTTY is PuTTY's fork: it has no -pwfile. */
const isKitty = (path) => /kitty[^\\/]*$/i.test(String(path || ''));

/**
 * PuTTY's command line for a connection (FilePilot fills in the files).
 * @param {{ host: string, port: number|null, user: string|null, auth: string, hasPassword: boolean, hostKey: {fingerprint: string}|null }} d
 * @param {{ folder?: string|null, session?: string, password?: boolean, hostKey?: boolean, kitty?: boolean }} o
 * @returns {any[]}
 */
function puttyArgs(d, o = {}) {
  /** @type {any[]} */
  const args = [];
  if (o.session) args.push('-load', o.session);
  args.push('-ssh', '-P', String(d.port || 22));
  if (d.user) args.push('-l', d.user);
  if (o.hostKey !== false && d.hostKey && d.hostKey.fingerprint) args.push('-hostkey', d.hostKey.fingerprint);
  if (d.auth === 'key') args.push('-i', { key: 'ppk' });
  else if (o.password !== false && d.hasPassword && !o.kitty) args.push('-pwfile', { password: true });
  args.push('-t', '-m', { file: startCommand(o.folder), name: 'start.sh' });
  args.push(d.host);
  return args;
}

const truthy = (v, fallback) => (v === null || v === undefined || v === '' ? fallback : v === true || v === 'true');

/** PuTTY on this computer: the one set, else the one installed (`find`: ctx.findProgram or FilePilotAPI.findProgram). */
async function findPutty(find, platform) {
  const set = (await FilePilotAPI.getSetting('program')) || '';
  if (set.trim()) {
    const found = await find([set.trim()]);
    if (!found) throw new Error(`The PuTTY program set in this plugin's settings is not there: ${set}`);
    return found;
  }
  const places = platform === 'windows' ? ['putty', ...WINDOWS_PLACES] : ['putty', '/usr/bin/putty', '/usr/local/bin/putty', '/opt/homebrew/bin/putty'];
  return find(places);
}

function details(ctx) {
  const d = ctx.connection && ctx.connection.details;
  if (!d) throw new Error('Open an SFTP connection first: PuTTY connects to the server you are on.');
  if (d.protocol !== 'sftp') throw new Error(`PuTTY needs an SSH (SFTP) connection; ${ctx.connection.name} is ${String(d.protocol || 'not SSH').toUpperCase()}.`);
  return d;
}

// ── plugins/putty/src/main.js ─────────────────────────────────────────────────

// PuTTY connector: open PuTTY (or KiTTY) on the server you are on, signed in
// and in the folder you chose. FilePilot starts PuTTY itself: the password
// goes in a file only you can read (-pwfile), the key as a .ppk file (a
// converted copy when the connection's key is an OpenSSH one), and the host
// key FilePilot already trusts is passed with -hostkey, so PuTTY does not ask.

FilePilotAPI.registerSetting('program', {
  label: 'PuTTY program',
  type: 'program',
  group: 'PuTTY',
  placeholder: 'Found by itself',
  help: 'Leave empty to use the PuTTY that is installed. KiTTY (kitty.exe) works too.',
});
FilePilotAPI.registerSetting('session', {
  label: 'Start from a saved PuTTY session',
  group: 'PuTTY',
  placeholder: 'e.g. Default Settings',
  help: 'Its colours, font and window size are used; the server, user and folder come from FilePilot.',
});
FilePilotAPI.registerSetting('password', {
  label: 'Hand over the password',
  type: 'boolean',
  default: true,
  group: 'Signing in',
  help: 'In a file only you can read, deleted after a minute (PuTTY 0.77 or newer). Off: PuTTY asks for it. Keys are always handed over.',
});
FilePilotAPI.registerSetting('hostKey', {
  label: 'Use the host key FilePilot trusts',
  type: 'boolean',
  default: true,
  group: 'Signing in',
  help: 'PuTTY then accepts only that key, without asking.',
});

// ── Commands ──────────────────────────────────────────────────────────────

/** @returns {Promise<Outcome>} */
async function open(ctx, file) {
  const d = details(ctx);
  if (d.jump) {
    return {
      status: 'error',
      title: 'This server is reached through a jump host',
      message: `PuTTY connector cannot set that up yet. Use FilePilot's Terminal tab (it goes through ${d.jump.host}), or a saved PuTTY session with an SSH proxy.`,
    };
  }
  const putty = await findPutty(ctx.findProgram, ctx.platform);
  if (!putty) {
    return {
      status: 'error',
      title: 'PuTTY is not installed',
      message: 'Install PuTTY, or set where it is in this plugin’s settings (Plugins → PuTTY connector → Settings).',
      link: { label: 'Download PuTTY', url: 'https://www.chiark.greenend.org.uk/~sgtatham/putty/latest.html' },
    };
  }
  const folder = folderOf(file);
  const kitty = isKitty(putty.path);
  const password = truthy(await FilePilotAPI.getSetting('password'), true);
  const args = puttyArgs(d, {
    folder,
    session: ((await FilePilotAPI.getSetting('session')) || '').trim(),
    password,
    hostKey: truthy(await FilePilotAPI.getSetting('hostKey'), true),
    kitty,
  });
  await ctx.launch(putty.path, args);
  const who = `${d.user ? `${d.user}@` : ''}${d.host}`;
  const asks = d.auth !== 'key' && (!d.hasPassword || kitty || !password);
  return `${kitty ? 'KiTTY' : 'PuTTY'} opened for ${who}${folder ? ` in ${folder}` : ''}${asks ? ' (type the password when it asks)' : ''}`;
}

FilePilotAPI.registerCommand('open', (ctx) => {
  if (ctx.files.length > 1) return { status: 'error', message: 'Choose one folder: PuTTY opens in it.' };
  return open(ctx, ctx.files[0]);
});

FilePilotAPI.registerCommand('open-home', (ctx) => open(ctx, null));

FilePilotAPI.registerCheck(async () => {
  const putty = await findPutty(FilePilotAPI.findProgram, FilePilotAPI.platform);
  if (!putty) return { ok: false, message: 'PuTTY is not installed where it usually is: install it, or choose putty.exe above.' };
  return `Found ${isKitty(putty.path) ? 'KiTTY' : 'PuTTY'}: ${putty.path}`;
});

if (typeof module !== 'undefined') module.exports = { shellWord, folderOf, startCommand, puttyArgs, isKitty };
