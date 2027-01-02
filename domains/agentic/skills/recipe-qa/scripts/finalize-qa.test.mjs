import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, symlink, writeFile, copyFile, cp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { reselectQa } from './reselect-qa.mjs';

const json = (value) => JSON.stringify(value, null, 2) + '\n';
async function setup() {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'qa-reselection-')));
  const task = path.join(root, 'task');
  const artifacts = path.join(task, 'artifacts');
  const scripts = path.join(root, 'skills/recipe-qa/scripts');
  const cook = path.join(root, 'skills/recipe-cook/scripts');
  await Promise.all([scripts, cook, artifacts, path.join(task, 'inputs')].map((dir) => mkdir(dir, { recursive: true })));
  for (const name of ['finalize-qa.mjs', 'reselect-qa.mjs']) await copyFile(new URL(name, import.meta.url), path.join(scripts, name));
  await copyFile(new URL('../../recipe-cook/scripts/verify-harness.mjs', import.meta.url), path.join(cook, 'verify-harness.mjs'));
  // Only external harness IO is doubled. The real CLI, scope guards and selection writer run.
  await writeFile(path.join(cook, 'resolve-harness'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const provider = path.join(root, 'provider');
  await mkdir(provider);
  await writeFile(path.join(provider, 'package.json'), json({ type: 'module' }));
  const modules = {
    'dist/engine/core/index.js': `import { createHash } from 'node:crypto';
      export const RECIPE_SUITE_SCOPE_SCHEMA_URL = 'https://example.test/suite';
      export const validateRecipeArtifactPackage = ({ summary, trace }) => Array.isArray(trace) && summary.recipeRunId ? { status: 'valid', findings: [] } : { status: 'invalid', findings: ['incomplete'] };
      export const normalizeRecipeRef = ref => ref;
      export const digestRecipeDocument = value => 'sha256:' + createHash('sha256').update(JSON.stringify(value)).digest('hex');`,
    'dist/engine/runner/index.js': `import { readFile, writeFile } from 'node:fs/promises'; import path from 'node:path';
      export const freezeRecipeSuiteScope = scope => { if (!scope.cases.length || scope.cases.some(({ id }) => !id)) throw new Error('recipe_suite.invalid_cases'); return { scope }; };
      // The harness rule in short: a call proves only through an assertion that ran inside it.
      export function collectProofNodes(recipe, documents, prefix = '', nodes = new Map()) {
        for (const [id, node] of Object.entries(recipe.workflow.nodes)) {
          nodes.set(prefix + id, node);
          if (node.action === 'call') collectProofNodes(documents.get(node.ref), documents, prefix + id + '/', nodes);
        }
        return nodes;
      }
      export function executedProofIndex(id, nodes, entries) {
        const index = entries.findLastIndex(entry => entry.nodeId === id);
        const entry = entries[index];
        if (!entry || (!entry.ok && entry.cause_class !== 'subject')) return null;
        if (nodes.get(id).action !== 'call') return nodes.get(id).action === 'assert_output' ? index : null;
        return [...nodes.keys()].some(key => key.startsWith(id + '/') && executedProofIndex(key, nodes, entries) !== null) ? index : null;
      }
      export async function finalizeRecipeSuite({ scope, resolutions, outputDir }) {
        const rows = [];
        for (const row of resolutions) {
          if (row.kind === 'not_executed') { rows.push(row); continue; }
          const summary_path = row.id + '.summary.json';
          await writeFile(path.join(outputDir, summary_path), await readFile(row.result.summaryPath));
          rows.push({ id: row.id, kind: 'verdict', status: row.result.status, summary_path });
        }
        await writeFile(path.join(outputDir, 'suite-result.json'), JSON.stringify({ resolutions: rows }));
      }`,
    'dist/engine/cli/harness/index.js': `import assert from 'node:assert/strict';
      export function validateRuntimeProof({ summary }) { assert.equal(summary.status, 'pass', 'Package failed'); }`,
  };
  for (const [relative, source] of Object.entries(modules)) {
    const file = path.join(provider, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, source);
  }
  const input = { runId: 'recorded-run', profile: { id: 'qa' }, inputs: { target: 'pinned' } };
  const source = { baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40), cases: ['visible', 'conformance'] };
  await writeFile(path.join(task, 'inputs/qa.json'), json(input));
  await writeFile(path.join(artifacts, 'qa-scope.json'), json(source));
  await writeFile(path.join(artifacts, 'harness-provenance.json'), json({ source: { packageRoot: provider } }));
  for (const [name, status] of [['earlier', 'pass'], ['corrected', 'pass'], ['later', 'pass'], ['conformance', 'pass'], ['failed', 'fail']]) {
    const dir = path.join(artifacts, name);
    await mkdir(dir);
    for (const [file, value] of Object.entries({
      'recipe.json': { name }, 'summary.json': { status, recipeRunId: name }, 'trace.json': [],
      'artifact-manifest.json': { artifacts: [] }, 'recipe-resolution.json': { dependencies: [] },
    })) await writeFile(path.join(dir, file), json(value));
  }
  const initial = { packages: { visible: 'earlier', conformance: 'conformance' }, smoke: { caseId: 'visible', proofTarget: 'rows' } };
  const corrected = { ...initial, packages: { ...initial.packages, visible: 'corrected' } };
  const { finalizeQa } = await import(pathToFileURL(path.join(scripts, 'finalize-qa.mjs')).href);
  const invokeCli = async (index, ...flags) => {
    const indexPath = path.join(root, 'requested-index.json');
    await writeFile(indexPath, json(index));
    return spawnSync(process.execPath, [path.join(scripts, 'finalize-qa.mjs'), '--task', task, '--index', indexPath, ...flags], { encoding: 'utf8' });
  };
  await finalizeQa(task, initial);
  const select = (index) => reselectQa(task, index, finalizeQa);
  const selected = () => readFile(path.join(artifacts, 'qa-result.json'), 'utf8');
  return { root, scripts, task, artifacts, input, source, initial, corrected, invokeCli, selected, select, finalizeQa };
}

