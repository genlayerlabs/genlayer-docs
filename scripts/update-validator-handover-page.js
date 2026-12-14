#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

// The validator handover guide (upgrade with no downtime) ships with the node
// from v0.6.2. The docs show it, and every mention of it, only once a node sync
// has brought it: content/validators/validator-handover.md exists only after a
// sync from a node release that ships release/validator-handover.md (sync type
// validator_handover, optional, so an older tag brings nothing).
//
// With the synced guide, this generator writes:
// - pages/validators/validator-handover.mdx: the guide whole, after the
//   generated note, with its release-package phrases in their web form;
// - the nav entry in pages/validators/_meta.json;
// - the handover text of the Upgrade Guide and the upgrade-token row of the
//   Setup Guide (BLOCKS below).
// Without it, it removes all of them. The handover text lives here, not in the
// pages: edit it in BLOCKS. check-node-sync.js fails when the pages differ from
// what this generator writes.

const GUIDE = 'content/validators/validator-handover.md';
const PAGE = 'pages/validators/validator-handover.mdx';
const META = 'pages/validators/_meta.json';
const UPGRADE = 'pages/validators/upgrade.mdx';
const SETUP = 'pages/validators/setup-guide.mdx';

const GENERATED_NOTE =
  '{/* Generated from content/validators/validator-handover.md (genlayer-node release/validator-handover.md) by scripts/update-validator-handover-page.js. Do not edit here. */}\n\n';

const NAV = { key: 'validator-handover', title: 'Upgrade With No Downtime', after: 'upgrade' };

// The guide is written for the release package. On the web these phrases say
// where the files are. Each must occur exactly once (line breaks may differ); an
// optional one may also be absent.
const WEB_PHRASES = [
  {
    // Guides up to node dca5d3a32/acc89ab87 ship handover-call.py; from
    // f897379fe the Docker steps use the node CLI and the guide no longer has it.
    from: /`handover-call\.py`,\s+beside\s+this\s+guide/g,
    to: '`handover-call.py` (in the release package, beside `docker-compose.yaml`)',
    optional: true,
  },
  {
    from: /This\s+guide\s+ships\s+with\s+each\s+release,\s+beside\s+the\s+setup\s+guide\./g,
    to: 'This guide also ships in each release package (`validator-handover.md`).',
  },
];

const SHOWN_NOTE =
  '{/* Shown only when the node ships the handover guide. Written by scripts/update-validator-handover-page.js: edit it there. */}';

// Text shown only with the guide. `off` is the page text without it, `on` the
// text with it; each must occur once. An `on` that ends with its `off` inserts
// text before an anchor.
const BLOCKS = [
  {
    name: 'upgrade: Upgrade With No Downtime section',
    file: UPGRADE,
    off: '\n---\n\n## Breaking Change Upgrade\n',
    on: `
### Upgrade With No Downtime

${SHOWN_NOTE}

From v0.6.2, a validator can upgrade with no downtime: a second node with the new version takes the validator over from the running node, with no stop and start (the **handover**). See [Upgrade With No Downtime](/validators/validator-handover) for the procedure, the requirements, the way back and the limits.

- The node you upgrade from must run v0.6.2 or later: v0.6.1 and older have no handover routes. So the upgrade from v0.6.1 to v0.6.2 is a normal stop and start, and the handover works from v0.6.2 on.
- That node must have been started with the upgrade token \`GENLAYERNODE_NODE_UPGRADE_TOKEN\`, and the new node needs the same value. The node reads the token only at a start, so set it at the v0.6.2 start (see [v0.6.1 to v0.6.2](#v061-to-v062-non-breaking)), or in one normal restart before the day of the upgrade.
- Docker: the release \`docker-compose.yaml\` runs the new node in a second slot on the same host. See [Docker](/validators/validator-handover#docker) in the guide.
- The handover is for an upgrade that keeps the validator. A [breaking upgrade](#breaking-change-upgrade) has a new consensus deployment and a new stake, so it is a stop and start.

---

## Breaking Change Upgrade
`,
  },
  {
    name: 'upgrade: v0.6.1 to v0.6.2 migration notes',
    file: UPGRADE,
    off: '## Migration Notes\n\n',
    on: `## Migration Notes

### v0.6.1 to v0.6.2 (Non-breaking)

${SHOWN_NOTE}

- v0.6.2 is a normal stop and start upgrade: follow the [non-breaking upgrade](#non-breaking-upgrade) steps. A node on v0.6.1 cannot be the old node of a handover.
- At that start, set the upgrade token \`GENLAYERNODE_NODE_UPGRADE_TOKEN\` in the node's environment. With it, your next upgrade from v0.6.2 can be an [upgrade with no downtime](/validators/validator-handover). A handover also needs the operator token \`GENLAYERNODE_NODE_OPERATOR_TOKEN\`, for the snapshot of its first step: set both.
  - Use a long random secret, for example from \`openssl rand -hex 32\`. The new node of a handover needs the same upgrade token.
  - The node reads it only at a start, so set it now, at the v0.6.2 start.
  - It has no \`config.yaml\` key. With Docker, add it to the \`.env\` file next to your \`docker-compose.yaml\`. Keep it secret, like the keystore password.
- From v0.6.2, \`genlayernode run --upgrade\` starts a standby node, which signs nothing until it adopts a validator. Use it only for the new node of an [upgrade with no downtime](/validators/validator-handover), not to start your validator.

`,
  },
  {
    name: 'upgrade: run --upgrade in v0.6',
    file: UPGRADE,
    off: '- Do not use `genlayernode run --upgrade` in v0.6: the call that resumes the node is not available yet, so the node waits forever.\n',
    on: '- Do not use `genlayernode run --upgrade` in v0.6.0 and v0.6.1: the call that resumes the node is not available, so the node waits forever. From v0.6.2 it starts the new node of an [upgrade with no downtime](/validators/validator-handover).\n',
  },
  {
    name: 'setup guide: upgrade token row',
    file: SETUP,
    off: '| `GENLAYERNODE_NODE_OPERATOR_TOKEN` | Bearer token for the ops server\'s `POST /snapshot` route. Without it the route refuses every caller. Generate one with `openssl rand -hex 32`. |\n',
    on: '| `GENLAYERNODE_NODE_OPERATOR_TOKEN` | Bearer token for the ops server\'s `POST /snapshot` route. Without it the route refuses every caller. Generate one with `openssl rand -hex 32`. |\n'
      + '| `GENLAYERNODE_NODE_UPGRADE_TOKEN` | From v0.6.2. Bearer token for the admin handover routes (`/admin/handover/*`: seal, take, adopt, unseal, status). The new node of a [handover](/validators/validator-handover) needs the same value. Without it the routes answer `401`. The node reads it only at a start. Generate one with `openssl rand -hex 32`. |\n',
  },
];

