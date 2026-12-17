// WordPress helper: WP-CLI over SSH. Right-click a site's wp-config.php on a
// server, or use the steps in workflows.

/** A path as one shell word: '…' with any ' inside escaped. */
function quote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/** WP-CLI in a folder; a clear message when wp isn't installed. */
function wp(folder, args) {
  if (!folder || !String(folder).trim()) throw new Error('Give the WordPress folder');
  return `cd ${quote(String(folder).trim())} && { command -v wp >/dev/null 2>&1 || { echo FILEPILOT_NO_WP; exit 0; }; } && wp ${args}`;
}

async function run(ctx, folder, args) {
  const out = String(await ctx.ssh(wp(folder, args)));
  if (out.includes('FILEPILOT_NO_WP')) throw new Error('WP-CLI (the wp command) is not installed on this server: see https://wp-cli.org');
  if (/^Error:/m.test(out)) throw new Error(out.match(/^Error:.*$/m)[0]);
  return out.trim();
}

/** The WordPress folder from what was right-clicked: a folder, or its wp-config.php. */
function folderOf(file) {
  return file.isDir ? file.path : file.path.replace(/[/\\][^/\\]*$/, '') || '/';
}

function oneSite(ctx) {
  if (!ctx.server) throw new Error('WordPress commands work on a server (SFTP), not on this computer');
  if (ctx.files.length !== 1) throw new Error('Choose one WordPress folder');
  return folderOf(ctx.files[0]);
}

const COMMANDS = {
  'clear-cache': 'cache flush && wp transient delete --all && wp rewrite flush',
  'maintenance-on': 'maintenance-mode activate',
  'maintenance-off': 'maintenance-mode deactivate',
};

FilePilotAPI.registerCommand('status', async (ctx) => {
  const folder = oneSite(ctx);
  const version = await run(ctx, folder, 'core version');
  const core = await run(ctx, folder, 'core check-update --format=count');
  const plugins = await run(ctx, folder, 'plugin list --update=available --format=count');
  const themes = await run(ctx, folder, 'theme list --update=available --format=count');
  const n = (s) => Number(String(s).trim().split(/\s+/).pop()) || 0;
  const updates = [n(core) && 'WordPress', n(plugins) && `${n(plugins)} plugin(s)`, n(themes) && `${n(themes)} theme(s)`].filter(Boolean);
  return `WordPress ${version}${updates.length ? `: updates for ${updates.join(', ')}` : ', everything up to date'}`;
});

for (const [id, args] of Object.entries(COMMANDS)) {
  FilePilotAPI.registerCommand(id, async (ctx) => {
    const out = await run(ctx, oneSite(ctx), args);
    return out.split('\n').filter(Boolean).pop() || 'Done';
  });
}

FilePilotAPI.registerStep('db-backup', async (params, ctx) => {
  const file = String(params.file || '').trim();
  if (!file.endsWith('.sql')) throw new Error('The backup file should end in .sql');
  await run(ctx, params.folder, `db export ${quote(file)} --quiet`);
  await ctx.log(`Database exported to ${file}`);
  return `Exported to ${file}`;
});

FilePilotAPI.registerStep('maintenance', async (params, ctx) => {
  const out = await run(ctx, params.folder, params.mode === 'off' ? COMMANDS['maintenance-off'] : COMMANDS['maintenance-on']);
  return out.split('\n').filter(Boolean).pop() || 'Done';
});

FilePilotAPI.registerStep('clear-cache', async (params, ctx) => {
  await run(ctx, params.folder, COMMANDS['clear-cache']);
  return 'Caches cleared';
});

if (typeof module !== 'undefined') module.exports = { quote, wp, folderOf };
