// WordPress: its tables' links, its prefix, clean-ups.

/** The values of an ENUM or SET column type: enum('a','b') → choices. */
export function enumOptions(type) {
  // ENUM only: a SET holds several of its values ('a,b'), which a list of one cannot give.
  const m = String(type || '').match(/^enum\((.*)\)$/i);
  if (!m) return null;
  const out = [];
  const re = /'((?:[^']|'')*)'/g;
  let x;
  while ((x = re.exec(m[1]))) out.push(x[1].replace(/''/g, "'"));
  return out.map((v) => ({ value: v, label: v }));
}

/** How WordPress's tables point to each other (it declares no foreign keys). */
const WP_LINKS = [
  ['posts', 'post_author', 'users', 'ID'],
  ['posts', 'post_parent', 'posts', 'ID'],
  ['postmeta', 'post_id', 'posts', 'ID'],
  ['comments', 'comment_post_ID', 'posts', 'ID'],
  ['comments', 'user_id', 'users', 'ID'],
  ['comments', 'comment_parent', 'comments', 'comment_ID'],
  ['commentmeta', 'comment_id', 'comments', 'comment_ID'],
  ['usermeta', 'user_id', 'users', 'ID'],
  ['term_relationships', 'object_id', 'posts', 'ID'],
  ['term_relationships', 'term_taxonomy_id', 'term_taxonomy', 'term_taxonomy_id'],
  ['term_taxonomy', 'term_id', 'terms', 'term_id'],
  ['termmeta', 'term_id', 'terms', 'term_id'],
  ['wc_orders', 'customer_id', 'users', 'ID'],
  ['wc_order_addresses', 'order_id', 'wc_orders', 'id'],
  ['wc_orders_meta', 'order_id', 'wc_orders', 'id'],
  ['woocommerce_order_items', 'order_id', 'posts', 'ID'],
  ['woocommerce_order_itemmeta', 'order_item_id', 'woocommerce_order_items', 'order_item_id'],
];

/** WordPress's links for the tables of `prefix`: [{ table, column, to, toColumn }]. */
export function wpLinks(prefix) {
  return WP_LINKS.map(([t, c, to, tc]) => ({ table: prefix + t, column: c, to: prefix + to, toColumn: tc }));
}

// ── WordPress ─────────────────────────────────────────────────────────────

/** The WordPress of a database: its table prefix, when its options and users tables are there. */
export function wpPrefixOf(list) {
  const names = new Set(list.map((t) => t.name));
  for (const t of list) {
    const m = t.name.match(/^(.*)options$/);
    if (m && names.has(`${m[1]}users`) && names.has(`${m[1]}posts`)) return m[1];
  }
  return null;
}

/** What the clean-up removes, as counts and statements, for WordPress tables of `p`. */
export function wpCleanups(engine, prefix, ref) {
  const T = (n) => ref(prefix + n);
  const now = 'UNIX_TIMESTAMP()';
  return [
    {
      id: 'transients',
      title: 'Expired temporary data (transients)',
      count: `SELECT COUNT(*) FROM ${T('options')} WHERE option_name LIKE '\\_transient\\_timeout\\_%' AND option_value < ${now}`,
      run: [
        `DELETE a, b FROM ${T('options')} a JOIN ${T('options')} b ON b.option_name = CONCAT('_transient_', SUBSTRING(a.option_name, 20)) WHERE a.option_name LIKE '\\_transient\\_timeout\\_%' AND a.option_value < ${now}`,
        `DELETE a, b FROM ${T('options')} a JOIN ${T('options')} b ON b.option_name = CONCAT('_site_transient_', SUBSTRING(a.option_name, 25)) WHERE a.option_name LIKE '\\_site\\_transient\\_timeout\\_%' AND a.option_value < ${now}`,
      ],
    },
    { id: 'revisions', title: 'Old revisions of posts and pages', count: `SELECT COUNT(*) FROM ${T('posts')} WHERE post_type = 'revision'`, run: [`DELETE m FROM ${T('postmeta')} m JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.post_type = 'revision'`, `DELETE FROM ${T('posts')} WHERE post_type = 'revision'`] },
    { id: 'drafts', title: 'Automatic drafts', count: `SELECT COUNT(*) FROM ${T('posts')} WHERE post_status = 'auto-draft'`, run: [`DELETE FROM ${T('posts')} WHERE post_status = 'auto-draft'`] },
    { id: 'trash', title: 'Posts in the trash', count: `SELECT COUNT(*) FROM ${T('posts')} WHERE post_status = 'trash'`, run: [`DELETE m FROM ${T('postmeta')} m JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.post_status = 'trash'`, `DELETE FROM ${T('posts')} WHERE post_status = 'trash'`] },
    { id: 'spam', title: 'Spam and trashed comments', count: `SELECT COUNT(*) FROM ${T('comments')} WHERE comment_approved IN ('spam', 'trash')`, run: [`DELETE m FROM ${T('commentmeta')} m JOIN ${T('comments')} c ON c.comment_ID = m.comment_id WHERE c.comment_approved IN ('spam', 'trash')`, `DELETE FROM ${T('comments')} WHERE comment_approved IN ('spam', 'trash')`] },
    { id: 'orphans', title: 'Leftover data of deleted posts', count: `SELECT COUNT(*) FROM ${T('postmeta')} m LEFT JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.ID IS NULL`, run: [`DELETE m FROM ${T('postmeta')} m LEFT JOIN ${T('posts')} p ON p.ID = m.post_id WHERE p.ID IS NULL`] },
    {
      id: 'actions',
      title: 'Finished scheduled actions over 30 days old',
      needs: 'actionscheduler_actions',
      count: `SELECT COUNT(*) FROM ${T('actionscheduler_actions')} WHERE status IN ('complete', 'failed', 'canceled') AND scheduled_date_gmt < (UTC_TIMESTAMP() - INTERVAL 30 DAY)`,
      run: [
        `DELETE l FROM ${T('actionscheduler_logs')} l JOIN ${T('actionscheduler_actions')} a ON a.action_id = l.action_id WHERE a.status IN ('complete', 'failed', 'canceled') AND a.scheduled_date_gmt < (UTC_TIMESTAMP() - INTERVAL 30 DAY)`,
        `DELETE FROM ${T('actionscheduler_actions')} WHERE status IN ('complete', 'failed', 'canceled') AND scheduled_date_gmt < (UTC_TIMESTAMP() - INTERVAL 30 DAY)`,
      ],
    },
  ].filter((c) => engine === 'mysql' || c.id === 'revisions' || c.id === 'drafts');
}

/** The serialized capabilities of a WordPress administrator. */
export const WP_ADMIN_CAPS = 'a:1:{s:13:"administrator";b:1;}';