const count = (text, part) => text.split(part).length - 1;

function switchBlock(text, block, shown) {
  if (count(text, block.on) === 1) {
    return shown ? text : text.replace(block.on, () => block.off);
  }
  if (count(text, block.off) === 1) {
    return shown ? text.replace(block.off, () => block.on) : text;
  }
  throw new Error(`${block.file}: cannot find the ${block.name} block (its anchor text changed, or it occurs more than once)`);
}

function webGuide(guide) {
  let page = guide.trimEnd();
  if (!/^# /.test(page)) throw new Error(`${GUIDE} must start with an H1 title`);
  for (const { from, to, optional } of WEB_PHRASES) {
    const n = (page.match(from) || []).length;
    if (n === 0 && optional) continue;
    if (n !== 1) throw new Error(`${GUIDE}: the release-package phrase ${from} occurs ${n} times, expected ${optional ? 'at most ' : ''}once`);
    page = page.replace(from, () => to);
  }
  return `${GENERATED_NOTE}${page}\n`;
}

function navJson(metaText, shown) {
  const meta = JSON.parse(metaText);
  const entries = Object.entries(meta).filter(([key]) => key !== NAV.key);
  if (shown) {
    const at = entries.findIndex(([key]) => key === NAV.after);
    if (at < 0) throw new Error(`${META}: no "${NAV.after}" entry to put "${NAV.key}" after`);
    entries.splice(at + 1, 0, [NAV.key, NAV.title]);
  }
  return `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
}

/**
 * The files this generator owns, as they must be: path -> content, or null for
 * a file that must not exist. Throws when a page lacks an anchor.
 */
function render(root = process.cwd()) {
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
  const guidePath = path.join(root, GUIDE);
  const shown = fs.existsSync(guidePath);

  const files = {};
  files[PAGE] = shown ? webGuide(read(GUIDE)) : null;
  files[META] = navJson(read(META), shown);
  for (const block of BLOCKS) {
    files[block.file] = switchBlock(files[block.file] ?? read(block.file), block, shown);
  }
  return { shown, files };
}

/** Differences between the files on disk and render(): an empty list when in sync. */
function verify(root = process.cwd()) {
  let rendered;
  try {
    rendered = render(root);
  } catch (err) {
    return [err.message];
  }
  const problems = [];
  for (const [p, want] of Object.entries(rendered.files)) {
    const full = path.join(root, p);
    const have = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
    if (have === want) continue;
    if (want === null) problems.push(`${p} exists, but there is no synced ${GUIDE}`);
    else if (have === null) problems.push(`${p} is missing`);
    else problems.push(`${p} differs from what the generator writes`);
  }
  if (problems.length) problems.push('run npm run node-update-handover');
  return problems;
}

function updateHandoverPage(root = process.cwd()) {
  let rendered;
  try {
    rendered = render(root);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
    return;
  }
  for (const [p, content] of Object.entries(rendered.files)) {
    const full = path.join(root, p);
    if (content === null) {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } else if (!fs.existsSync(full) || fs.readFileSync(full, 'utf8') !== content) {
      fs.writeFileSync(full, content);
    }
  }
  console.log(rendered.shown
    ? `Published the validator handover guide (${PAGE}, nav, Upgrade and Setup Guide text)`
    : `No synced ${GUIDE}: the validator handover page, nav entry and links are not shown`);
}

if (require.main === module) {
  updateHandoverPage();
}

module.exports = { updateHandoverPage, render, verify, GENERATED_NOTE, WEB_PHRASES, BLOCKS };
