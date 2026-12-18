import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const template = readFileSync(
  new URL('../domains/agentic/skills/recipe-cook/references/templates/fix-bug/mobile.md', import.meta.url),
  'utf8',
);
const skill = readFileSync(new URL('../domains/agentic/skills/recipe-cook/skill.md', import.meta.url), 'utf8');

function section(heading) {
  const start = template.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `missing "## ${heading}" section`);
  const end = template.indexOf('\n## ', start + 1);
  return template.slice(start, end < 0 ? undefined : end);
}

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

const LIVE_ARTIFACTS = [
  'artifacts/recipe-baseline.json',
  'artifacts/recipe-baseline-run',
  'artifacts/recipe.json',
  'artifacts/recipe-runs',
  'artifacts/evidence-manifest.json',
];

test('artifact-only mode applies only on an explicit, quoted policy', () => {
  const rules = section('Artifact-only runs');
  assert.match(rules, /explicitly forbids local commits \(no-commit\) or live app or account sessions \(no-live\)/);
  assert.match(rules, /Quote it under `## Run policy` in TASK\.md/);
  assert.match(rules, /Never infer either mode; every other run follows each step exactly as written\./);
});

test('no-commit replaces commits with a verified candidate patch', () => {
  const rules = section('Artifact-only runs');
  assert.match(rules, /No-commit: commit nothing\./);
  assert.match(rules, /`git diff --binary <base>` to `artifacts\/candidate\.patch`/);
  assert.match(rules, /`git apply --reverse --check artifacts\/candidate\.patch` passes/);
  assert.match(step(9).body, /No-commit \(see Artifact-only runs\): keep the marker uncommitted/);
  assert.match(step(17).body, /No-commit: remove the marker, confirm `artifacts\/candidate\.patch` has no `BUG_MARKER` line/);
});

test('no-live forbids every live-app artifact and labels component proof apart from live proof', () => {
  const rules = section('Artifact-only runs');
  const forbidden = rules.match(/No-live: never write ([^\n]+?), and never place a stand-in at those paths\./);
  assert.ok(forbidden, 'no-live must forbid writing live-app artifacts or stand-ins');
  for (const artifact of LIVE_ARTIFACTS) assert.ok(forbidden[1].includes(`\`${artifact}\``), `no-live must forbid ${artifact}`);
  assert.match(rules, /fails on base \(before\), passes on the fix \(after\) and checks the unaffected case \(negative\)/);
  assert.match(rules, /`artifacts\/component-proof\.md`/);
  assert.match(rules, /mark every claim `synthetic\/component-level` or `live-app`/);
  assert.match(rules, /UNTESTABLE with `live gap: <policy>`, listed under `## Coverage gaps` in TASK\.md/);
});

test('a no-live run settles on its retained artifacts and Cook allows that stop', () => {
  const rules = section('Artifact-only runs');
  assert.match(rules, /settle with `<task>\/mark blocked --reason "no-live policy: <quote>; artifact-only proof retained"`/);
  assert.match(rules, /not a failure to repair; never resume toward live proof/);
  assert.match(skill, /or the no-live stop of a template's artifact-only section\./);
});

test('standard runs keep every commit, live-recipe and CI gate', () => {
  assert.match(step(9).body, /Commit it alone as `debug\(<ticket>\): add reproduction marker`\. Retain the SHA and log excerpt\./);
  assert.match(step(17).body, /Commit only the marker removal as `chore\(<ticket>\): remove reproduction marker`/);
  assert.match(step(17).body, /Verify the checkout is clean and record full HEAD in TASK\.md/);
  const proof = { 10: 'artifacts/recipe-baseline.json', 11: 'artifacts/recipe-baseline-run', 16: 'artifacts/recipe.json', 19: 'artifacts/recipe-runs', 21: 'artifacts/evidence-manifest.json' };
  for (const [number, artifact] of Object.entries(proof)) {
    const { title } = step(number);
    assert.ok(title.endsWith(`[PROOF: ${artifact}]`), `step ${number} must keep [PROOF: ${artifact}]`);
    assert.ok(!title.includes('[OPTIONAL'), `step ${number} must stay mandatory`);
  }
  assert.ok(step(18).title.endsWith('[DETERMINISTIC: ci.local_check]'));
  assert.match(step(11).body, /--record-video=full-run --json/);
  assert.match(step(19).body, /--record-video=full-run --json/);
  assert.match(step(21).body, /require `git_ref` equal to the clean candidate and `dirty: false`/);
});
