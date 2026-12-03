#!/usr/bin/env node
// Every repository mentioned in this public repo must be fetchable anonymously; the mention is
// what counts, not the sentiment. Keep the fetch tokenless. Exit 0 ok, 1 unresolvable, 2 offline.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.SKILLS_LINT_ROOT
  ? path.resolve(process.env.SKILLS_LINT_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// `orgs/`, `sponsors/` and friends are github.com paths that are not repositories.
const NOT_A_REPO = new Set(['orgs', 'sponsors', 'users', 'settings', 'apps', 'topics', 'features', 'pricing']);
// Org-internal repos are private to the public but readable by colleagues, and naming them is a
// deliberate call: they are load-bearing context for the audience this repo is written for. The
// rule being enforced is about *personal* repos, which are unreachable by colleagues too.
const INTERNAL_OWNERS = new Set(['MetaMask', 'Consensys']);
// Template placeholders in contributor docs are meant to be substituted, not resolved.
// `example` and `owner` are here because they are the conventions, not because they turned
// up: `example` is reserved for documentation by RFC 2606, and `owner/repo` is the slug
// GitHub's own API docs use. Both resolve to a 404 for everyone, author included, which is
// the tell that no reader was ever going to follow them.
const PLACEHOLDER = /^(YOUR|MY|<|\$\{|example$|owner$)/u;
// Test fixtures whose synthetic URLs are data, not references anyone follows. Keyed by path,
// never by the URL: naming it here would republish the thing the check exists to catch. Only
// ever shrinks — a path whose fixture URLs are gone is reported below.
const KNOWN_FIXTURE_REFS = new Set([
  'domains/agentic/skills/recipe-qa/scripts/acquire-official-artifact.test.mjs',
]);
const REPO_REF = /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9][\w.-]*)\/([A-Za-z0-9][\w.-]*)/gu;
const TEXT = /\.(md|sh|py|mjs|cjs|js|ya?ml|json|tsx?)$/u;

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (TEXT.test(e.name)) out.push(full);
  }
  return out;
}

const refs = new Map(); // "owner/repo" -> Set of relative paths
for (const file of walk(ROOT)) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { continue; }
  for (const [, owner, repo] of text.matchAll(REPO_REF)) {
    if (NOT_A_REPO.has(owner) || INTERNAL_OWNERS.has(owner) || PLACEHOLDER.test(owner)) continue;
    const key = `${owner}/${repo.replace(/\.git$/u, '')}`;
    if (!refs.has(key)) refs.set(key, new Set());
    refs.get(key).add(path.relative(ROOT, file));
  }
}

// Drop references that only a known fixture names, and record which exemptions did work.
const usedFixtures = new Set();
for (const [key, files] of [...refs]) {
  const visible = [...files].filter((f) => !KNOWN_FIXTURE_REFS.has(f));
  if (visible.length > 0) { refs.set(key, new Set(visible)); continue; }
  for (const f of files) usedFixtures.add(f);
  refs.delete(key);
}
const staleFixtures = [...KNOWN_FIXTURE_REFS].filter((f) => !usedFixtures.has(f));

if (refs.size === 0 && staleFixtures.length === 0) {
  console.log('check-public-refs: no repository references found');
  process.exit(0);
}

let bad = 0, unknown = 0;
for (const [key, files] of [...refs].sort()) {
  let status;
  try {
    const res = await fetch(`https://github.com/${key}`, { method: 'HEAD', redirect: 'follow' });
    status = res.status;
  } catch {
    console.error(`  ????  ${key} — request failed; cannot conclude`);
    unknown += 1;
    continue;
  }
  if (status === 200) continue;
  bad += 1;
  console.error(`  FAIL  ${key} — HTTP ${status} anonymously; a public reader cannot open this`);
  for (const f of files) console.error(`          ${f}`);
}

console.log(`\ncheck-public-refs: ${refs.size} repository reference(s) checked`);
if (staleFixtures.length > 0) {
  console.error('These paths no longer need their exemption — remove them from KNOWN_FIXTURE_REFS:');
  for (const f of staleFixtures) console.error(`          ${f}`);
  process.exit(1);
}
if (unknown > 0 && bad === 0) { console.error(`${unknown} could not be checked — offline?`); process.exit(2); }
if (bad > 0) { console.error(`${bad} unresolvable. Cite an org-owned location, or state the rule without the example.`); process.exit(1); }
console.log('every referenced repository resolves anonymously');
