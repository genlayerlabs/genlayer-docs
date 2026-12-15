#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

// The node's operator reference (genlayer-node docs/deploy/*.md) published as
// validator pages. The node repo is private: its release package and changelog
// link these pages instead of repo paths.
//
// content/validators/<name>.md exists only after a node sync has brought it
// (sync types node_configuration, node_troubleshooting, state_pruning). With the
// synced file, this generator writes pages/validators/<name>.mdx (the file
// whole, after the generated note) and its nav entry; without it, it removes
// both. check-node-sync.js fails when the pages differ from what it writes.
//
// A link in these pages must be absolute (https://..., mailto:) or an anchor:
// a relative link is a node repo path, which readers cannot open. Links to the
// private node repo fail too. The node links other docs pages with their
// https://docs.genlayer.com URL.

const META = 'pages/validators/_meta.json';

// `after`/`before`: the nav entry this page goes next to.
const PAGES = [
  { name: 'node-configuration', node: 'docs/deploy/configuration.md', title: 'Node Configuration', after: 'setup-guide' },
  { name: 'state-pruning', node: 'docs/deploy/state-pruning.md', title: 'State Pruning', after: 'greybox-setup' },
  { name: 'troubleshooting', node: 'docs/deploy/troubleshooting.md', title: 'Troubleshooting', before: 'changelog' },
];

const source = (page) => `content/validators/${page.name}.md`;
const target = (page) => `pages/validators/${page.name}.mdx`;
const generatedNote = (page) =>
  `{/* Generated from ${source(page)} (genlayer-node ${page.node}) by scripts/update-node-reference-pages.js. Do not edit here. */}\n\n`;

const ALLOWED_LINK = /^(https?:\/\/|mailto:|#)/;
const PRIVATE_REPO = /github\.com\/genlayerlabs\/genlayer-node(?=[/#?]|$)/i;

/** Links a reader cannot open: relative (node repo) paths and private repo URLs. */
function badLinks(text) {
  const prose = text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1\s*$/gm, '').replace(/`[^`\n]*`/g, '');
  const links = [
    ...[...prose.matchAll(/\]\(\s*<?([^)\s>]+)/g)].map((m) => m[1]),
    ...[...prose.matchAll(/^\s*\[[^\]]+\]:\s*<?([^\s>]+)>?(?:\s+["'(].*)?\s*$/gm)].map((m) => m[1]),
    ...[...prose.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)].map((m) => m[1]),
  ];
  return links.filter((link) => !ALLOWED_LINK.test(link) || PRIVATE_REPO.test(link));
}

function pageText(page, text) {
  const body = text.trimEnd();
  if (!/^# /.test(body)) throw new Error(`${source(page)} must start with an H1 title`);
  const bad = badLinks(body);
  if (bad.length) {
    throw new Error(`${source(page)} links node repo paths, which readers cannot open (use https://docs.genlayer.com URLs): ${[...new Set(bad)].join(', ')}`);
  }
  return `${generatedNote(page)}${body}\n`;
}

function navJson(metaText, shownPages) {
  const own = new Set(PAGES.map((p) => p.name));
  const entries = Object.entries(JSON.parse(metaText)).filter(([key]) => !own.has(key));
  for (const page of shownPages) {
    const anchor = page.after || page.before;
    const at = entries.findIndex(([key]) => key === anchor);
    if (at < 0) throw new Error(`${META}: no "${anchor}" entry to put "${page.name}" next to`);
    entries.splice(page.after ? at + 1 : at, 0, [page.name, page.title]);
  }
  return `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
}

/** The files this generator owns: path -> content, or null for a file that must not exist. */
function render(root = process.cwd()) {
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
  const shown = PAGES.filter((page) => fs.existsSync(path.join(root, source(page))));
  const files = {};
  const errors = [];
  for (const page of PAGES) {
    try {
      files[target(page)] = shown.includes(page) ? pageText(page, read(source(page))) : null;
    } catch (err) {
      errors.push(err.message);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  files[META] = navJson(read(META), shown);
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
    if (want === null) problems.push(`${p} exists, but its synced content/validators file does not`);
    else if (have === null) problems.push(`${p} is missing`);
    else problems.push(`${p} differs from what the generator writes`);
  }
  if (problems.length) problems.push('run npm run node-update-reference-pages');
  return problems;
}

function updateReferencePages(root = process.cwd()) {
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
  const names = rendered.shown.map((p) => p.name);
  console.log(names.length
    ? `Published the node reference pages: ${names.join(', ')}`
    : 'No synced node reference files: their pages and nav entries are not shown');
}

if (require.main === module) {
  updateReferencePages();
}

module.exports = { updateReferencePages, render, verify, badLinks, PAGES };
