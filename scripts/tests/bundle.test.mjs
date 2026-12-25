// The bundler that builds each plugin's index.js from its modules
// (scripts/bundle.mjs), and that every index.js is what its modules build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { bundle, tokenize, bundledPlugins, buildPlugin } from '../bundle.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const at = (p) => join(root, p);

/** Bundle files held in memory: { 'plugins/x/src/main.js': '…', 'shared/html.js': '…' }. */
const build = (files, entry = 'plugins/x/src/main.js') => {
  const map = new Map(Object.entries(files).map(([p, s]) => [resolve(at(p)), s]));
  return bundle(at(entry), {
    title: 'Example',
    read: async (p) => {
      if (!map.has(resolve(p))) throw new Error('missing');
      return map.get(resolve(p));
    },
  });
};

/** Run a bundle the way FilePilot does (one function body) and return what it exported for tests. */
const run = (code) => {
  const module = { exports: {} };
  vm.runInNewContext(`(function () {\n${code}\n})();`, { module });
  return module.exports;
};

test('modules are joined in order, without their imports and export words', async () => {
  const { code, modules } = await build({
    'plugins/x/src/main.js': [
      "import { greet } from './greet.js';",
      "import { esc } from '../../../shared/html.js';",
      '',
      '// The entry.',
      "const page = () => `<p>${esc(greet('<you>'))}</p>`;",
      '',
      'if (typeof module !== "undefined") module.exports = { page };',
    ].join('\n'),
    'plugins/x/src/greet.js': "import { plural } from '../../../shared/html.js';\n\n/** A greeting. */\nexport function greet(name) {\n  return `Hello ${name}, ${plural(2, 'friend')}`;\n}\n",
    'shared/html.js': [
      '// Writing HTML.',
      '',
      '/** Text made safe in HTML. */',
      'export function esc(s) {',
      "  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);",
      '}',
      '',
      '// Never used by this plugin.',
      'export const icon = (n) => `<i data-icon="${n}"></i>`;',
      '',
      "export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;",
      '',
    ].join('\n'),
  });
  assert.deepEqual(modules, ['shared/html.js', 'plugins/x/src/greet.js', 'plugins/x/src/main.js']);
  assert.doesNotMatch(code, /^import|^export/m);
  assert.match(code, /^'use strict';$/m);
  assert.match(code, /\/\/ ── shared\/html\.js \(esc, plural\)/);
  assert.match(code, /\/\*\* A greeting\. \*\/\nfunction greet/);
  assert.doesNotMatch(code, /icon|Never used/, 'what the plugin does not use of a shared module is left out');
  assert.equal(run(code).page(), '<p>Hello &lt;you&gt;, 2 friends</p>');
});

test('a module that only registers things is imported for that; shared names a plugin does not use may repeat its own', async () => {
  const { code } = await build({
    'plugins/x/src/main.js': "import './steps.js';\nimport { esc } from '../../../shared/html.js';\nconst icon = 'mine';\nconst out = [];\nout.push(esc(icon));\nif (typeof module !== 'undefined') module.exports = { out };\n",
    'plugins/x/src/steps.js': "registered.push('step');\n",
    'shared/html.js': "export const esc = (s) => String(s);\nexport const icon = (n) => n;\n",
  });
  assert.ok(code.indexOf("registered.push('step')") < code.indexOf('const icon'), 'what main.js imports runs first');
  const module = { exports: {} };
  const registered = [];
  vm.runInNewContext(`(function () {\n${code}\n})();`, { module, registered });
  assert.equal(JSON.stringify([registered, module.exports.out]), JSON.stringify([["step"], ["mine"]]));
});

test('modules may use each other both ways (functions are joined in one scope)', async () => {
  const { code } = await build({
    'plugins/x/src/main.js': "import { even } from './a.js';\nif (typeof module !== 'undefined') module.exports = { even };\n",
    'plugins/x/src/a.js': "import { odd } from './b.js';\nexport function even(n) {\n  return n === 0 || odd(n - 1);\n}\n",
    'plugins/x/src/b.js': "import { even } from './a.js';\nexport function odd(n) {\n  return n !== 0 && even(n - 1);\n}\n",
  });
  assert.equal(run(code).even(10), true);
});

