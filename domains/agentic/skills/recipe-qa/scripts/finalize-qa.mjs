#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { access, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { reselectQa } from './reselect-qa.mjs';

const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
function assertRelative(relative) {
  assert(typeof relative === 'string' && relative && !path.isAbsolute(relative), 'Expected a relative path');
  assert(!relative.split(/[\\/]/).some((part) => !part || part === '..' || part === '.'), `${relative} must stay inside the task, without . or .. parts`);
}
async function contained(root, relative) {
  assertRelative(relative);
  const resolved = await realpath(path.join(root, relative));
  assert(resolved.startsWith(await realpath(root) + path.sep), 'QA evidence escapes the task');
  return resolved;
}

const ACCEPTED_HARNESS_PACKAGES = new Set(
  (process.env.HARNESS_ACCEPTED_PACKAGE_NAMES || '@metamask/metamask-harness @metamask/experimental-metamask-harness @deeeed/metamask-harness')
    .split(/\s+/)
    .filter(Boolean),
);

const ENGINE_MODULES = [
  ['runner', ['dist/engine/runner/index.js']],
  ['core', ['dist/core/index.js', 'dist/engine/core/index.js']],
  ['harness', ['dist/engine/cli/harness/index.js']],
];

async function isAcceptedHarnessPackage(root) {
  try {
    const manifest = await json(path.join(root, 'package.json'));
    return Boolean(manifest && ACCEPTED_HARNESS_PACKAGES.has(manifest.name));
  } catch {
    return false;
  }
}

async function resolveRetainedProviderRoot(task, lock) {
  if (!Array.isArray(lock.retainedInputs)) return null;
  let selected;
  try {
    selected = await json(path.join(task, 'inputs/recipe-binding.json'));
  } catch {
    return null;
  }
  const providerRoot = selected?.provider?.root;
  if (typeof providerRoot !== 'string' || !providerRoot) return null;
  const retained = lock.retainedInputs.find(
    (entry) => entry && typeof entry.source === 'string' && typeof entry.path === 'string'
      && (providerRoot === entry.source || providerRoot.startsWith(`${entry.source}${path.sep}`)),
  );
  if (!retained) return null;
  const candidate = path.join(retained.path, path.relative(retained.source, providerRoot));
  return (await isAcceptedHarnessPackage(candidate)) ? candidate : null;
}