const baseline = await setup();
test.after(() => rm(baseline.root, { recursive: true, force: true }));
async function fixture(t) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'qa-selection-case-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const task = path.join(root, 'task');
  await cp(baseline.task, task, { recursive: true });
  const artifacts = path.join(task, 'artifacts');
  const selected = () => readFile(path.join(artifacts, 'qa-result.json'), 'utf8');
  const select = (index) => reselectQa(task, index, baseline.finalizeQa);
  const invokeCli = async (index, ...flags) => {
    const indexPath = path.join(root, 'requested-index.json');
    await writeFile(indexPath, json(index));
    return spawnSync(process.execPath, [path.join(baseline.scripts, 'finalize-qa.mjs'), '--task', task, '--index', indexPath, ...flags], { encoding: 'utf8' });
  };
  return { ...baseline, root, task, artifacts, selected, select, invokeCli };
}

test('reselection advances the same farm binding and retains every earlier registration and attempt', async (t) => {
  const f = await fixture(t);
  const oldResult = await f.selected();
  const oldProof = await readFile(path.join(f.artifacts, 'qa-proof.json'), 'utf8');
  const oldSuite = await readFile(path.join(f.artifacts, 'qa-suite/suite-result.json'), 'utf8');
  const oldPackage = await readFile(path.join(f.artifacts, 'earlier/summary.json'), 'utf8');
  const selected = await f.invokeCli(f.corrected, '--reselect');
  assert.equal(selected.status, 0, selected.stderr);
  const current = JSON.parse(await f.selected());
  assert.deepEqual(current.packages, f.corrected.packages);
  assert.equal(current.runId, f.input.runId);
  assert.deepEqual(current.qa, { profile: f.input.profile, inputs: f.input.inputs });
  assert.deepEqual(current.source, JSON.parse(oldResult).source);
  assert.deepEqual(current.scope, JSON.parse(oldResult).scope);
  assert.equal(await readFile(path.join(f.artifacts, 'qa-proof.json'), 'utf8'), oldProof);
  assert.equal(await readFile(path.join(f.artifacts, 'qa-suite/suite-result.json'), 'utf8'), oldSuite);
  assert.equal(await readFile(path.join(f.artifacts, 'earlier/summary.json'), 'utf8'), oldPackage);
  const revisionDir = path.dirname(selected.stdout.trim());
  const receipt = JSON.parse(await readFile(path.join(revisionDir, 'reselection.json'), 'utf8'));
  assert.equal(await readFile(path.join(f.artifacts, receipt.previous.path), 'utf8'), oldResult);
  assert.equal(await readFile(path.join(f.artifacts, receipt.selected.path), 'utf8'), await f.selected());
  const summary = JSON.parse(await readFile(path.join(f.artifacts, current.suitePath, 'visible.summary.json'), 'utf8'));
  assert.equal(summary.recipeRunId, 'corrected');
});

test('a later reselection keeps the previous successor and its lineage', async (t) => {
  const f = await fixture(t);
  const revisionDir = path.dirname(await f.select(f.corrected));
  const secondResult = await f.selected();
  const later = await f.select({ ...f.corrected, packages: { ...f.corrected.packages, visible: 'later' } });
  const laterReceipt = JSON.parse(await readFile(path.join(path.dirname(later), 'reselection.json'), 'utf8'));
  assert.equal(await readFile(path.join(f.artifacts, laterReceipt.previous.path), 'utf8'), secondResult);
  assert.equal(await readFile(path.join(revisionDir, 'qa-result.json'), 'utf8'), secondResult);
});

