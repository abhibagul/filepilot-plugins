// Transactions of SQL tabs: kept open between runs, noticed when the connection drops.

import { first, q } from './open.js';
import { engineOf } from './describe.js';
import { nodeOf, workspaces } from './workspace.js';

export const LOST_TX = 'The connection to the database ended (a network break, a server timeout, Stop, or a result far too long), and the transaction with it: the server rolled it back, so nothing in it was kept.';

/**
 * A mark of the connection now, to tell later whether a transaction is still on the connection it began on.
 * One that ended is made again by FilePilot without a word, and the server rolled its transaction back.
 */
export async function connectionMark(e) {
  const engine = engineOf(e);
  try {
    if (engine === 'mysql') return String(first(await q(e, 'SELECT CONNECTION_ID()')));
    if (engine === 'postgres') return String(first(await q(e, 'SELECT pg_backend_pid()')));
    // SQLite: a number in the connection's own temporary database, set before the transaction (its rollback keeps it).
    const mark = String(1 + Math.floor(Math.random() * 2e9));
    await q(e, `PRAGMA temp.user_version = ${mark}`);
    return mark;
  } catch {
    // Cannot be told (a server that will not say): not checked, rather than said lost.
    return UNMARKED;
  }
}

const UNMARKED = 'unmarked';

/** Is the connection still the one marked? */
export async function stillMarked(e, mark) {
  if (mark === null || mark === undefined) return false;
  if (mark === UNMARKED) return true;
  const engine = engineOf(e);
  try {
    const now = first(await q(e, engine === 'mysql' ? 'SELECT CONNECTION_ID()' : engine === 'postgres' ? 'SELECT pg_backend_pid()' : 'PRAGMA temp.user_version'));
    return String(now) === String(mark);
  } catch (err) {
    // PostgreSQL refuses everything in a transaction that failed, until its end: it is still there.
    return /transaction is aborted/i.test(String((err && err.message) || err));
  }
}

/** The SQL tab, in any tab of Database explorer, with a transaction open on this saved database (one connection each). */
export function txTabOn(entryId) {
  for (const w of workspaces.values()) for (const t of w.tabs) if (t.kind === 'query' && t.txOpen && (nodeOf(w, t.node) || {}).entry && nodeOf(w, t.node).entry.id === entryId) return t;
  return null;
}

/** Refused while an SQL tab has a transaction open on this database: a change now would join it (or end it). */
export function noTransactionOn(e) {
  const t = txTabOn(e.id);
  if (t) throw new Error(`${t.label} in Database explorer has a transaction open on ${e.name}: Commit or Roll back there first`);
}

/** A table as a backup names it: PostgreSQL's outside public with its schema. */
export const tableKey = (e, t) => (engineOf(e) === 'postgres' && t.schema && t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name);