function findBundledModule(root, bundledCandidates) {
  for (const relative of bundledCandidates) {
    const candidate = path.join(root, relative);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

async function resolveEngineRoot(task, lock) {
  const candidates = [];
  if (typeof lock.source?.packageRoot === 'string' && lock.source.packageRoot) {
    candidates.push(lock.source.packageRoot);
  }
  if (lock.source?.kind === 'task-retained') {
    const retainedProvider = await resolveRetainedProviderRoot(task, lock);
    if (retainedProvider && !candidates.includes(retainedProvider)) candidates.push(retainedProvider);
    const installed = process.env.MM_HARNESS_PACKAGE_ROOT;
    if (installed && !candidates.includes(installed) && (await isAcceptedHarnessPackage(installed))) {
      candidates.push(installed);
    }
  }
  for (const root of candidates) {
    if (ENGINE_MODULES.every(([, paths]) => findBundledModule(root, paths))) return root;
  }
  return candidates[0] ?? lock.source?.packageRoot ?? '';
}

async function importHarnessModule(root, label, bundledCandidates) {
  const candidate = root ? findBundledModule(root, bundledCandidates) : null;
  if (candidate) return import(pathToFileURL(candidate).href);
  throw new Error(`Locked harness is missing built ${label} module (${bundledCandidates.join(' or ')})`);
}

const FROZEN_CASES = 'qa-suite-scope.json';
const VERDICTS = ['PASS', 'PASS WITH GAPS', 'FAIL'];
const NOT_EXECUTED_REASONS = ['prerequisite_missing', 'needs_manual'];

/** Whether the run executed an assertion for this target, and whether any proving assertion failed, by the harness's own proof rules. */
function checkedAssertions({ runner, normalizeRecipeRef }, { recipe, trace, manifest, recipeResolution, resolvedRecipes }, target) {
  const { collectProofNodes, executedProofIndex } = runner;
  assert([collectProofNodes, executedProofIndex, normalizeRecipeRef].every((item) => typeof item === 'function'), 'The locked harness cannot check a failed smoke case; update it');
  const documents = new Map(recipeResolution.dependencies.map(({ ref, digest }) => [normalizeRecipeRef(ref), resolvedRecipes[digest]]));
  const nodes = collectProofNodes(recipe, documents);
  const entries = Array.isArray(trace) ? trace : trace.entries;
  const proofIndex = (id) => executedProofIndex(id, nodes, entries, manifest.artifacts);
  const proving = [...nodes].filter(([, node]) => node.proves?.length > 0);
  return {
    reached: proving.some(([id, node]) => node.proves.includes(target) && proofIndex(id) !== null),
    // A call can fail on its setup after its assertion passed, so only the assertions inside it count.
    failed: [...nodes].some(([id, node]) => node.action !== 'call'
      && proving.some(([owner]) => id === owner || id.startsWith(`${owner}/`))
      && proofIndex(id) !== null && entries[proofIndex(id)].ok === false),
  };
}

/** Assemble the standard suite and task index from actual retained run packages. */
export async function finalizeQa(task, index, suitePath = 'qa-suite', checkOnly = false, reselection, verdict = 'PASS') {
  assert(VERDICTS.includes(verdict), `--verdict must be one of: ${VERDICTS.join(', ')}`);
  task = await realpath(task);
  const artifacts = path.join(task, 'artifacts');
  const resultPath = path.join(artifacts, 'qa-proof.json');
  if (!checkOnly && !reselection) await assert.rejects(access(resultPath), { code: 'ENOENT' }, 'QA result already exists');
  const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const ownName = path.basename(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
  const { verifyHarness } = await import(pathToFileURL(path.join(skillRoot, ownName.replace(/recipe-qa$/, 'recipe-cook'), 'scripts/verify-harness.mjs')).href);
  const lock = await verifyHarness(task);
  const engineRoot = await resolveEngineRoot(task, lock);
  const runner = await importHarnessModule(engineRoot, 'runner', ['dist/engine/runner/index.js']);
  const { freezeRecipeSuiteScope, finalizeRecipeSuite } = runner;
  const { digestRecipeDocument, RECIPE_SUITE_SCOPE_SCHEMA_URL, validateRecipeArtifactPackage, normalizeRecipeRef } = await importHarnessModule(engineRoot, 'core', ['dist/core/index.js', 'dist/engine/core/index.js']);
  const { validateRuntimeProof } = await importHarnessModule(engineRoot, 'harness', ['dist/engine/cli/harness/index.js']);
  assert.equal(typeof validateRuntimeProof, 'function', 'The locked harness must provide portable runtime proof validation');
  const source = await json(path.join(artifacts, 'qa-scope.json'));
  assert(record(index.packages) && record(index.smoke), 'Expected packages and smoke index');
  assert(typeof index.smoke.caseId === 'string', 'smoke.caseId must be a string');
  const notExecuted = index.notExecuted ?? {};
  assert(record(notExecuted), 'notExecuted must map each case id to { reason_class, detail }');
  const caseIds = [...new Set([...Object.keys(index.packages), ...Object.keys(notExecuted)])].sort();
  assertRelative(suitePath);
  assert(suitePath.split(/[\\/]/)[0].toLowerCase() !== FROZEN_CASES, `--suite cannot be ${FROZEN_CASES}: the frozen case list is kept there`);
  const suiteDir = path.join(artifacts, suitePath);
  const suiteScopePath = path.join(suiteDir, 'suite-scope.json');
  // One frozen case list per task, whatever suite directory is named, written before any check that can
  // refuse a listed case: a retry may change the verdict or the suite, never drop a case.
  async function freezeTaskCases() {
    const frozenPath = path.join(artifacts, FROZEN_CASES);
    const read = (file) => readFile(file, 'utf8').catch((error) => { if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error; return ''; });
    let document = await read(frozenPath).then((text) => text && JSON.parse(text));
    if (!document) {
      // Earlier versions froze the cases inside each suite directory; every one of those still counts.
      const suiteId = `qa-${path.basename(task)}`;
      const earlier = [];
      for (const entry of await readdir(artifacts, { recursive: true, withFileTypes: true })) {
        if (entry.name !== 'suite-scope.json' || !entry.isFile()) continue;
        const text = await read(path.join(entry.parentPath ?? entry.path, entry.name));
        const scope = text.trim() ? JSON.parse(text) : {};
        if (scope.suite_id === suiteId) earlier.push(...scope.cases.map(({ id }) => id));
      }
      const ids = earlier.length > 0 ? [...new Set(earlier)].sort() : caseIds;
      document = { $schema: RECIPE_SUITE_SCOPE_SCHEMA_URL, suite_id: suiteId, cases: ids.map((id) => ({ id })) };
    }
    // An interrupted or refused attempt of an earlier version could leave a scope without cases here.
    const selected = await read(suiteScopePath);
    if (!selected.trim() || JSON.parse(selected).cases?.length === 0) await rm(suiteScopePath, { force: true });
    freezeRecipeSuiteScope(document);
    assert(document.cases.some(({ id }) => id === index.smoke.caseId), 'Smoke must name a case of the suite');
    await writeFile(frozenPath, JSON.stringify(document, null, 2) + '\n', { flag: 'wx' }).catch((error) => { if (error.code !== 'EEXIST') throw error; });
    return json(frozenPath);
  }
  // A smoke check validates a partial index without freezing the final suite.
  let scopeDocument;
  if (checkOnly) {
    scopeDocument = { $schema: RECIPE_SUITE_SCOPE_SCHEMA_URL, suite_id: `qa-${path.basename(task)}`, cases: Object.keys(index.packages).sort().map((id) => ({ id })) };
  } else if (reselection) {
    scopeDocument = await json(await contained(artifacts, `${reselection.previous.suitePath}/suite-scope.json`));
  } else {
    await mkdir(suiteDir, { recursive: true });
    await contained(artifacts, suitePath);
    scopeDocument = await freezeTaskCases();
  }
  const scope = freezeRecipeSuiteScope(scopeDocument);
  assert.deepEqual(caseIds, scope.scope.cases.map((item) => item.id).sort(), 'The index must name exactly the cases of the frozen suite, as packages or notExecuted');
  for (const [id, row] of Object.entries(notExecuted)) {
    assert(NOT_EXECUTED_REASONS.includes(row?.reason_class) && typeof row.detail === 'string' && row.detail.trim(), `notExecuted case ${id} needs reason_class ${NOT_EXECUTED_REASONS.join(' or ')} and a detail`);
  }
  assert(verdict !== 'PASS' || Object.keys(notExecuted).length === 0, 'Cases that did not run need --verdict "PASS WITH GAPS" or FAIL');
  assert(!Object.keys(notExecuted).some((id) => Object.hasOwn(index.packages, id)), 'A case cannot be both executed and not executed');
  assert(Object.hasOwn(index.packages, index.smoke.caseId) && index.smoke.proofTarget, 'Smoke must name a declared case and proof target');
  if (reselection) {
    assert.deepEqual(reselection.previous.source, { baseSha: source.baseSha, headSha: source.headSha }, 'QA source changed');
    assert.equal(reselection.previous.scope.path, 'qa-scope.json', 'QA scope path changed');
    assert.equal(reselection.previous.scope.digest, digestRecipeDocument(source), 'Frozen QA scope changed');
    assert.equal(reselection.previous.scope.suiteDigest, digestRecipeDocument(scope.scope), 'Frozen QA cases changed');
    assert.deepEqual(index.smoke, reselection.previous.smoke, 'QA smoke selection changed');
  }
  const resolutions = [];
  const failed = [];
  for (const [id, relative] of Object.entries(index.packages)) {
    const directory = await contained(artifacts, relative);
    const [recipe, summary, trace, manifest, recipeResolution] = await Promise.all(
      ['recipe.json', 'summary.json', 'trace.json', 'artifact-manifest.json', 'recipe-resolution.json'].map((file) => json(path.join(directory, file))),
    );
    const resolvedRecipes = {};
    const artifactPaths = ['recipe.json', 'summary.json', 'trace.json', 'artifact-manifest.json', 'recipe-resolution.json'];
    for (const dependency of recipeResolution.dependencies) {
      resolvedRecipes[dependency.digest] = await json(await contained(directory, dependency.artifact));
      artifactPaths.push(dependency.artifact);
    }
    for (const artifact of manifest.artifacts) {
      await contained(directory, artifact.path);
      artifactPaths.push(artifact.path);
    }
    const bundle = { recipe, summary, trace, manifest, recipeResolution, resolvedRecipes, artifactPaths };
    const smokeTarget = id === index.smoke.caseId ? index.smoke.proofTarget : undefined;
    if (summary.status !== 'pass' && verdict === 'FAIL') {
      // Without a pass there is no passing proof to check, but the evidence must still be a complete package.
      const checked = validateRecipeArtifactPackage(bundle);
      assert.equal(checked.status, 'valid', `QA case ${id} has an invalid package: ${JSON.stringify(checked.findings)}`);
      assert(!checkOnly || summary.status === 'fail', `QA case ${id} ended ${summary.status}, neither pass nor fail: replay it within budget, or report BLOCKED`);
      assert(!smokeTarget || recipe.proofTargets?.some((target) => target.id === smokeTarget), 'Smoke target is absent from recipe');
      if (smokeTarget) {
        const { reached, failed: productFailed } = checkedAssertions({ runner, normalizeRecipeRef }, bundle, smokeTarget);
        assert(reached, 'Smoke never reached its assertion: that is BLOCKED, not FAIL');
        assert(productFailed || summary.status !== 'fail', 'No assertion of the smoke case failed, so something else stopped it: that is BLOCKED, not FAIL');
      }
      if (summary.status === 'fail') failed.push(id);
    } else {
      assert(summary.status !== 'fail', `QA case ${id} failed: replay it within budget, or seal the failure with --verdict FAIL`);
      validateRuntimeProof(bundle, smokeTarget);
    }
    if (reselection) assert.equal(summary.status, 'pass', `QA case ${id} has no passing attempt`);
    resolutions.push({ id, kind: 'verdict', result: { status: summary.status, summaryPath: path.join(directory, 'summary.json') } });
  }
  if (checkOnly) return { status: failed.length > 0 ? 'fail' : 'pass', packages: Object.keys(index.packages), smoke: index.smoke };
  if (reselection) await mkdir(suiteDir);
  await writeFile(suiteScopePath, JSON.stringify(scope.scope, null, 2) + '\n', { flag: 'wx' }).catch((error) => { if (error.code !== 'EEXIST') throw error; });
  assert.equal(digestRecipeDocument(freezeRecipeSuiteScope(await json(suiteScopePath)).scope), digestRecipeDocument(scope.scope), 'The suite directory holds another scope');
  for (const [id, { reason_class, detail }] of Object.entries(notExecuted)) resolutions.push({ id, kind: 'not_executed', reason_class, detail });
  await finalizeRecipeSuite({ scope, resolutions, outputDir: suiteDir });
  const result = { version: 1, source: { baseSha: source.baseSha, headSha: source.headSha }, suitePath, scope: { path: 'qa-scope.json', digest: digestRecipeDocument(source), suiteDigest: digestRecipeDocument(scope.scope) }, packages: index.packages, smoke: index.smoke };
  // A passing result keeps its existing shape. Any other names its verdict, so it cannot read as a pass.
  if (verdict !== 'PASS') Object.assign(result, { verdict, failed, notExecuted });
  // A warm run names the prior head its drafts came from; every package above was still proved at this head.
  if (record(source.priorQa)) {
    result.priorQa = {
      headSha: source.priorQa.headSha,
      ...(source.priorQa.proofDigest ? { proofDigest: source.priorQa.proofDigest } : {}),
      deltaRelation: source.priorQa.deltaRelation,
      deltaFileCount: Array.isArray(source.priorQa.deltaFiles) ? source.priorQa.deltaFiles.length : 0,
    };
  }
  if (reselection) return result;
  await writeFile(resultPath, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  // A farm-dispatched task also needs the gateway's result binding: the same
  // proof, bound to the run id and the admitted profile and inputs copied
  // verbatim from inputs/qa.json. Written here so a worker never hand-authors
  // (or invents digests for) the document the gateway compares byte for byte.
  const farmInputPath = path.join(task, 'inputs', 'qa.json');
  const farmInput = await access(farmInputPath).then(() => json(farmInputPath), (error) => { if (error.code === 'ENOENT') return null; throw error; });
  if (farmInput) {
    assert(typeof farmInput.runId === 'string' && record(farmInput.profile) && record(farmInput.inputs), 'inputs/qa.json must carry runId, profile and inputs');
    const farmResultPath = path.join(artifacts, 'qa-result.json');
    await writeFile(farmResultPath, JSON.stringify({ version: 1, runId: farmInput.runId, qa: { profile: farmInput.profile, inputs: farmInput.inputs }, ...result }, null, 2) + '\n', { flag: 'wx' });
  }
  return resultPath;
}

const USAGE = 'Usage: finalize-qa --task <task-dir> --index <packages-and-smoke.json> [--suite qa-suite] [--verdict "PASS WITH GAPS"|FAIL] [--check-only | --reselect]\n--check-only accepts --verdict FAIL for a smoke case that failed its assertion.';

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  let values;
  try {
    ({ values } = parseArgs({ options: { task: { type: 'string' }, index: { type: 'string' }, suite: { type: 'string' }, verdict: { type: 'string' }, 'check-only': { type: 'boolean' }, reselect: { type: 'boolean' }, help: { type: 'boolean' } } }));
  } catch (error) {
    if (error.code !== 'ERR_PARSE_ARGS_UNKNOWN_OPTION' && error.code !== 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') throw error;
    console.error(`${error.message}\n${USAGE}`);
    process.exit(2);
  }
  if (values.help) {
    console.log(USAGE);
  } else if (!values.task || !values.index) {
    console.error(USAGE);
    process.exit(2);
  } else {
    assert(!values.reselect || (!values['check-only'] && !values.suite), '--reselect cannot be combined with --check-only or --suite');
    assert(!values.verdict || (!values.reselect && (!values['check-only'] || values.verdict === 'FAIL')), '--verdict cannot be combined with --reselect, and --check-only accepts only FAIL');
    const index = await json(values.index);
    const result = values.reselect
      ? await reselectQa(values.task, index, finalizeQa)
      : await finalizeQa(values.task, index, values.suite, values['check-only'] === true, undefined, values.verdict);
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    // `complete` would record the run as fixed or be refused. A hosted run settles this at its own gate.
    if (values.verdict && values.verdict !== 'PASS' && !values['check-only'] && !existsSync(path.join(values.task, 'inputs/qa.json'))) {
      console.log(`Sealed as ${values.verdict}. Never use \`mark complete\` for it. Once the report is written and every other step is marked, close with:\n${path.join(values.task, 'mark')} no-change --mark-last --reason "QA ${values.verdict}: <one-line cause>"`);
    }
  }
}
