// Open in Terminal: the system's own terminal with OpenSSH (ssh), signed in
// to the server you are on and in the folder you chose. Windows Terminal or
// a console window on Windows, Terminal or iTerm on a Mac, the desktop's
// terminal on Linux. A key goes to ssh as a file (a converted copy when the
// connection's key is a PuTTY .ppk); ssh asks for a password itself.

FilePilotAPI.registerSetting('terminal', {
  label: 'Terminal',
  type: 'select',
  default: 'auto',
  options: [
    { value: 'auto', label: 'The usual one (Windows Terminal, Terminal, the desktop’s)' },
    { value: 'wt', label: 'Windows Terminal' },
    { value: 'console', label: 'A console window (Windows)' },
    { value: 'terminal', label: 'Terminal (Mac)' },
    { value: 'iterm', label: 'iTerm (Mac)' },
    { value: 'program', label: 'The program below' },
  ],
  help: 'On Windows 11, a console window opens in your default terminal app.',
});
FilePilotAPI.registerSetting('program', {
  label: 'Terminal program',
  type: 'program',
  placeholder: 'e.g. gnome-terminal, konsole, alacritty',
  help: 'For “The program below”, and on Linux. It is given -e (or --) and the ssh command.',
});
FilePilotAPI.registerSetting('ssh', {
  label: 'ssh program',
  type: 'program',
  placeholder: 'Found by itself',
  help: 'OpenSSH’s ssh. Windows 10 and 11 have it built in.',
});

// ── Helpers (exported for tests) ──────────────────────────────────────────