test('normal finalization remains write-once and check-only cannot advance a frozen binding', async (t) => {
  const f = await fixture(t);
  const before = await f.selected();
  await assert.rejects(f.finalizeQa(f.task, f.corrected), /QA result already exists/);
  assert.equal((await f.finalizeQa(f.task, f.corrected, undefined, true)).status, 'pass');
  assert.notEqual((await f.invokeCli(f.corrected, '--reselect', '--check-only')).status, 0);
  assert.notEqual((await f.invokeCli(f.corrected, '--reselect', '--suite', 'qa-suite')).status, 0);
  assert.equal(await f.selected(), before);
});

test('retained tasks use the installed pin verifier before loading their locked runtime', async (t) => {
  const f = await fixture(t);
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite']) {
    await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  }
  const receipt = path.join(f.artifacts, 'harness-provenance.json');
  const lock = JSON.parse(await readFile(receipt, 'utf8'));
  await writeFile(receipt, json({ ...lock, source: { ...lock.source, kind: 'task-retained' } }));
  // Cook deliberately refuses this format. Only the installed SDK can verify its authority.
  const cook = path.join(f.root, 'skills/recipe-cook/scripts');
  await mkdir(cook, { recursive: true });
  await writeFile(path.join(cook, 'resolve-harness'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  await copyFile(new URL('../../recipe-cook/scripts/verify-harness.mjs', import.meta.url), path.join(cook, 'verify-harness.mjs'));
  const scripts = path.join(f.root, 'skills/recipe-qa/scripts');
  await cp(baseline.scripts, scripts, { recursive: true });
  const trusted = path.join(f.root, 'installed');
  await mkdir(path.join(trusted, 'dist/engine/cli/harness'), { recursive: true });
  await writeFile(path.join(trusted, 'package.json'), json({ name: '@metamask/experimental-metamask-harness', type: 'module' }));
  await writeFile(path.join(trusted, 'dist/engine/cli/harness/index.js'), `import { readFileSync, writeFileSync } from 'node:fs';
    import path from 'node:path';
    export function verifySelectedTask(task) {
      if (process.env.REJECT_TEST_PIN) throw new Error('TASK_INPUT_CHANGED');
      writeFileSync(path.join(task, 'verified'), 'yes');
      return JSON.parse(readFileSync(path.join(task, 'artifacts/harness-provenance.json')));
    }`);
  const index = path.join(f.root, 'index.json');
  await writeFile(index, json(f.initial));
  const invoke = (extra = {}) => spawnSync(process.execPath, [
    path.join(scripts, 'finalize-qa.mjs'), '--task', f.task, '--index', index,
  ], { encoding: 'utf8', env: { ...process.env, MM_HARNESS_PACKAGE_ROOT: trusted, ...extra } });
  const before = await readFile(receipt, 'utf8');
  const rejected = invoke({ REJECT_TEST_PIN: '1' });
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /TASK_INPUT_CHANGED/);
  await assert.rejects(readFile(path.join(f.artifacts, 'qa-proof.json')), { code: 'ENOENT' });
  await assert.rejects(readFile(path.join(f.artifacts, 'qa-result.json')), { code: 'ENOENT' });
  const accepted = invoke();
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(await readFile(path.join(f.task, 'verified'), 'utf8'), 'yes');
  assert.equal(JSON.parse(await readFile(path.join(f.artifacts, 'qa-result.json'))).runId, f.input.runId);
  assert.deepEqual(JSON.parse(await readFile(path.join(f.artifacts, 'qa-proof.json'))).packages, f.initial.packages);
  assert.equal(await readFile(receipt, 'utf8'), before);
});

