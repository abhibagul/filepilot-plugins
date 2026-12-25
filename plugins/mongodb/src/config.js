// MongoDB addresses in sites' settings files (.env and the like).

const KEYS = /^(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/;

/** The mongodb:// and mongodb+srv:// addresses a settings file holds: [{ key, uri }]. */
export function findUris(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = KEYS.exec(line.trim());
    let v = m ? m[2].trim() : '';
    if (!m) {
      // JSON and YAML: "url": "mongodb://…", url: mongodb://…
      const j = /["']?([A-Za-z_][\w.]*)["']?\s*[:=]\s*["']?(mongodb(?:\+srv)?:\/\/[^"'\s,]+)/.exec(line);
      if (j) out.push({ key: j[1], uri: j[2] });
      continue;
    }
    // A quoted value (a comment may follow), or a bare one (a comment after a space).
    const quoted = /^(["'])(.*?)\1/.exec(v);
    v = quoted ? quoted[2] : v.replace(/\s+#.*$/, '');
    if (/^mongodb(\+srv)?:\/\//i.test(v)) out.push({ key: m[1], uri: v });
  }
  return out;
}

/** Only this computer (or the server itself) can reach it: 127.0.0.1, localhost, ::1. */
export const isLocalHost = (h) => /^(127\.\d+\.\d+\.\d+|localhost|::1|\[::1\])$/i.test(String(h || '').replace(/:\d+$/, ''));
