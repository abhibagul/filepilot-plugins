// PuTTY connector: open PuTTY (or KiTTY) on the server you are on, signed in
// and in the folder you chose. FilePilot starts PuTTY itself: the password
// goes in a file only you can read (-pwfile), the key as a .ppk file (a
// converted copy when the connection's key is an OpenSSH one), and the host
// key FilePilot already trusts is passed with -hostkey, so PuTTY does not ask.

import { details, findPutty, folderOf, isKitty, puttyArgs, shellWord, startCommand, truthy } from './putty.js';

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
