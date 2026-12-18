import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const TEMPLATE = 'domains/agentic/skills/recipe-cook/references/templates/fix-bug/mobile.md';
const root = new URL('../', import.meta.url);
const template = readFileSync(new URL(TEMPLATE, root), 'utf8');
const skill = readFileSync(new URL('domains/agentic/skills/recipe-cook/skill.md', root), 'utf8');

function route() {
  const start = template.indexOf('\n## Artifact-only runs\n');
  assert.ok(start >= 0, 'missing "## Artifact-only runs" section');
  return template.slice(start, template.indexOf('\n## Setup\n', start));
}

// The live-app evidence a policy-restricted run must never write or fake.
const LIVE_ARTIFACTS = [
  'artifacts/recipe-baseline.json',
  'artifacts/recipe-baseline-run',
  'artifacts/recipe.json',
  'artifacts/recipe-runs',
  'artifacts/evidence-manifest.json',
];

test('the artifact-only route starts only on an explicit, quoted policy and leaves the gated steps', () => {
  const rules = route();
  assert.match(rules, /explicitly forbids local commits or live app or account sessions/);
  assert.match(rules, /`## Run policy`/);
  assert.match(rules, /Never infer it/);
  assert.match(rules, /After marking step 2, mark no later step/);
  // Fresh Cook init prepares (launches) Mobile unless the route opts out before materialization.
  assert.match(rules, /Initialize without `--prepare`/);
  assert.match(skill, /adding `--prepare` only for `dev` and `fix-bug`, and never when the request explicitly forbids live app or account sessions/);
});

test('the route forbids live-app artifacts and their stand-ins', () => {
  const ban = route().split('\n').find(line => line.startsWith('- Never write '));
  assert.ok(ban, 'missing the live-artifact ban');
  for (const artifact of LIVE_ARTIFACTS) assert.ok(ban.includes(`\`${artifact}\``), `ban must name ${artifact}`);
  assert.match(ban, /never place a stand-in/);
});

test('component proof gates edits, carries before/after/negative and changed-file checks, and is labeled', () => {
  const rules = route();
  assert.match(rules, /Before editing product source[^\n]*fails on base \(before\)/);
  assert.match(rules, /\(after\)[^\n]*\(negative\)/);
  assert.match(rules, /lint, type check and unit tests for the changed files/);
  assert.match(rules, /`artifacts\/component-proof\.md`/);
  assert.match(rules, /`synthetic\/component-level` or `live-app`/);
  assert.match(rules, /`live gap: <policy>`[^\n]*`## Coverage gaps`/);
});

test('the candidate is a verified uncommitted patch and the run settles on a policy stop Cook allows', () => {
  const rules = route();
  assert.match(rules, /Commit nothing/);
  assert.match(rules, /`artifacts\/candidate\.patch`/);
  assert.match(rules, /`git apply --reverse --check artifacts\/candidate\.patch`/);
  assert.match(rules, /`<task>\/mark blocked --reason "artifact-only policy: /);
  assert.match(rules, /never resume toward live proof/);
  assert.match(skill, /the policy stop of a template's artifact-only route/);
});

function step(number) {
  const lines = template.split('\n');
  const at = lines.findIndex(line => line.startsWith(`- [ ] ${number}. `));
  assert.ok(at >= 0, `missing step ${number}`);
  const body = [];
  for (const line of lines.slice(at + 1)) {
    if (!line.startsWith('  ')) break;
    body.push(line);
  }
  return { title: lines[at], body: body.join('\n') };
}

test('standard runs keep every commit, live-recipe and CI gate', () => {
  assert.match(step(9).body, /`debug\(<ticket>\): add reproduction marker`/);
  assert.match(step(17).body, /`chore\(<ticket>\): remove reproduction marker`/);
  const live = { 10: LIVE_ARTIFACTS[0], 11: LIVE_ARTIFACTS[1], 16: LIVE_ARTIFACTS[2], 19: LIVE_ARTIFACTS[3], 21: LIVE_ARTIFACTS[4] };
  for (const [number, artifact] of Object.entries(live)) {
    const { title } = step(number);
    assert.ok(title.endsWith(`[PROOF: ${artifact}]`), `step ${number} must keep [PROOF: ${artifact}]`);
    assert.ok(!title.includes('[OPTIONAL'), `step ${number} must stay mandatory`);
  }
  assert.ok(step(18).title.endsWith('[DETERMINISTIC: ci.local_check]'));
  assert.match(step(21).body, /`git_ref` equal to the clean candidate and `dirty: false`/);
  for (const number of [9, 17, 21]) assert.doesNotMatch(step(number).body, /artifact-only|candidate\.patch/i);
});
