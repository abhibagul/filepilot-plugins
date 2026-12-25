// Redis's protocol (RESP2): commands as arrays of bulk strings, replies read from a connection. Pure JavaScript on
// FilePilotAPI.net: this plugin needs nothing of FilePilot but a connection.

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

/** A command as bytes: *<n>\r\n then $<len>\r\n<arg>\r\n for each argument (text as UTF-8, binary safe). */
export function encode(args) {
  const parts = [enc.encode(`*${args.length}\r\n`)];
  for (const a of args) {
    const b = a instanceof Uint8Array ? a : enc.encode(String(a));
    parts.push(enc.encode(`$${b.length}\r\n`), b, enc.encode('\r\n'));
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A reply error (-ERR …), kept apart from a broken connection. */
export class RedisError extends Error {}

/** A status reply (+OK, +PONG, TYPE's answer): text, shown without quotes as redis-cli shows it. */
export class Status extends String {}

/**
 * One reply read from a connection (readLine, readExact): text, a number, null, an array, or a RedisError (thrown
 * by the caller when it is the whole reply). Bulk strings come as text when they are UTF-8, else as bytes.
 */
export async function readReply(sock, options) {
  const line = await sock.readLine(options);
  const kind = line[0];
  const rest = line.slice(1);
  switch (kind) {
    case '+':
      return new Status(rest);
    case '-':
      return new RedisError(rest);
    case ':':
      return Number(rest);
    case '$': {
      const n = Number(rest);
      if (n < 0) return null;
      const bytes = await sock.readExact(n + 2, options);
      return bulkText(bytes.subarray(0, n));
    }
    case '*': {
      const n = Number(rest);
      if (n < 0) return null;
      const out = [];
      for (let i = 0; i < n; i++) out.push(await readReply(sock, options));
      return out;
    }
    default:
      throw new Error(`Not a Redis reply: ${JSON.stringify(line.slice(0, 40))}`);
  }
}

/** Bytes as text when they are UTF-8 (most values), else kept as bytes. */
export function bulkText(bytes) {
  const text = dec.decode(bytes);
  return enc.encode(text).length === bytes.length && !text.includes('�') ? text : new Uint8Array(bytes);
}

const ESCAPES = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

/**
 * A command line as people type it: words, "quoted words" (with \n, \", \xHH), 'single quoted'. A word with \xHH is
 * bytes, as redis-cli sends it (\xff is the byte 255, not ÿ); the rest are text.
 */
export function parseLine(line) {
  const out = [];
  let i = 0;
  const s = String(line);
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    let word = '';
    let bytes = null;
    // Text so far into bytes, then a raw byte.
    const raw = (b) => {
      bytes = [...(bytes || []), ...enc.encode(word), b];
      word = '';
    };
    if (s[i] === '"' || s[i] === "'") {
      const q = s[i++];
      while (i < s.length && s[i] !== q) {
        if (s[i] === '\\' && q === '"') {
          const c = s[++i];
          if (c === 'x' && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
            raw(parseInt(s.slice(i + 1, i + 3), 16));
            i += 3;
            continue;
          }
          word += ESCAPES[c] ?? c;
          i++;
        } else word += s[i++];
      }
      if (s[i] !== q) throw new Error('A quoted word is not closed');
      i++;
    } else {
      while (i < s.length && !/\s/.test(s[i])) word += s[i++];
    }
    out.push(bytes ? new Uint8Array([...bytes, ...enc.encode(word)]) : word);
  }
  return out;
}

/** A reply as redis-cli shows it. */
export function showReply(r, indent = '') {
  if (r === null || r === undefined) return '(nil)';
  if (r instanceof RedisError || r instanceof Error) return `(error) ${r.message}`;
  if (r instanceof Status) return String(r);
  if (typeof r === 'number') return `(integer) ${r}`;
  if (r instanceof Uint8Array) return `"${Array.from(r, (b) => (b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : `\\x${b.toString(16).padStart(2, '0')}`)).join('')}"`;
  if (Array.isArray(r)) {
    if (!r.length) return '(empty array)';
    const w = String(r.length).length;
    return r.map((x, i) => `${i ? indent : ''}${String(i + 1).padStart(w)}) ${showReply(x, `${indent}${' '.repeat(w + 2)}`)}`).join('\n');
  }
  return JSON.stringify(String(r));
}

/** Commands that change data or the server: refused on a read-only connection. */
const WRITES = new Set(
  'set setnx setex psetex mset msetnx append incr incrby incrbyfloat decr decrby getset getdel getex del unlink expire expireat pexpire pexpireat persist rename renamenx move copy restore hset hsetnx hdel hincrby hincrbyfloat hmset lpush rpush lpushx rpushx linsert lset lrem ltrim lpop rpop rpoplpush lmove blpop brpop blmove sadd srem smove spop sinterstore sunionstore sdiffstore zadd zincrby zrem zremrangebyrank zremrangebyscore zremrangebylex zpopmin zpopmax zrangestore zunionstore zinterstore zdiffstore xadd xdel xtrim xgroup xack xclaim xautoclaim setrange setbit bitop bitfield pfadd pfmerge geoadd georadius flushdb flushall swapdb select eval evalsha fcall function script config shutdown debug save bgsave bgrewriteaof replicaof slaveof failover cluster acl module migrate'.split(' '),
);
export const isWrite = (args) => WRITES.has(String(args[0] || '').toLowerCase());
