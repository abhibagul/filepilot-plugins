// A container's files, in FilePilot's file pane: the docker-container connection.

import { bytesB64, checkName, explain, fromB64, jsonValue, mountsOf, parseEntries, sh } from './parse.js';
import { docker, serverKey } from './docker.js';

/**
 * Open the files of a container ("name" or "name:/folder") in a file tab of FilePilot (0.9.1 and later):
 * a connection of this plugin's own, through the server, that lists and changes them with docker exec.
 * What it says when it can't, or null.
 */
export async function openFiles(ctx, arg) {
  const at = arg.indexOf(':');
  const name = checkName(at < 0 ? arg : arg.slice(0, at));
  const path = at < 0 ? '' : arg.slice(at + 1);
  if (typeof ctx.openConnection !== 'function') return { kind: 'warn', text: `Browsing ${name}'s files in the file pane needs FilePilot 0.9.1 or later. Meanwhile: Open a shell.` };
  try {
    await ctx.openConnection({ title: `${name} · container`, options: { container: name, server: serverKey(ctx), serverName: ctx.connection.name }, path: path && path.startsWith('/') ? path : undefined });
    return null;
  } catch (err) {
    return { kind: 'error', text: explain(err).text };
  }
}

const READ_CHUNK = 2 * 1024 * 1024;
const WRITE_CHUNK = 60 * 1024;
/** One shell script for listing a folder in any container with sh (busybox or not): one line a file. */
const LIST_SCRIPT =
  'cd -- "$1" 2>/dev/null || { echo __FP_NODIR__; exit 0; }; for f in .* *; do case "$f" in .|..) continue;; esac; [ -e "$f" ] || [ -L "$f" ] || continue; if [ -d "$f" ]; then t=d; elif [ -L "$f" ]; then t=l; else t=f; fi; printf "%s|" "$t"; stat -c "%s|%Y|%A|%U|%G|%n" -- "$f" 2>/dev/null || echo "0|0|?|?|?|$f"; done';
const STAT_SCRIPT =
  'f=$1; if [ -d "$f" ]; then t=d; elif [ -L "$f" ]; then t=l; elif [ -e "$f" ]; then t=f; else echo __FP_NONE__; exit 0; fi; printf "%s|" "$t"; stat -c "%s|%Y|%A|%U|%G|%n" -- "$f"';

/** What went wrong in a container, in words. */
function containerError(name, err) {
  const text = String((err && err.message) || err).replace(/^Command failed:\s*/, '');
  if (/is not running|is paused/i.test(text)) return new Error(`${name} is not running: start it to see its files.`);
  if (/No such container/i.test(text)) return new Error(`There is no container ${name} anymore.`);
  if (/executable file not found|no such file or directory: unknown|"sh"/i.test(text) && /exec/i.test(text)) return new Error(`${name} has no shell (sh) inside, so FilePilot can't reach its files. Its folders on the server can still be opened.`);
  return new Error(explain(text).text);
}

/** A path in the container, checked: absolute, no NUL. */
function cpath(p) {
  const s = String(p || '/');
  if (!s.startsWith('/') || s.includes('\0') || s.includes('\n')) throw new Error(`Not a path in the container: ${s}`);
  return s;
}

