// What the WordPress tab's buttons do.

import { plural } from '../../../shared/format.js';
import { serialize, unserialize } from './values.js';
import { tableRef } from './sql.js';
import { first, q, rowsOf } from './open.js';
import { toolTab } from './workspace.js';
import { runTogether } from './rows.js';
import { backupFirst } from './backups.js';
import { WP_ADMIN_CAPS, wpCleanups } from './wordpress.js';
import { readAutoload, wpOf, writable } from './tool-tabs.js';

export async function wpAction(ws, tab, arg, values, say) {
  if (!tab || tab.kind !== 'wp') return;
  const { n, e, engine, p, list, ref } = await wpOf(ws, tab);
  const sub = arg.split(':')[0];
  const rest = arg.slice(sub.length + 1);
  const options = ref(`${p}options`);
  const opt = async (name) => first(await q(e, `SELECT option_value FROM ${options} WHERE option_name = ?`, [name]));
  if (!['count', 'autoload', 'moved'].includes(sub)) {
    writable(n);
    if (engine !== 'mysql') throw new Error('WordPress tools change MySQL and MariaDB databases');
  }
  switch (sub) {
    case 'address': {
      const site = String(values.siteurl || '').trim().replace(/\/+$/, '');
      const home = String(values.home || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\/\S+$/i.test(site) || !/^https?:\/\/\S+$/i.test(home)) throw new Error('Both addresses start with http:// or https://');
      await backupFirst(ws, n.key, 'before changing the site address', [`${p}options`]);
      await runTogether(e, [
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'siteurl'`, params: [site] },
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'home'`, params: [home] },
      ]);
      say('ok', 'Saved the two addresses. Links inside posts still have the old one: “The site moved” changes those too.');
      return;
    }
    case 'moved': {
      const old = String((await opt('home')) || '');
      const now = String(values.home || '').trim().replace(/\/+$/, '');
      toolTab(ws, 'replace', n.key, `Find and replace · ${n.label}`);
      const rt = ws.tabs.find((t) => t.id === `replace:${n.key}`);
      Object.assign(rt, { find: old, repl: now && now !== old ? now : '', onlyPrefix: true, report: null });
      say('info', now && now !== old ? 'Check the old and new address, press Count first, then Replace.' : 'Write the new address under “Replace with”, press Count first, then Replace.');
      return;
    }
    case 'password': {
      const pw = String(values[`pw:${rest}`] || '');
      if (pw.length < 8) throw new Error('Give a password of 8 characters or more');
      await backupFirst(ws, n.key, 'before setting a password', [`${p}users`]);
      // WordPress takes an MD5 hash and stores a stronger one at the next sign-in.
      const r = await q(e, `UPDATE ${ref(`${p}users`)} SET user_pass = MD5(?), user_activation_key = '' WHERE ID = ?`, [pw, Number(rest)]);
      say(r[0] && r[0].rowsAffected ? 'ok' : 'warn', r[0] && r[0].rowsAffected ? `Set the password of user ${rest}.` : 'That user is not there anymore.');
      return;
    }
    case 'admin': {
      const login = String(values.newlogin || '').trim();
      const email = String(values.newemail || '').trim();
      const pw = String(values.newpw || '');
      if (!/^[A-Za-z0-9_.@-]{3,60}$/.test(login)) throw new Error('A login of 3 to 60 letters, digits and _ . @ -');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Give an email address');
      if (pw.length < 8) throw new Error('Give a password of 8 characters or more');
      if (Number(first(await q(e, `SELECT COUNT(*) FROM ${ref(`${p}users`)} WHERE user_login = ? OR user_email = ?`, [login, email])))) throw new Error('A user with that login or email is there already: set its password above');
      await backupFirst(ws, n.key, 'before adding an administrator', [`${p}users`, `${p}usermeta`]);
      const nice = login.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      try {
        await q(
          e,
          `START TRANSACTION;
INSERT INTO ${ref(`${p}users`)} (user_login, user_pass, user_nicename, user_email, user_url, user_registered, user_activation_key, user_status, display_name) VALUES (?, MD5(?), ?, ?, '', UTC_TIMESTAMP(), '', 0, ?);
SET @fp_user = LAST_INSERT_ID();
INSERT INTO ${ref(`${p}usermeta`)} (user_id, meta_key, meta_value) VALUES (@fp_user, ?, ?);
INSERT INTO ${ref(`${p}usermeta`)} (user_id, meta_key, meta_value) VALUES (@fp_user, ?, '10');
COMMIT;`,
          [login, pw, nice, email, login, `${p}capabilities`, WP_ADMIN_CAPS, `${p}user_level`],
        );
      } catch (err) {
        await q(e, 'ROLLBACK').catch(() => {});
        throw err;
      }
      say('ok', `Added the administrator ${login}: sign in at ${String((await opt('siteurl')) || '').replace(/\/+$/, '')}/wp-login.php.`);
      return;
    }
    case 'plugins-off': {
      const cur = String((await opt('active_plugins')) || '');
      if (!cur || cur === 'a:0:{}') throw new Error('No plugin is on');
      await backupFirst(ws, n.key, 'before turning plugins off', [`${p}options`]);
      await runTogether(e, [
        { sql: `DELETE FROM ${options} WHERE option_name = '_filepilot_active_plugins'`, params: [] },
        { sql: `INSERT INTO ${options} (option_name, option_value, autoload) VALUES ('_filepilot_active_plugins', ?, 'no')`, params: [cur] },
        { sql: `UPDATE ${options} SET option_value = 'a:0:{}' WHERE option_name = 'active_plugins'`, params: [] },
      ]);
      say('ok', 'Turned every plugin off. Turn them back on here once the site works.');
      return;
    }
    case 'plugins-on': {
      let kept = await opt('_filepilot_active_plugins');
      if (!kept) throw new Error('FilePilot has no list of plugins to turn back on');
      // Plugins turned on since (in WordPress) stay on as well.
      const a = unserialize(String(kept));
      const b = unserialize(String((await opt('active_plugins')) || 'a:0:{}'));
      if (a && b && a.t === 'a' && b.t === 'a' && [...a.items, ...b.items].every(([, v]) => v.t === 's')) {
        const names = [...new Set([...a.items, ...b.items].map(([, v]) => v.v))];
        kept = serialize({ t: 'a', items: names.map((v, i) => [{ t: 'i', v: String(i) }, { t: 's', v }]) });
      }
      await runTogether(e, [
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'active_plugins'`, params: [String(kept)] },
        { sql: `DELETE FROM ${options} WHERE option_name = '_filepilot_active_plugins'`, params: [] },
      ]);
      say('ok', 'Turned the plugins back on.');
      return;
    }
    case 'theme': {
      const theme = String(values.theme || '');
      if (!/^[A-Za-z0-9_.-]+$/.test(theme)) throw new Error('Choose a theme');
      await backupFirst(ws, n.key, 'before switching the theme', [`${p}options`]);
      await runTogether(e, [
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'template'`, params: [theme] },
        { sql: `UPDATE ${options} SET option_value = ? WHERE option_name = 'stylesheet'`, params: [theme] },
      ]);
      say('ok', `Switched the theme to ${theme}.`);
      return;
    }
    case 'count':
    case 'clean': {
      const cleanups = wpCleanups(engine, p, ref).filter((c) => !c.needs || list.some((t) => t.name === p + c.needs));
      tab.counts = tab.counts || {};
      if (sub === 'clean') {
        const c = cleanups.find((x) => x.id === rest);
        if (!c) return;
        await backupFirst(ws, n.key, `before removing ${c.title.toLowerCase()}`);
        const res = await runTogether(e, c.run.map((sql) => ({ sql, params: [] })));
        tab.counts[c.id] = 0;
        say('ok', `${c.title}: removed ${plural(res.reduce((a, r) => a + ((r && r.rowsAffected) || 0), 0), 'row')}.`);
        ws.tables = {};
        return;
      }
      for (const c of cleanups) tab.counts[c.id] = Number(first(await q(e, c.count).catch(() => []))) || 0;
      return;
    }
    case 'autoload':
      tab.autoload = await readAutoload(e, options);
      return;
    case 'noload':
      await backupFirst(ws, n.key, `before ${rest} stops loading always`, [`${p}options`]);
      await q(e, `UPDATE ${options} SET autoload = 'no' WHERE option_name = ?`, [rest]);
      tab.autoload = await readAutoload(e, options);
      say('ok', `${rest} loads only when WordPress asks for it now.`);
      return;
    case 'optimize':
    case 'repair': {
      const mine = list.filter((t) => t.type === 'table' && t.name.startsWith(p));
      if (!mine.length) return;
      const r = await q(e, `${sub === 'optimize' ? 'OPTIMIZE' : 'REPAIR'} TABLE ${mine.map((t) => tableRef(engine, t)).join(', ')}`, null, 2000);
      tab.maint = rowsOf(r).map((x) => `${String(x[0]).split('.').pop()}: ${x[3]}`).join('\n');
      ws.tables = {};
      return;
    }
    default:
  }
}