test('retained CLI pin resolves standalone engine modules from verified retained provider or installed harness', async (t) => {
  const f = await fixture(t);
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite']) {
    await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  }
  const cook = path.join(f.root, 'skills/recipe-cook/scripts');
  await mkdir(cook, { recursive: true });
  await writeFile(path.join(cook, 'resolve-harness'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  await copyFile(new URL('../../recipe-cook/scripts/verify-harness.mjs', import.meta.url), path.join(cook, 'verify-harness.mjs'));
  const scripts = path.join(f.root, 'skills/recipe-qa/scripts');
  await cp(baseline.scripts, scripts, { recursive: true });

  // Hosted task pin: lock.source.packageRoot is a CLI package with no dist/engine/.
  const cliPin = path.join(f.root, 'pin/cli/packages/cli');
  const legacyRetainedProvider = path.join(f.root, 'pin/inputs/1/metamask-harness');
  const originalProvider = path.join(f.root, 'provider-install/0.100.0');
  await mkdir(cliPin, { recursive: true });
  await mkdir(legacyRetainedProvider, { recursive: true });
  await writeFile(path.join(cliPin, 'package.json'), json({ name: '@example/task-cli', version: '0.3.0', type: 'module' }));
  await writeFile(path.join(legacyRetainedProvider, 'package.json'), json({ name: '@deeeed/metamask-harness', version: '0.100.0', type: 'module' }));

  // Installed standalone harness provides verifySelectedTask + full dist/engine/*.
  const installed = path.join(f.root, 'installed-standalone');
  await cp(path.join(baseline.root, 'provider'), installed, { recursive: true });
  await writeFile(path.join(installed, 'package.json'), json({ name: '@deeeed/metamask-harness', version: '0.101.0', type: 'module' }));
  await writeFile(path.join(installed, 'dist/engine/cli/harness/index.js'), `import assert from 'node:assert/strict';
    import { readFileSync } from 'node:fs';
    import path from 'node:path';
    export function verifySelectedTask(task) {
      return JSON.parse(readFileSync(path.join(task, 'artifacts/harness-provenance.json'), 'utf8'));
    }
    export function validateRuntimeProof({ summary }) { assert.equal(summary.status, 'pass', 'Package failed'); }`);

  await writeFile(path.join(f.task, 'inputs/recipe-binding.json'), json({ provider: { root: originalProvider } }));
  await writeFile(path.join(f.artifacts, 'harness-provenance.json'), json({
    package: { name: '@example/task-cli', version: '0.3.0' },
    source: { kind: 'task-retained', packageRoot: cliPin },
    retainedInputs: [{ source: originalProvider, path: legacyRetainedProvider }],
  }));

  const index = path.join(f.root, 'index.json');
  await writeFile(index, json(f.initial));
  const invoke = (extra = {}) => spawnSync(process.execPath, [
    path.join(scripts, 'finalize-qa.mjs'), '--task', f.task, '--index', index,
  ], { encoding: 'utf8', env: { ...process.env, MM_HARNESS_PACKAGE_ROOT: installed, ...extra } });

  // Case 1: legacy retained provider has no dist/engine/ -> falls back to installed standalone harness.
  const fromInstalled = invoke();
  assert.equal(fromInstalled.status, 0, fromInstalled.stderr);
  assert.equal(JSON.parse(await readFile(path.join(f.artifacts, 'qa-result.json'), 'utf8')).runId, f.input.runId);
  assert.deepEqual(JSON.parse(await readFile(path.join(f.artifacts, 'qa-proof.json'), 'utf8')).packages, f.initial.packages);

  // Case 2: verified retained standalone provider has dist/engine/ -> preferred over installed harness.
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite']) {
    await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  }
  await cp(path.join(baseline.root, 'provider/dist'), path.join(legacyRetainedProvider, 'dist'), { recursive: true });
  await writeFile(path.join(legacyRetainedProvider, 'dist/engine/cli/harness/index.js'), `import assert from 'node:assert/strict';
    import { writeFileSync } from 'node:fs';
    import path from 'node:path';
    export function validateRuntimeProof({ summary }) {
      writeFileSync(path.join(${JSON.stringify(f.root)}, 'used-retained-provider'), 'yes');
      assert.equal(summary.status, 'pass', 'Package failed');
    }`);
  const fromRetained = invoke();
  assert.equal(fromRetained.status, 0, fromRetained.stderr);
  assert.equal(await readFile(path.join(f.root, 'used-retained-provider'), 'utf8'), 'yes');

  // Case 3: standalone (non-retained) task missing dist/engine/ still refuses even if MM_HARNESS_PACKAGE_ROOT is set.
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite']) {
    await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  }
  await writeFile(path.join(cook, 'resolve-harness'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await writeFile(path.join(f.artifacts, 'harness-provenance.json'), json({
    package: { name: '@deeeed/metamask-harness', version: '0.100.0' },
    source: { kind: 'global', packageRoot: cliPin },
  }));
  const rejectedStandalone = invoke();
  assert.notEqual(rejectedStandalone.status, 0);
  assert.match(rejectedStandalone.stderr, /Locked harness is missing built runner module/);
});

for (const [name, change] of [
  ['failed package', (index) => ({ ...index, packages: { ...index.packages, visible: 'failed' } })],
  ['missing case', (index) => ({ ...index, packages: { visible: 'corrected' } })],
  ['changed smoke', (index) => ({ ...index, smoke: { caseId: 'conformance', proofTarget: 'different' } })],
  ['escaped package', (index) => ({ ...index, packages: { ...index.packages, visible: '../escape' } })],
]) test(`${name} cannot replace the frozen QA selection`, async (t) => {
  const f = await fixture(t);
  const before = await f.selected();
  await assert.rejects(f.select(change(f.corrected)));
  assert.equal(await f.selected(), before);
});

test('a partial result can be reselected once its missing case passes, and never with fewer cases', async (t) => {
  const f = await fixture(t);
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite', 'qa-suite-scope.json']) await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  const partial = { packages: { visible: 'earlier' }, smoke: f.initial.smoke, notExecuted: { conformance: { reason_class: 'prerequisite_missing', detail: 'no funded account' } } };
  assert.equal((await f.invokeCli(partial, '--verdict', 'PASS WITH GAPS')).status, 0);
  await assert.rejects(f.select({ packages: { visible: 'corrected' }, smoke: f.initial.smoke }), /exactly the cases of the frozen suite/);
  await f.select(f.initial);
  const selected = JSON.parse(await f.selected());
  assert.deepEqual(selected.packages, f.initial.packages);
  assert.equal(selected.verdict, undefined, 'a full pass names no gaps');
});

test('changed source or QA input cannot replace the frozen selection', async (t) => {
  const f = await fixture(t);
  const before = await f.selected();
  await writeFile(path.join(f.artifacts, 'qa-scope.json'), json({ ...f.source, headSha: 'c'.repeat(40) }));
  await assert.rejects(f.select(f.corrected), /QA source changed/);
  await writeFile(path.join(f.artifacts, 'qa-scope.json'), json(f.source));
  await writeFile(path.join(f.task, 'inputs/qa.json'), json({ ...f.input, runId: 'another-run' }));
  await assert.rejects(f.select(f.corrected), /QA run identity changed/);
  assert.equal(await f.selected(), before);
});

test('concurrent reselection refuses and a changed binding is never overwritten', async (t) => {
  const f = await fixture(t);
  const before = await f.selected();
  let enter;
  const entered = new Promise((resolve) => { enter = resolve; });
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  const first = reselectQa(f.task, f.corrected, async (_, index, suitePath) => {
    enter();
    await released;
    return { ...JSON.parse(before), suitePath, packages: index.packages };
  });
  await entered;
  await assert.rejects(reselectQa(f.task, f.corrected, () => assert.fail('second writer ran')), { code: 'EEXIST' });
  const changed = json({ ...JSON.parse(before), packages: { visible: 'another-owner' } });
  await writeFile(path.join(f.artifacts, 'qa-result.json'), changed);
  release();
  await assert.rejects(first, /QA selection changed during reselection/);
  assert.equal(await f.selected(), changed);
});

test('a warm scope adds a compact prior QA summary to the proof and the farm result', async (t) => {
  const f = await fixture(t);
  const cold = JSON.parse(await f.selected());
  assert.equal('priorQa' in cold, false, 'a cold run has no prior QA summary');
  assert.equal('priorQa' in JSON.parse(await readFile(path.join(f.artifacts, 'qa-proof.json'), 'utf8')), false);
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite']) await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  const priorQa = { headSha: 'c'.repeat(40), baseSha: 'a'.repeat(40), runId: 'prior-run', proofDigest: `sha256:${'e'.repeat(64)}`, stagedDir: 'inputs/prior-qa',
    deltaRelation: 'fast-forward', deltaCommits: ['b'.repeat(40)], deltaFiles: [{ status: 'M', path: 'app.ts' }, { status: 'A', path: 'new.ts' }] };
  await writeFile(path.join(f.artifacts, 'qa-scope.json'), json({ ...f.source, priorQa }));
  await f.finalizeQa(f.task, f.initial);
  const proof = JSON.parse(await readFile(path.join(f.artifacts, 'qa-proof.json'), 'utf8'));
  const summary = { headSha: priorQa.headSha, proofDigest: priorQa.proofDigest, deltaRelation: 'fast-forward', deltaFileCount: 2 };
  assert.deepEqual(proof.priorQa, summary);
  const result = JSON.parse(await f.selected());
  assert.deepEqual(result.priorQa, summary);
  // Every field the farm result parser reads keeps its name and shape.
  assert.deepEqual(Object.keys(result).filter((key) => key !== 'priorQa'), Object.keys(cold));
  for (const key of ['version', 'runId', 'qa', 'source', 'suitePath', 'packages', 'smoke']) assert.deepEqual(result[key], cold[key], key);
  assert.deepEqual(Object.keys(result.scope), Object.keys(cold.scope));
  // A prior run that failed before emitting proof contributes no digest.
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite']) await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  const { proofDigest, ...unproved } = priorQa;
  await writeFile(path.join(f.artifacts, 'qa-scope.json'), json({ ...f.source, priorQa: { ...unproved, deltaRelation: 'rewritten', deltaCommits: [] } }));
  await f.finalizeQa(f.task, f.initial);
  assert.deepEqual(JSON.parse(await readFile(path.join(f.artifacts, 'qa-proof.json'), 'utf8')).priorQa, { headSha: priorQa.headSha, deltaRelation: 'rewritten', deltaFileCount: 2 });
});