FilePilotAPI.registerProtocol('docker-container', {
  async open(config, conn) {
    const o = (config && config.options) || {};
    const name = checkName(o.container);
    const run = { ssh: (c) => conn.ssh(c), connection: { id: o.server || null, name: o.serverName || 'server', production: false } };
    // Docker in the container: as root, so every file can be read and changed (as on the server with sudo).
    const inC = (script, args) => (d) => `${d} exec -u 0 ${sh(name)} sh -c ${sh(script)} sh ${args.map(sh).join(' ')}`;
    const exec = async (script, args) => {
      try {
        return String(await docker(run, inC(script, args)));
      } catch (err) {
        throw containerError(name, err);
      }
    };
    // What survives the container being made again: its volumes and server folders.
    let kept = [];
    try {
      const i = (jsonValue(await docker(run, `inspect ${sh(name)}`)) || [])[0];
      if (!i) throw new Error(`There is no container ${name}`);
      if (!(i.State && i.State.Running)) throw new Error(`${name} is not running: start it to see its files.`);
      kept = mountsOf([i]).map((m) => (m.type === 'volume' ? `${m.destination} (the volume ${m.name})` : m.type === 'bind' ? `${m.destination} (${m.source} on the server)` : m.destination));
    } catch (err) {
      throw containerError(name, err);
    }
    const list = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
    return {
      capabilities: { can_resume: false, can_append: false, can_random_write: false, atomic_upload: true, can_presign: false, can_rename: true, can_chmod: false, can_symlink: false, can_set_modified: false, can_server_side_copy: false, max_parallel: 2 },
      banner: {
        text: `You are inside the running container ${name}. Changes apply at once. ${kept.length ? `Only ${list(kept)} ${kept.length === 1 ? 'is' : 'are'} kept when the container is made again;` : 'Nothing here is kept when the container is made again:'} other changes belong in its image or compose.yaml.`,
        tone: 'warn',
        actions: [{ id: 'restart', label: `Restart ${name}`, confirm: `Restart ${name}? It stops and starts again, e.g. to read a changed configuration.` }],
      },
      async listDir(path) {
        const dir = cpath(path);
        const out = await exec(LIST_SCRIPT, [dir]);
        if (out.includes('__FP_NODIR__')) throw new Error(`No folder ${dir} in ${name}`);
        return parseEntries(out, dir);
      },
      async stat(path) {
        const p = cpath(path);
        const out = await exec(STAT_SCRIPT, [p]);
        if (out.includes('__FP_NONE__')) throw new Error(`Not found: ${p}`);
        const f = (out.split(/\r?\n/).find((l) => /^[dlf]\|/.test(l)) || '').split('|');
        if (f.length < 7) throw new Error(`Could not read ${p}`);
        return { name: p === '/' ? '/' : p.split('/').filter(Boolean).pop(), path: p, entry_type: f[0] === 'd' ? 'directory' : f[0] === 'l' ? 'symlink' : 'file', size: f[0] === 'd' ? null : Number(f[1]), modified: Number(f[2]) ? new Date(Number(f[2]) * 1000).toISOString() : null, permissions: f[3].length === 10 ? f[3].slice(1) : f[3], owner: f[4], group: f[5] };
      },
      async readFile(path, offset, onChunk, onEnd, onError) {
        try {
          const p = cpath(path);
          let at = Number(offset) || 0;
          for (;;) {
            // Through a file on the server: a failure is the command's (not mixed into the data).
            const out = await docker(run, (d) => `f=$(mktemp) || exit 1; ${inC('[ -f "$1" ] || { echo "No file $1" >&2; exit 1; }; tail -c +"$2" -- "$1" | head -c "$3"', [p, String(at + 1), String(READ_CHUNK)])(d)} > "$f"; r=$?; [ $r -eq 0 ] && base64 < "$f" | tr -d '\\n'; rm -f "$f"; exit $r`).catch((err) => {
              throw containerError(name, err);
            });
            const bytes = fromB64(String(out).trim());
            if (bytes.length) await onChunk(bytes);
            at += bytes.length;
            if (bytes.length < READ_CHUNK) break;
          }
          onEnd();
        } catch (err) {
          onError(err);
        }
      },
      async writeFileStart(path, offset) {
        const p = cpath(path);
        if (Number(offset)) throw new Error('A container file is written whole');
        // Kept in a file of its own on the server until the end, then put in place (its owner and rights stay).
        const tmp = String(await conn.ssh('umask 077; mktemp')).trim();
        if (!/^\/[\w./-]+$/.test(tmp)) throw new Error('Could not make a temporary file on the server');
        return {
          async writeChunk(data) {
            const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
            for (let i = 0; i < bytes.length; i += WRITE_CHUNK) await conn.ssh(`printf %s ${sh(bytesB64(bytes.subarray(i, i + WRITE_CHUNK)))} | base64 -d >> ${sh(tmp)}`);
          },
          async writeEnd() {
            await docker(run, (d) => `${d} exec -i -u 0 ${sh(name)} sh -c 'cat > "$1"' sh ${sh(p)} < ${sh(tmp)}; r=$?; rm -f ${sh(tmp)}; exit $r`).catch((err) => {
              conn.ssh(`rm -f ${sh(tmp)}`).catch(() => {});
              throw containerError(name, err);
            });
          },
        };
      },
      async mkdir(path, recursive) {
        await exec(recursive ? 'mkdir -p -- "$1"' : 'mkdir -- "$1"', [cpath(path)]);
      },
      async rmdir(path, recursive) {
        const p = cpath(path);
        if (p.replace(/\/+$/, '') === '') throw new Error('The whole container is not removed');
        await exec(recursive ? 'rm -rf -- "$1"' : 'rmdir -- "$1"', [p]);
      },
      async deleteFile(path) {
        await exec('rm -f -- "$1"', [cpath(path)]);
      },
      async rename(from, to) {
        await exec('mv -- "$1" "$2"', [cpath(from), cpath(to)]);
      },
      async onAction(id) {
        if (id !== 'restart') return null;
        await docker(run, `restart ${sh(name)}`).catch((err) => {
          throw containerError(name, err);
        });
        return `${name} restarted.`;
      },
    };
  },
});