/** `s` as one word for a POSIX shell. */
function shellWord(s) {
  const t = String(s);
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(t) ? t : `'${t.replace(/'/g, `'\\''`)}'`;
}

function folderOf(file) {
  if (!file) return null;
  if (file.isDir) return file.path;
  const p = String(file.path).replace(/\/+$/, '');
  const i = p.lastIndexOf('/');
  return i > 0 ? p.slice(0, i) : '/';
}

/**
 * What the server runs: to the folder, then a login shell. No double quotes
 * and no semicolons, so it passes through Windows Terminal's command line.
 */
function remoteCommand(folder) {
  const shell = 'exec ${SHELL:-/bin/sh} -l';
  if (!folder) return shell;
  return `cd ${`'${String(folder).replace(/'/g, `'\\''`)}'`} 2>/dev/null || cd && ${shell}`;
}

/**
 * ssh's words for a connection (FilePilot fills in the key file).
 * @returns {any[]}
 */
function sshArgs(d, folder) {
  /** @type {any[]} */
  const args = ['-t'];
  if (d.port && d.port !== 22) args.push('-p', String(d.port));
  if (d.auth === 'key') args.push('-i', { key: 'openssh' }, '-o', 'IdentitiesOnly=yes');
  if (d.jump) args.push('-J', `${d.jump.user ? `${d.jump.user}@` : ''}${d.jump.host}${d.jump.port && d.jump.port !== 22 ? `:${d.jump.port}` : ''}`);
  args.push(`${d.user ? `${d.user}@` : ''}${d.host}`);
  args.push(remoteCommand(folder));
  return args;
}

/** Windows Terminal splits its command line at ";": a literal one is "\;". */
const wtWord = (w) => (typeof w === 'string' ? w.replace(/;/g, '\\;') : w);

/** How each Linux terminal is given a command to run. */
function linuxRun(terminalPath, command) {
  const name = String(terminalPath).replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (/^(gnome-terminal|ptyxis|kgx|tilix)$/.test(name)) return ['--', ...command];
  if (name === 'kitty' || name === 'wezterm') return name === 'wezterm' ? ['start', '--', ...command] : command;
  return ['-e', ...command];
}

const LINUX_TERMINALS = ['x-terminal-emulator', 'gnome-terminal', 'ptyxis', 'konsole', 'xfce4-terminal', 'mate-terminal', 'tilix', 'alacritty', 'kitty', 'wezterm', 'xterm'];
const WINDOWS_SSH = ['ssh', '%SystemRoot%\\System32\\OpenSSH\\ssh.exe', '%ProgramFiles%\\OpenSSH\\ssh.exe', '%ProgramFiles%\\Git\\usr\\bin\\ssh.exe'];

/** A .command file a Mac terminal runs: it starts ssh (and is deleted soon after). */
function macScript(sshPath, words) {
  return `#!/bin/sh\nclear\nexec ${[sshPath, ...words].map(shellWord).join(' ')}\n`;
}

// ── The command ───────────────────────────────────────────────────────────

function details(ctx) {
  const d = ctx.connection && ctx.connection.details;
  if (!d) throw new Error('Open an SFTP connection first: the terminal connects to the server you are on.');
  if (d.protocol !== 'sftp') throw new Error(`ssh needs an SSH (SFTP) connection; ${ctx.connection.name} is ${d.protocol.toUpperCase()}.`);
  return d;
}

async function findSsh(ctx) {
  const set = ((await FilePilotAPI.getSetting('ssh')) || '').trim();
  const found = await ctx.findProgram(set ? [set] : ctx.platform === 'windows' ? WINDOWS_SSH : ['ssh', '/usr/bin/ssh']);
  if (!found) throw new Error(set ? `The ssh program set in the settings is not there: ${set}` : 'OpenSSH (ssh) is not installed. On Windows: Settings → Apps → Optional features → OpenSSH Client.');
  return found;
}

/** @returns {Promise<Outcome>} */
async function open(ctx, file) {
  const d = details(ctx);
  const folder = folderOf(file);
  const choice = (await FilePilotAPI.getSetting('terminal')) || 'auto';
  const custom = ((await FilePilotAPI.getSetting('program')) || '').trim();
  const who = `${d.user ? `${d.user}@` : ''}${d.host}`;
  let used = '';

  if (ctx.platform === 'mac' && choice !== 'program') {
    // ssh in a .command file the terminal app opens (FilePilot deletes it after a minute);
    // the key file's path is written into it ({{keyFile}}).
    const ssh = await findSsh(ctx);
    const words = sshArgs(d, folder).map((w) => (typeof w === 'object' ? '{{keyFile}}' : w));
    const app = await ctx.findProgram(choice === 'iterm' ? ['/Applications/iTerm.app'] : ['/System/Applications/Utilities/Terminal.app', '/Applications/Utilities/Terminal.app']);
    if (!app) throw new Error(choice === 'iterm' ? 'iTerm is not installed' : 'Terminal was not found');
    await ctx.launch(app.path, [{ file: macScript(ssh.path, words), name: 'filepilot-ssh.command', executable: true, key: 'openssh' }]);
    used = app.name;
  } else if (ctx.platform === 'windows' && choice !== 'program') {
    const ssh = await findSsh(ctx);
    const words = sshArgs(d, folder);
    const wt = choice === 'console' ? null : await ctx.findProgram(['wt', '%LOCALAPPDATA%\\Microsoft\\WindowsApps\\wt.exe']);
    if (choice === 'wt' && !wt) throw new Error('Windows Terminal is not installed (choose “A console window” in the settings, or install it from the Microsoft Store)');
    if (wt) {
      await ctx.launch(wt.path, ['-w', '0', 'new-tab', '--title', ctx.connection.name, '--', ssh.path, ...words.map(wtWord)]);
      used = 'Windows Terminal';
    } else {
      // A console program started by FilePilot gets a window of its own.
      await ctx.launch(ssh.path, words);
      used = 'a console window';
    }
  } else {
    const ssh = await findSsh(ctx);
    const term = await ctx.findProgram(custom ? [custom] : LINUX_TERMINALS);
    if (!term) throw new Error(custom ? `The terminal program set in the settings is not there: ${custom}` : 'No terminal program was found: set one in this plugin’s settings.');
    await ctx.launch(term.path, linuxRun(term.path, [ssh.path, ...sshArgs(d, folder)]));
    used = term.name;
  }
  const asks = d.auth !== 'key' ? ' (ssh asks for the password)' : '';
  return `Opened ${used} for ${who}${folder ? ` in ${folder}` : ''}${asks}`;
}

FilePilotAPI.registerCommand('open', (ctx) => {
  if (ctx.files.length > 1) return { status: 'error', message: 'Choose one folder: the terminal opens in it.' };
  return open(ctx, ctx.files[0]);
});

FilePilotAPI.registerCheck(async () => {
  const p = FilePilotAPI.platform;
  const ssh = await FilePilotAPI.findProgram(p === 'windows' ? WINDOWS_SSH : ['ssh', '/usr/bin/ssh']);
  if (!ssh) return { ok: false, message: 'OpenSSH (ssh) was not found.', details: p === 'windows' ? ['Settings → Apps → Optional features → add “OpenSSH Client”.'] : [] };
  const lines = [`ssh: ${ssh.path}`];
  if (p === 'windows') {
    const wt = await FilePilotAPI.findProgram(['wt', '%LOCALAPPDATA%\\Microsoft\\WindowsApps\\wt.exe']);
    lines.push(wt ? `Windows Terminal: ${wt.path}` : 'Windows Terminal is not installed: a console window opens instead.');
  } else if (p === 'linux') {
    const term = await FilePilotAPI.findProgram(LINUX_TERMINALS);
    lines.push(term ? `Terminal: ${term.path}` : 'No terminal found: set one above.');
  }
  return { message: 'Ready to open terminals.', details: lines };
});

if (typeof module !== 'undefined') module.exports = { shellWord, folderOf, remoteCommand, sshArgs, wtWord, linuxRun, macScript };
