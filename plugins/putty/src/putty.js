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
export function shellWord(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/** The folder to open: a folder itself, else the one a file is in. */
export function folderOf(file) {
  if (!file) return null;
  if (file.isDir) return file.path;
  const p = String(file.path).replace(/\/+$/, '');
  const i = p.lastIndexOf('/');
  return i > 0 ? p.slice(0, i) : '/';
}

/** The command PuTTY runs on the server: go to the folder, then an ordinary login shell. */
export function startCommand(folder) {
  const shell = 'exec "${SHELL:-/bin/sh}" -l';
  return folder ? `cd ${shellWord(folder)} 2>/dev/null || cd; ${shell}\n` : `${shell}\n`;
}

/** KiTTY is PuTTY's fork: it has no -pwfile. */
export const isKitty = (path) => /kitty[^\\/]*$/i.test(String(path || ''));

/**
 * PuTTY's command line for a connection (FilePilot fills in the files).
 * @param {{ host: string, port: number|null, user: string|null, auth: string, hasPassword: boolean, hostKey: {fingerprint: string}|null }} d
 * @param {{ folder?: string|null, session?: string, password?: boolean, hostKey?: boolean, kitty?: boolean }} o
 * @returns {any[]}
 */
export function puttyArgs(d, o = {}) {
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

export const truthy = (v, fallback) => (v === null || v === undefined || v === '' ? fallback : v === true || v === 'true');

/** PuTTY on this computer: the one set, else the one installed (`find`: ctx.findProgram or FilePilotAPI.findProgram). */
export async function findPutty(find, platform) {
  const set = (await FilePilotAPI.getSetting('program')) || '';
  if (set.trim()) {
    const found = await find([set.trim()]);
    if (!found) throw new Error(`The PuTTY program set in this plugin's settings is not there: ${set}`);
    return found;
  }
  const places = platform === 'windows' ? ['putty', ...WINDOWS_PLACES] : ['putty', '/usr/bin/putty', '/usr/local/bin/putty', '/opt/homebrew/bin/putty'];
  return find(places);
}

export function details(ctx) {
  const d = ctx.connection && ctx.connection.details;
  if (!d) throw new Error('Open an SFTP connection first: PuTTY connects to the server you are on.');
  if (d.protocol !== 'sftp') throw new Error(`PuTTY needs an SSH (SFTP) connection; ${ctx.connection.name} is ${String(d.protocol || 'not SSH').toUpperCase()}.`);
  return d;
}