test('no refused finalization lets a retry drop a case, and an unusable index freezes nothing', async (t) => {
  const f = await fixture(t);
  const clear = async () => { for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite', 'qa-suite-scope.json']) await rm(path.join(f.artifacts, name), { recursive: true, force: true }); };
  const reduced = { packages: { visible: 'earlier' }, smoke: f.initial.smoke };
  const gap = { reason_class: 'prerequisite_missing', detail: 'no funded account' };
  const refused = {
    'a gap under a passing verdict': { ...reduced, notExecuted: { conformance: gap } },
    'a gap without a valid reason': { ...reduced, notExecuted: { conformance: { reason_class: 'oversight', detail: 'x' } } },
    'a case listed twice': { ...reduced, notExecuted: { visible: gap, conformance: gap } },
    'smoke that did not run': { ...reduced, packages: { conformance: 'conformance' }, notExecuted: { visible: gap } },
  };
  await clear();
  assert.match((await f.invokeCli({ ...f.initial, smoke: { caseId: ['visible'], proofTarget: 'rows' } })).stderr, /must be a string/);
  for (const [name, index] of Object.entries(refused)) {
    await clear();
    assert.notEqual((await f.invokeCli(index)).status, 0, name);
    const smoke = name === 'smoke that did not run' ? { packages: index.packages, smoke: { caseId: 'conformance', proofTarget: 'rows' } } : reduced;
    assert.match((await f.invokeCli(smoke)).stderr, /exactly the cases of the frozen suite/, name);
  }
  assert.equal((await f.invokeCli(refused['a gap under a passing verdict'], '--verdict', 'PASS WITH GAPS')).status, 0, 'the honest verdict still follows');

  for (const unusable of [{ ...reduced, packages: {} }, { ...reduced, packages: { visible: 'earlier', '': 'conformance' } }, { ...reduced, smoke: { caseId: 'absent', proofTarget: 'rows' } }]) {
    await clear();
    assert.notEqual((await f.invokeCli(unusable)).status, 0);
    const corrected = await f.invokeCli(f.initial);
    assert.equal(corrected.status, 0, corrected.stderr);
  }

  // A run that froze its cases before the task-level list existed keeps them.
  await rm(path.join(f.artifacts, 'qa-suite-scope.json'));
  for (const name of ['qa-proof.json', 'qa-result.json']) await rm(path.join(f.artifacts, name));
  for (const suite of [[], ['--suite', 'retry']]) {
    assert.match((await f.invokeCli(reduced, ...suite)).stderr, /exactly the cases of the frozen suite/);
    await rm(path.join(f.artifacts, 'qa-suite-scope.json'));
  }
  // An invalid empty list, which an earlier version could leave behind, holds nothing back.
  const suiteScope = path.join(f.artifacts, 'qa-suite/suite-scope.json');
  const empty = json({ ...JSON.parse(await readFile(suiteScope, 'utf8')), cases: [] });
  for (const [content, ...suite] of [[empty, '--suite', 'retry'], [empty], ['', '--suite', 'again'], ['']]) {
    for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite', 'qa-suite-scope.json', 'retry', 'again']) await rm(path.join(f.artifacts, name), { recursive: true, force: true });
    await mkdir(path.dirname(suiteScope));
    await writeFile(suiteScope, content);
    const recovered = await f.invokeCli(f.initial, ...suite);
    assert.equal(recovered.status, 0, recovered.stderr);
  }
  // Also once another suite directory has frozen the task's list.
  for (const name of ['qa-proof.json', 'qa-result.json']) await rm(path.join(f.artifacts, name));
  await writeFile(suiteScope, empty);
  const reused = await f.invokeCli(f.initial);
  assert.equal(reused.status, 0, reused.stderr);
});

test('a suite directory cannot take the place of the frozen case list', async (t) => {
  const f = await fixture(t);
  for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite', 'qa-suite-scope.json']) await rm(path.join(f.artifacts, name), { recursive: true, force: true });
  for (const suite of ['qa-suite-scope.json', 'QA-suite-scope.json', 'qa-suite-scope.json/nested']) {
    assert.match((await f.invokeCli(f.initial, '--suite', suite)).stderr, /--suite cannot be/, suite);
  }
  for (const suite of ['./qa-suite-scope.json', '../artifacts/qa-suite-scope.json', '../outside']) {
    assert.match((await f.invokeCli(f.initial, '--suite', suite)).stderr, /must stay inside the task/, suite);
  }
  await assert.rejects(readdir(path.join(f.task, 'outside')), { code: 'ENOENT' });
  // Only regular files are earlier case lists.
  await writeFile(path.join(f.root, 'notes.txt'), 'not json');
  await mkdir(path.join(f.artifacts, 'linked'));
  await symlink(path.join(f.root, 'notes.txt'), path.join(f.artifacts, 'linked/suite-scope.json'));
  assert.equal((await f.invokeCli(f.initial)).status, 0);
});

test('a failing or partial QA run seals its own verdict, and only when it is declared', async (t) => {
  const f = await fixture(t);
  const clear = async () => { for (const name of ['qa-proof.json', 'qa-result.json', 'qa-suite', 'qa-suite-scope.json', 'retry']) await rm(path.join(f.artifacts, name), { recursive: true, force: true }); };
  const proof = async () => JSON.parse(await readFile(path.join(f.artifacts, 'qa-proof.json'), 'utf8'));
  await writeFile(path.join(f.artifacts, 'failed/recipe.json'), json({ name: 'failed', proofTargets: [{ id: 'rows' }], workflow: { nodes: { rows: { action: 'assert_output', proves: ['rows'] } } } }));
  await writeFile(path.join(f.artifacts, 'failed/trace.json'), json([{ nodeId: 'setup', ok: true }, { nodeId: 'rows', ok: false, cause_class: 'subject' }]));
  const failing = { ...f.initial, packages: { ...f.initial.packages, conformance: 'failed' } };
  await clear();

  const undeclared = await f.invokeCli(failing);
  assert.notEqual(undeclared.status, 0);
  assert.match(undeclared.stderr, /seal the failure with --verdict FAIL/);
  assert.notEqual((await f.invokeCli(failing, '--verdict', 'PASS WITH GAPS')).status, 0, 'a failure is not a gap');
  await assert.rejects(proof(), { code: 'ENOENT' });

  // A refused attempt freezes its cases: the honest verdict can follow, dropping the failure cannot.
  const dropped = await f.invokeCli({ ...failing, packages: { visible: 'earlier' } });
  assert.match(dropped.stderr, /exactly the cases of the frozen suite/);
  const elsewhere = await f.invokeCli({ ...failing, packages: { visible: 'earlier' } }, '--suite', 'retry');
  assert.match(elsewhere.stderr, /exactly the cases of the frozen suite/, 'another suite directory does not start over');
  await assert.rejects(proof(), { code: 'ENOENT' });
  const sealed = await f.invokeCli(failing, '--verdict', 'FAIL');
  assert.equal(sealed.status, 0, sealed.stderr);
  assert.doesNotMatch(sealed.stdout, /no-change/, 'a dispatched task keeps its own completion gate');
  assert.deepEqual([(await proof()).verdict, (await proof()).failed], ['FAIL', ['conformance']]);
  const suite = JSON.parse(await readFile(path.join(f.artifacts, 'qa-suite/suite-result.json'), 'utf8'));
  assert.equal(suite.resolutions.find(({ id }) => id === 'conformance').status, 'fail');

  // The smoke case may be the failure. In a direct run the finalizer prints the closing command.
  await clear();
  await rm(path.join(f.task, 'inputs/qa.json'));
  // The early gate accepts it only as a declared failure, and seals nothing.
  const smokeOnly = { packages: { visible: 'failed' }, smoke: f.initial.smoke };
  assert.notEqual((await f.invokeCli(smokeOnly, '--check-only')).status, 0);
  assert.match((await f.invokeCli(smokeOnly, '--check-only', '--verdict', 'PASS WITH GAPS')).stderr, /--check-only accepts only FAIL/);
  const gate = await f.invokeCli(smokeOnly, '--check-only', '--verdict', 'FAIL');
  assert.equal(gate.status, 0, gate.stderr);
  assert.equal(JSON.parse(gate.stdout).status, 'fail');
  for (const name of ['qa-suite-scope.json', 'qa-suite/suite-scope.json']) await assert.rejects(readFile(path.join(f.artifacts, name)), { code: 'ENOENT' });
  // An assertion that ran before an unknown end is no failure either.
  await writeFile(path.join(f.artifacts, 'failed/summary.json'), json({ status: 'unknown', recipeRunId: 'failed' }));
  assert.match((await f.invokeCli(smokeOnly, '--check-only', '--verdict', 'FAIL')).stderr, /ended unknown, neither pass nor fail/);
  await writeFile(path.join(f.artifacts, 'failed/summary.json'), json({ status: 'fail', recipeRunId: 'failed' }));
  const smoke = await f.invokeCli({ ...f.initial, packages: { ...f.initial.packages, visible: 'failed' } }, '--verdict', 'FAIL');
  assert.equal(smoke.status, 0, smoke.stderr);
  assert.match(smoke.stdout, /Never use `mark complete`/);
  assert.match(smoke.stdout, /mark no-change --mark-last --reason "QA FAIL: /);

  await clear();
  const partial = { packages: { visible: 'earlier' }, smoke: f.initial.smoke, notExecuted: { conformance: { reason_class: 'prerequisite_missing', detail: 'no funded account' } } };
  assert.notEqual((await f.invokeCli(partial)).status, 0, 'a passing verdict needs every case');
  assert.equal((await f.invokeCli(partial, '--verdict', 'PASS WITH GAPS')).status, 0);
  assert.deepEqual([(await proof()).verdict, (await proof()).notExecuted], ['PASS WITH GAPS', partial.notExecuted]);

  await clear();
  const noSmoke = { ...partial, packages: { conformance: 'conformance' }, notExecuted: { visible: partial.notExecuted.conformance } };
  assert.notEqual((await f.invokeCli(noSmoke, '--verdict', 'FAIL')).status, 0, 'smoke that never ran is BLOCKED');
  const smokeFailed = { ...f.initial, packages: { ...f.initial.packages, visible: 'failed' } };
  for (const trace of [[{ nodeId: 'setup', ok: false, cause_class: 'environment' }], [{ nodeId: 'rows', ok: false, cause_class: 'harness' }]]) {
    await writeFile(path.join(f.artifacts, 'failed/trace.json'), json(trace));
    await clear();
    assert.match((await f.invokeCli(smokeFailed, '--verdict', 'FAIL')).stderr, /BLOCKED, not FAIL/);
  }
  // An assertion that passed before something else broke is no product failure.
  await writeFile(path.join(f.artifacts, 'failed/trace.json'), json([{ nodeId: 'rows', ok: true }, { nodeId: 'close', ok: false, cause_class: 'environment' }]));
  await clear();
  assert.match((await f.invokeCli(smokeFailed, '--verdict', 'FAIL')).stderr, /No assertion of the smoke case failed.*BLOCKED, not FAIL/);
  // Setup that passed inside a proving call is not its assertion.
  const called = { workflow: { nodes: { setup: { action: 'command' }, tap: { action: 'ui.press' }, check: { action: 'assert_output' } } } };
  await writeFile(path.join(f.artifacts, 'failed/recipe.json'), json({ proofTargets: [{ id: 'rows' }], workflow: { nodes: { flow: { action: 'call', ref: 'shared', proves: ['rows'] } } } }));
  await writeFile(path.join(f.artifacts, 'failed/called.json'), json(called));
  await writeFile(path.join(f.artifacts, 'failed/recipe-resolution.json'), json({ dependencies: [{ ref: 'shared', digest: 'd1', artifact: 'called.json' }] }));
  const flow = (last) => json([{ nodeId: 'flow/setup', ok: true }, last, { nodeId: 'flow', ok: false, cause_class: 'subject' }]);
  await writeFile(path.join(f.artifacts, 'failed/trace.json'), flow({ nodeId: 'flow/tap', ok: false, cause_class: 'environment' }));
  assert.match((await f.invokeCli(smokeFailed, '--verdict', 'FAIL')).stderr, /BLOCKED, not FAIL/);
  await writeFile(path.join(f.artifacts, 'failed/trace.json'), json([{ nodeId: 'flow/check', ok: true }, { nodeId: 'flow/tap', ok: false, cause_class: 'environment' }, { nodeId: 'flow', ok: false, cause_class: 'subject' }]));
  assert.match((await f.invokeCli(smokeFailed, '--verdict', 'FAIL')).stderr, /No assertion of the smoke case failed/);
  await writeFile(path.join(f.artifacts, 'failed/trace.json'), flow({ nodeId: 'flow/check', ok: false, cause_class: 'subject' }));
  assert.equal((await f.invokeCli(smokeFailed, '--verdict', 'FAIL')).status, 0);
  await clear();
  const oversight = { ...partial, notExecuted: { conformance: { reason_class: 'oversight', detail: 'forgot' } } };
  assert.match((await f.invokeCli(oversight, '--verdict', 'FAIL')).stderr, /needs reason_class/);
  await writeFile(path.join(f.artifacts, 'conformance/summary.json'), json({ status: 'unknown', recipeRunId: 'conformance' }));
  assert.notEqual((await f.invokeCli(f.initial, '--verdict', 'PASS WITH GAPS')).status, 0, 'every executed case must pass');
  await writeFile(path.join(f.artifacts, 'conformance/summary.json'), json({ status: 'pass', recipeRunId: 'conformance' }));
  await writeFile(path.join(f.artifacts, 'failed/trace.json'), json({}));
  assert.notEqual((await f.invokeCli(failing, '--verdict', 'FAIL')).status, 0, 'a failed case still needs a valid package');
  await assert.rejects(proof(), { code: 'ENOENT' });

  await f.finalizeQa(f.task, f.initial);
  assert.equal('verdict' in await proof(), false, 'a passing proof keeps its shape');
});