test('what would go wrong once joined is refused, with the place', async () => {
  const refused = async (files, why) => assert.rejects(build(files), (e) => why.test(e.message) || assert.fail(e.message));
  await refused(
    { 'plugins/x/src/main.js': "import { a } from './a.js';\nconst b = 1;\na(b);\n", 'plugins/x/src/a.js': 'export const a = (x) => x;\nconst b = 2;\nexport const c = b;\n' },
    /"b" is also declared/,
  );
  await refused(
    { 'plugins/x/src/main.js': "import { a } from './a.js';\na(helper(1));\n", 'plugins/x/src/a.js': 'export const a = (x) => helper(x);\nexport const helper = (x) => x;\n' },
    /main\.js:2: uses "helper" from plugins\/x\/src\/a\.js without importing it/,
  );
  await refused({ 'plugins/x/src/main.js': "import { a } from './a.js';\na(1);\n", 'plugins/x/src/a.js': 'const a = (x) => x;\nexport const b = a;\n' }, /imports "a" from .*a\.js, which does not export it/);
  // a parameter of the same name elsewhere in the module does not hide it
  await refused(
    { 'plugins/x/src/main.js': "import { a } from './a.js';\nconst f = (sh) => sh + 1;\nconst g = () => a(sh('x'));\nf(g());\n", 'plugins/x/src/a.js': 'export const a = (x) => x;\nexport const sh = (x) => x;\n' },
    /main\.js:3: uses "sh" from plugins\/x\/src\/a\.js without importing it/,
  );
  await refused({ 'plugins/x/src/main.js': "import { a, b } from './a.js';\na(1);\n", 'plugins/x/src/a.js': 'export const a = (x) => x;\nexport const b = 2;\n' }, /imports "b" but does not use it/);
  await refused({ 'plugins/x/src/main.js': 'const used = 1;\nconst unused = 2;\nused;\n' }, /"unused" is never used/);
  await refused({ 'plugins/x/src/main.js': "import { a } from './missing.js';\na();\n" }, /missing\.js is not there/);
  await refused({ 'plugins/x/src/main.js': "import a from './a.js';\n" }, /import names in braces/);
  await refused({ 'plugins/x/src/main.js': 'export default 1;\n' }, /no default exports/);
  await refused({ 'plugins/x/src/main.js': "import { x } from 'lodash';\nx();\n" }, /only modules of this repository/);
  await refused({ 'plugins/x/src/main.js': "import { a } from '../../../shared/s.js';\na();\n", 'shared/s.js': 'export const a = () => 1;\nconsole.log(1);\n' }, /a shared module may only declare/);
  await refused({ 'plugins/x/src/main.js': 'const a = 1\nconst b = a\nb;\n' }, /semicolon/);
  await refused(
    { 'plugins/x/src/main.js': "import { count } from './a.js';\ncount++;\n", 'plugins/x/src/a.js': 'export let count = 0;\n' },
    /main\.js:2: changes "count", which it imported: only plugins\/x\/src\/a\.js may/,
  );
});

test('the reader keeps regular expressions, templates and comments apart from code', () => {
  const src = 'const a = x / 2 / y; const r = /[/}]/g; const t = `a${ {b: `${/}/.source}`}.b }c`; // }\n/* { */ const z = (n) => n;';
  const toks = tokenize(src);
  assert.deepEqual(
    toks.filter((t) => t.t === 're').map((t) => t.v),
    ['/[/}]/g', '/}/'],
  );
  assert.ok(toks.filter((t) => t.t === 'id' && t.v === 'const').every((t) => t.d === 0), 'every const is at the top level');
});

test('every plugin built from modules has the index.js its modules build', async () => {
  const folders = await bundledPlugins();
  for (const folder of folders) {
    const { code, current } = await buildPlugin(folder);
    assert.ok(current === code, `plugins/${folder}/index.js is not what plugins/${folder}/src builds: run node scripts/bundle.mjs ${folder}`);
  }
});
