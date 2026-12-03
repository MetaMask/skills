#!/usr/bin/env node
// Every repository named in this public repo must be fetchable anonymously. The fetch runs
// without a token, because a token sees private repos and passes them.
// Exit 0 ok, 1 unresolvable, 2 offline.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.SKILLS_LINT_ROOT
  ? path.resolve(process.env.SKILLS_LINT_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// `orgs/`, `sponsors/` and friends are github.com paths that are not repositories.
const NOT_A_REPO = new Set(['orgs', 'sponsors', 'users', 'settings', 'apps', 'topics', 'features', 'pricing']);
// MetaMask and Consensys repos are readable by colleagues, so the check targets personal
// repos, which are not.
const INTERNAL_OWNERS = new Set(['MetaMask', 'Consensys']);
// Template placeholders in contributor docs are meant to be substituted, not resolved.
// RFC 2606 reserves `example` for documentation, and `owner/repo` is the slug GitHub's own
// API docs use. Neither resolves.
const PLACEHOLDER = /^(YOUR|MY|<|\$\{|example$|owner$)/u;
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

if (refs.size === 0) {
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
if (unknown > 0 && bad === 0) { console.error(`${unknown} could not be checked — offline?`); process.exit(2); }
if (bad > 0) { console.error(`${bad} unresolvable. Cite an org-owned location, or state the rule without the example.`); process.exit(1); }
console.log('every referenced repository resolves anonymously');
