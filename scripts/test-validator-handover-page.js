#!/usr/bin/env node

// Tests scripts/update-validator-handover-page.js on a copy of the pages:
// without a synced guide nothing is shown and nothing changes; with one, the
// page, nav entry and text appear; removing the guide again restores the pages
// byte for byte.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { render, verify, updateHandoverPage, GENERATED_NOTE } = require('./update-validator-handover-page');

const repo = path.join(__dirname, '..');
const FILES = ['pages/validators/_meta.json', 'pages/validators/upgrade.mdx', 'pages/validators/setup-guide.mdx'];
const GUIDE = 'content/validators/validator-handover.md';
const PAGE = 'pages/validators/validator-handover.mdx';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'handover-'));
const at = (p) => path.join(tmp, p);
const read = (p) => fs.readFileSync(at(p), 'utf8');
for (const f of [...FILES, GUIDE]) fs.mkdirSync(path.dirname(at(f)), { recursive: true });
// The repo's pages show the handover text when the repo has a synced guide (a
// node sync PR from v0.6.2 on), so the copy starts from either state.
for (const f of FILES) fs.copyFileSync(path.join(repo, f), at(f));
if (fs.existsSync(path.join(repo, PAGE))) fs.copyFileSync(path.join(repo, PAGE), at(PAGE));
const repoShown = fs.existsSync(path.join(repo, GUIDE));
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { fn(); } finally { console.log = log; } };
let hidden; // the pages without the guide

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };

test('without a synced guide: nothing shown', () => {
  assert.strictEqual(fs.existsSync(at(GUIDE)), false);
  quiet(() => updateHandoverPage(tmp));
  hidden = Object.fromEntries(FILES.map((f) => [f, read(f)]));
  assert.strictEqual(fs.existsSync(at(PAGE)), false);
  assert.ok(!hidden['pages/validators/upgrade.mdx'].includes('/validators/validator-handover'));
  assert.ok(!hidden['pages/validators/setup-guide.mdx'].includes('GENLAYERNODE_NODE_UPGRADE_TOKEN'));
  assert.ok(!('validator-handover' in JSON.parse(hidden['pages/validators/_meta.json'])));
  assert.deepStrictEqual(verify(tmp), []);
  // A repo without a synced guide is already in this state: nothing changed.
  if (!repoShown) for (const f of FILES) assert.strictEqual(hidden[f], fs.readFileSync(path.join(repo, f), 'utf8'), f);
});

const guide = [
  '# Validator Handover: Upgrade With No Downtime',
  '',
  'This guide ships with each release, beside the setup',
  'guide. It describes each admin route that a handover uses.',
  '',
  'published: `handover-call.py`, beside this guide, calls a handover route',
  '',
].join('\n');

test('with a synced guide: page with web phrases, nav entry, upgrade and setup text', () => {
  fs.writeFileSync(at(GUIDE), guide);
  assert.ok(verify(tmp).length > 0, 'verify must flag pages not yet generated');
  quiet(() => updateHandoverPage(tmp));
  const page = read(PAGE);
  assert.ok(page.startsWith(GENERATED_NOTE));
  assert.ok(page.includes('This guide also ships in each release package (`validator-handover.md`). It describes'));
  assert.ok(page.includes('`handover-call.py` (in the release package, beside `docker-compose.yaml`), calls'));
  assert.ok(!/beside this guide|beside the setup/.test(page));
  const keys = Object.keys(JSON.parse(read('pages/validators/_meta.json')));
  assert.strictEqual(keys[keys.indexOf('upgrade') + 1], 'validator-handover');
  const upgrade = read('pages/validators/upgrade.mdx');
  assert.ok(upgrade.includes('### Upgrade With No Downtime'));
  assert.ok(upgrade.includes('### v0.6.1 to v0.6.2 (Non-breaking)'));
  assert.ok(upgrade.includes('in v0.6.0 and v0.6.1: the call that resumes the node is not available, so the node waits forever.'));
  assert.ok(!upgrade.includes('in v0.6: the call that resumes the node is not available yet'));
  assert.ok(read('pages/validators/setup-guide.mdx').includes('| `GENLAYERNODE_NODE_UPGRADE_TOKEN` |'));
  assert.deepStrictEqual(verify(tmp), []);
});

test('generating twice changes nothing', () => {
  const before = Object.fromEntries([...FILES, PAGE].map((f) => [f, read(f)]));
  quiet(() => updateHandoverPage(tmp));
  for (const f of Object.keys(before)) assert.strictEqual(read(f), before[f], f);
});

test('a hand edit of the generated page is flagged', () => {
  fs.appendFileSync(at(PAGE), 'edited\n');
  assert.ok(verify(tmp).some((p) => p.includes(PAGE)));
  quiet(() => updateHandoverPage(tmp));
  assert.deepStrictEqual(verify(tmp), []);
});

test('a guide without the release phrase fails', () => {
  const saved = read(GUIDE);
  fs.writeFileSync(at(GUIDE), saved.replace('beside the setup', 'next to the setup'));
  assert.throws(() => render(tmp), /release-package phrase .* occurs 0 times, expected once/);
  fs.writeFileSync(at(GUIDE), saved);
});

// From node f897379fe the Docker steps use the node CLI: the guide has no
// handover-call.py, and the page is generated without that phrase.
test('a guide without handover-call.py (node CLI in Docker) works', () => {
  const saved = read(GUIDE);
  fs.writeFileSync(at(GUIDE), saved.replace(/^published: .*\n/m, 'published: `genlayernode handover status` shows the state\n'));
  quiet(() => updateHandoverPage(tmp));
  const page = read(PAGE);
  assert.ok(page.includes('This guide also ships in each release package (`validator-handover.md`). It describes'));
  assert.ok(page.includes('published: `genlayernode handover status` shows the state'));
  assert.ok(!/handover-call|beside the setup/.test(page));
  assert.deepStrictEqual(verify(tmp), []);
  fs.writeFileSync(at(GUIDE), saved);
  quiet(() => updateHandoverPage(tmp));
  assert.deepStrictEqual(verify(tmp), []);
});

test('the handover-call.py phrase twice fails', () => {
  const saved = read(GUIDE);
  fs.writeFileSync(at(GUIDE), `${saved}\nagain: \`handover-call.py\`, beside this guide\n`);
  assert.throws(() => render(tmp), /handover-call.* occurs 2 times, expected at most once/);
  fs.writeFileSync(at(GUIDE), saved);
});

test('removing the guide restores the pages byte for byte', () => {
  fs.unlinkSync(at(GUIDE));
  quiet(() => updateHandoverPage(tmp));
  for (const f of FILES) assert.strictEqual(read(f), hidden[f], f);
  assert.strictEqual(fs.existsSync(at(PAGE)), false);
  assert.deepStrictEqual(verify(tmp), []);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${n} tests passed`);
