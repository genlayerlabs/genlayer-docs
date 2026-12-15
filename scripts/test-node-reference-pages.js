#!/usr/bin/env node

// Tests scripts/update-node-reference-pages.js on a copy of the validators nav:
// without synced files nothing is shown; with them, the pages and nav entries
// appear; a node repo link fails; removing the files restores the nav byte for
// byte.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { render, verify, updateReferencePages, badLinks, PAGES } = require('./update-node-reference-pages');

const repo = path.join(__dirname, '..');
const META = 'pages/validators/_meta.json';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reference-pages-'));
const at = (p) => path.join(tmp, p);
const read = (p) => fs.readFileSync(at(p), 'utf8');
fs.mkdirSync(at('pages/validators'), { recursive: true });
fs.mkdirSync(at('content/validators'), { recursive: true });
fs.copyFileSync(path.join(repo, META), at(META));
for (const page of PAGES) {
  const p = `pages/validators/${page.name}.mdx`;
  if (fs.existsSync(path.join(repo, p))) fs.copyFileSync(path.join(repo, p), at(p));
}
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { fn(); } finally { console.log = log; } };
let hiddenMeta;

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };

test('without synced files: no page, no nav entry', () => {
  quiet(() => updateReferencePages(tmp));
  hiddenMeta = read(META);
  const keys = Object.keys(JSON.parse(hiddenMeta));
  for (const page of PAGES) {
    assert.strictEqual(fs.existsSync(at(`pages/validators/${page.name}.mdx`)), false);
    assert.ok(!keys.includes(page.name));
  }
  assert.deepStrictEqual(verify(tmp), []);
});

const guide = (title) => [
  `# ${title}`,
  '',
  'See [the setup guide](https://docs.genlayer.com/validators/setup-guide#rpc) and [below](#limits).',
  '',
  '```bash',
  'cat ../../configs/node/config.yaml.example # a path in code is fine: [x](../x.md)',
  '```',
  '',
  'Inline `[x](./internal/y.md)` is code too.',
  '',
].join('\n');

test('with synced files: pages and nav entries in place', () => {
  for (const page of PAGES) fs.writeFileSync(at(`content/validators/${page.name}.md`), guide(page.title));
  assert.ok(verify(tmp).length > 0, 'verify must flag pages not yet generated');
  quiet(() => updateReferencePages(tmp));
  for (const page of PAGES) {
    const text = read(`pages/validators/${page.name}.mdx`);
    assert.ok(text.startsWith('{/* Generated from'));
    assert.ok(text.endsWith(`${guide(page.title).trimEnd()}\n`));
  }
  const keys = Object.keys(JSON.parse(read(META)));
  assert.strictEqual(keys[keys.indexOf('setup-guide') + 1], 'node-configuration');
  assert.strictEqual(keys[keys.indexOf('greybox-setup') + 1], 'state-pruning');
  assert.strictEqual(keys[keys.indexOf('changelog') - 1], 'troubleshooting');
  assert.deepStrictEqual(verify(tmp), []);
});

test('generating twice changes nothing', () => {
  const before = read(META);
  quiet(() => updateReferencePages(tmp));
  assert.strictEqual(read(META), before);
  assert.deepStrictEqual(verify(tmp), []);
});

test('a hand edit of a generated page is flagged', () => {
  fs.appendFileSync(at('pages/validators/troubleshooting.mdx'), 'edited\n');
  assert.ok(verify(tmp).some((p) => p.includes('troubleshooting.mdx')));
  quiet(() => updateReferencePages(tmp));
  assert.deepStrictEqual(verify(tmp), []);
});

test('node repo links fail; absolute links and anchors pass', () => {
  assert.deepStrictEqual(badLinks('[a](./troubleshooting.md) [b](../api/ops/README.md#x) [c](internal/x.go)'),
    ['./troubleshooting.md', '../api/ops/README.md#x', 'internal/x.go']);
  assert.deepStrictEqual(badLinks('[a](https://github.com/genlayerlabs/genlayer-node/blob/main/x.md)'),
    ['https://github.com/genlayerlabs/genlayer-node/blob/main/x.md']);
  assert.deepStrictEqual(badLinks('[ref]: ../x.md\n<a href="docs/y.md">y</a>'), ['../x.md', 'docs/y.md']);
  assert.deepStrictEqual(badLinks('[r]: ../api/ops/README.md "Ops API"\n[s]: <./t.md> (T)\n[a](../z.md "Z")'), ['../z.md', '../api/ops/README.md', './t.md']);
  assert.deepStrictEqual(badLinks('[r]: https://docs.genlayer.com/x "Docs"'), []);
  assert.deepStrictEqual(badLinks('[a](https://docs.genlayer.com/x) [b](#y) [c](mailto:z@example.com) [d](https://github.com/genlayerlabs/genlayer-node-docs)'), []);
  const p = 'content/validators/state-pruning.md';
  const saved = read(p);
  fs.writeFileSync(at(p), `${saved}\nSee [the ops API](../api/ops/README.md).\n`);
  assert.throws(() => render(tmp), /state-pruning\.md links node repo paths.*\.\.\/api\/ops\/README\.md/);
  assert.ok(verify(tmp).some((x) => /links node repo paths/.test(x)));
  fs.writeFileSync(at(p), saved);
});

test('a file without an H1 title fails', () => {
  const p = 'content/validators/node-configuration.md';
  const saved = read(p);
  fs.writeFileSync(at(p), 'no title\n');
  assert.throws(() => render(tmp), /must start with an H1 title/);
  fs.writeFileSync(at(p), saved);
});

test('removing the files restores the nav byte for byte', () => {
  for (const page of PAGES) fs.unlinkSync(at(`content/validators/${page.name}.md`));
  quiet(() => updateReferencePages(tmp));
  assert.strictEqual(read(META), hiddenMeta);
  for (const page of PAGES) assert.strictEqual(fs.existsSync(at(`pages/validators/${page.name}.mdx`)), false);
  assert.deepStrictEqual(verify(tmp), []);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${n} tests passed`);
