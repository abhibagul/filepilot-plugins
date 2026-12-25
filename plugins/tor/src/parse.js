// Reading what Tor says: how far it has started, what went wrong; the route FilePilot sends connections on.

/** A new SOCKS user name: Tor gives it a circuit of its own, so a new exit address. */
export function newCircuit() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `filepilot-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** How far Tor got, from its log lines: { percent, text } of the last "Bootstrapped" line. */
export function bootstrap(lines) {
  let found = null;
  for (const line of lines || []) {
    const m = /Bootstrapped (\d+)%(?: \([^)]*\))?:?\s*(.*)$/.exec(line);
    if (m) found = { percent: Number(m[1]), text: m[2].trim() };
  }
  return found;
}

/** Why Tor stopped, from its last lines (its own words, the useful part). */
export function torProblem(lines) {
  const bad = (lines || []).filter((l) => /\[(err|warn)\]/i.test(l)).map((l) => l.replace(/^.*\[(err|warn)\]\s*/i, ''));
  if (bad.some((l) => /Address already in use|Could not bind/i.test(l))) return 'The port is taken by another program: change the port in the settings.';
  return bad.slice(-2).join(' ') || (lines || []).slice(-1)[0] || 'Tor stopped.';
}

/** The route FilePilot gets. */
export function routeOf(port, circuit, scope, chosen) {
  return { label: 'Tor', host: '127.0.0.1', port, username: circuit, password: 'filepilot', all: scope === 'all', connections: scope === 'all' ? [] : chosen };
}
