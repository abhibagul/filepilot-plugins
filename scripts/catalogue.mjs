// What a plugin's catalogue entry says about it besides its files: what it adds (by kind), what changed in
// this version (from CHANGELOG.md) and why it asks for each permission. FilePilot 0.9.1 shows these when you
// install or update a plugin; older versions read only "adds" and "permissions".

/** What a plugin adds, in the words FilePilot uses (for FilePilot before 0.9.1). */
export function adds(m) {
  const c = m.contributes || {};
  return [
    ...(m.protocol ? [`Add ${m.protocol.name || m.protocol.scheme} connections`] : []),
    ...(c.steps || []).map((s) => `Workflow step “${s.title}”`),
    ...(m.panels || []).map((p) => `Panel “${p.title}”`),
    ...(c.commands || []).map((s) => {
      const where = s.where || ['file-menu'];
      return `“${s.title}” ${where.includes('file-menu') ? 'in the right-click menu' : 'in the command palette'}`;
    }),
    ...(c.previews || []).map((p) => `Previews of ${p.extensions.map((e) => `.${e}`).join(', ')} files`),
  ];
}

/** What a plugin adds, each with its kind: [{ kind: protocol|step|panel|command|preview, title, where? }]. */
export function features(m) {
  const c = m.contributes || {};
  return [
    ...(m.protocol ? [{ kind: 'protocol', title: m.protocol.name || m.protocol.scheme }] : []),
    ...(c.steps || []).map((s) => ({ kind: 'step', title: s.title })),
    ...(m.panels || []).map((p) => ({ kind: 'panel', title: p.title })),
    ...(c.commands || []).map((s) => ({ kind: 'command', title: s.title, where: s.where?.length ? s.where : ['file-menu'] })),
    ...(c.previews || []).map((p) => ({ kind: 'preview', title: p.title || p.extensions.map((e) => `.${e}`).join(', ') })),
  ];
}

/** Markdown to plain words: **bold**, `code` and [links](…) keep their text. */
const plain = (s) =>
  s
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What changed in `version`: the top-level points of CHANGELOG.md's "## <version>" section, at most 6, as
 * [{ title, text }]: a point's leading **bold words** are its title; the text is cut to about 220 characters.
 */
export function changesOf(md, version) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const heading = new RegExp(`^##\\s+v?${String(version).replace(/[.+]/g, (c) => `\\${c}`)}(?![\\w.])`);
  const at = lines.findIndex((l) => heading.test(l.trim()));
  if (at < 0) return [];
  const points = [];
  let nested = false;
  for (const line of lines.slice(at + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const top = /^[-*]\s+(.*)$/.exec(line);
    if (top) {
      points.push(top[1]);
      nested = false;
    } else if (/^\s+[-*]\s/.test(line)) nested = true;
    else if (/^\s+\S/.test(line) && points.length && !nested) points[points.length - 1] += ` ${line.trim()}`;
  }
  return points
    .slice(0, 6)
    .map((point) => {
      const bold = /^\*\*(.+?)\*\*(.*)$/.exec(point);
      const title = bold ? plain(bold[1]).replace(/[:.]$/, '') : '';
      let text = plain(bold ? bold[2] : point).replace(/^[\s,.:;–—-]+/, '');
      text = text.charAt(0).toUpperCase() + text.slice(1);
      if (text.length > 220) text = `${text.slice(0, 217).replace(/[\s,;:]+\S*$/, '')}…`;
      return { title, text };
    })
    .filter((c) => c.title || c.text);
}

/** Its own reasons for its permissions (manifest permission_reasons), only for permissions it asks for. */
export function permissionReasons(m) {
  const out = {};
  const given = m.permission_reasons && typeof m.permission_reasons === 'object' ? m.permission_reasons : {};
  for (const p of m.permissions || []) {
    const why = given[p];
    if (typeof why === 'string' && why.trim()) out[p] = why.trim();
  }
  return out;
}
