// What a catalogue entry says about a plugin besides its files (scripts/catalogue.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesOf, features, permissionReasons } from '../catalogue.mjs';

const LOG = `# Changes

## 1.1.0

- **A new look**, in Tor's purple: one big \`Connect\` button.
- **When a server refuses Tor** (FilePilot 0.9.1): the connection says "Refused through Tor"; it
  tries three new circuits.
- **Safer with your data** (a review):
  - An SQL tab's transaction is checked first.
  - Grid changes are read again.
- A fix without a title, see [the guide](https://example.com/guide).
- ${'Long words '.repeat(40)}end
- Six
- Seven

## 1.0.10

- Not this one.

## 1.0.1

- Older.
`;

test('what changed: the version’s own points, bold words as titles, plain text, cut, at most 6', () => {
  const c = changesOf(LOG.replace(/\n/g, '\r\n'), '1.1.0');
  assert.equal(c.length, 6);
  assert.deepEqual(c[0], { title: 'A new look', text: 'In Tor\'s purple: one big Connect button.' });
  assert.deepEqual(c[1], { title: 'When a server refuses Tor', text: '(FilePilot 0.9.1): the connection says "Refused through Tor"; it tries three new circuits.' });
  assert.deepEqual(c[2], { title: 'Safer with your data', text: '(a review):' }, 'nested points are left out');
  assert.deepEqual(c[3], { title: '', text: 'A fix without a title, see the guide.' });
  assert.ok(c[4].text.length <= 220 && c[4].text.endsWith('…'));
  assert.deepEqual(changesOf(LOG, '1.0.1'), [{ title: '', text: 'Older.' }], '1.0.1 is not 1.0.10');
  assert.deepEqual(changesOf(LOG, '2.0.0'), []);
  assert.deepEqual(changesOf('', '1.0.0'), []);
});

test('what it adds, by kind; its reasons only for the permissions it asks for', () => {
  const m = {
    protocol: { scheme: 'dock', name: 'Docker container' },
    panels: [{ id: 'p', title: 'Docker' }],
    contributes: { steps: [{ title: 'Restart' }], commands: [{ title: 'Open', where: ['palette'] }, { title: 'Clear' }], previews: [{ extensions: ['csv'] }] },
    permissions: ['ssh', 'network'],
    permission_reasons: { ssh: ' To run docker. ', proxy: 'Not asked for', network: '' },
  };
  assert.deepEqual(features(m), [
    { kind: 'protocol', title: 'Docker container' },
    { kind: 'step', title: 'Restart' },
    { kind: 'panel', title: 'Docker' },
    { kind: 'command', title: 'Open', where: ['palette'] },
    { kind: 'command', title: 'Clear', where: ['file-menu'] },
    { kind: 'preview', title: '.csv' },
  ]);
  assert.deepEqual(permissionReasons(m), { ssh: 'To run docker.' });
});
