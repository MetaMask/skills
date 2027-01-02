import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { stagePriorQa } from './stage-prior-qa.mjs';

const script = fileURLToPath(new URL('./stage-prior-qa.mjs', import.meta.url));
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const HEAD = 'b'.repeat(40);
const BASE = 'a'.repeat(40);

async function write(file, content, mode) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, mode ? { mode } : undefined);
}

async function priorTask(t) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'stage-prior-qa-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const task = path.join(root, 'prior-task');
  const artifacts = path.join(task, 'artifacts');
  const proof = json({ version: 1, source: { baseSha: BASE, headSha: HEAD }, suitePath: 'qa-suite', packages: { SMOKE: 'runs/smoke', 'QA-01': 'runs/qa01' } });
  await write(path.join(task, 'inputs/qa.json'), json({ runId: 'prior-run', profile: {}, inputs: {} }));
  await write(path.join(artifacts, 'qa-scope.json'), json({ schemaVersion: 1, kind: 'range', baseSha: BASE, headSha: HEAD, files: [] }));
  await write(path.join(artifacts, 'qa-proof.json'), proof);
  await write(path.join(artifacts, 'qa-result.json'), json({ version: 1, runId: 'prior-run' }));
  await write(path.join(artifacts, 'recipe.json'), json({ workflow: {} }));
  await write(path.join(artifacts, 'recipe-coverage.md'), '| # | AC |\n');
  await write(path.join(artifacts, 'learnings.md'), '# Learnings\n');
  await write(path.join(artifacts, 'report-data.json'), json({ title: 'Prior' }));
  await write(path.join(artifacts, 'qa-suite/suite-scope.json'), json({ cases: [{ id: 'SMOKE' }, { id: 'QA-01' }, { id: 'QA-02' }, { id: 'QA-03' }] }));
  await write(path.join(artifacts, 'qa-suite/suite-result.json'), json({ resolutions: [
    { id: '__proto__', kind: 'verdict', status: 'pass' }, { id: 'SMOKE', kind: 'verdict', status: 'pass' }, { id: 'QA-01', kind: 'verdict', status: 'fail' }, { id: 'QA-02', kind: 'not_executed' },
  ] }));
  await write(path.join(artifacts, 'task-actions/manifests/custom.json'), json({ actions: ['custom'] }));
  await write(path.join(artifacts, 'task-actions/actions/custom/index.mjs'), 'export default {};\n');
  // Never staged: captures, logs, traces, credentials and anything outside the allowlist.
  await write(path.join(artifacts, 'evidence-ac1.png'), 'png');
  await write(path.join(artifacts, 'task-actions/actions/custom/capture.png'), 'png');
  await write(path.join(artifacts, 'task-actions/actions/custom/.env'), 'SECRET=1');
  await write(path.join(artifacts, 'task-actions/manifests/run.log'), 'log');
  await write(path.join(artifacts, 'task-actions/actions/secrets/config.json'), '{"apiKey":"x"}');
  await write(path.join(artifacts, 'task-actions/actions/.env/local.json'), '{"apiKey":"x"}');
  await write(path.join(artifacts, 'task-actions/actions/custom/oauth-login.mjs'), 'export default {};\n');
  await write(path.join(artifacts, 'recipe-run/trace.json'), '[]');
  await write(path.join(artifacts, 'recipe-run/video.mp4'), 'mp4');
  await write(path.join(artifacts, 'recipe-plan.stderr.log'), 'log');
  await write(path.join(task, '.env'), 'SECRET=1');
  return { root, task, artifacts, proof, out: path.join(root, 'new-task/inputs/prior-qa') };
}

async function tree(dir, prefix = '') {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await tree(path.join(dir, entry.name), relative));
    else files.push(relative);
  }
  return files.sort();
}

test('stages only the allowlisted prior QA files and writes the portable manifest', async (t) => {
  const f = await priorTask(t);
  await stagePriorQa({ from: f.task, out: f.out });
  const staged = [
    'learnings.md', 'qa-proof.json', 'qa-result.json', 'qa-scope.json', 'qa-suite/suite-result.json', 'qa-suite/suite-scope.json',
    'recipe-coverage.md', 'recipe.json', 'report-data.json', 'task-actions/actions/custom/index.mjs', 'task-actions/actions/custom/oauth-login.mjs', 'task-actions/manifests/custom.json',
  ];
  assert.deepEqual(await tree(f.out), [...staged, 'manifest.json'].sort());
  for (const file of staged) assert.equal(await readFile(path.join(f.out, file), 'utf8'), await readFile(path.join(f.artifacts, file), 'utf8'), file);
  const manifest = JSON.parse(await readFile(path.join(f.out, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest, {
    schemaVersion: 1,
    priorRunId: 'prior-run',
    priorHeadSha: HEAD,
    priorBaseSha: BASE,
    priorProofDigest: `sha256:${createHash('sha256').update(f.proof).digest('hex')}`,
    priorStatus: 'fail',
    stagedFiles: staged,
    priorCaseOutcomes: JSON.parse('{"SMOKE":"pass","QA-01":"fail","QA-02":"not_executed","QA-03":"not_executed","__proto__":"pass"}'),
  });
});

test('an exported bundle from a run that never finalized stages with null proof and run identity', async (t) => {
  const f = await priorTask(t);
  const bundle = path.join(f.root, 'bundle');
  await write(path.join(bundle, 'qa-scope.json'), await readFile(path.join(f.artifacts, 'qa-scope.json')));
  await write(path.join(bundle, 'recipe.json'), '{}\n');
  await write(path.join(bundle, 'qa-suite/suite-result.json'), json({ resolutions: [{ id: 'SMOKE', status: 'pass' }] }));
  const result = spawnSync(process.execPath, [script, '--from', bundle, '--out', f.out, '--prior-status', 'blocked'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(await readFile(path.join(f.out, 'manifest.json'), 'utf8'));
  assert.equal(manifest.priorRunId, null);
  assert.equal(manifest.priorProofDigest, null);
  assert.equal(manifest.priorStatus, 'blocked');
  assert.deepEqual(manifest.stagedFiles, ['qa-scope.json', 'qa-suite/suite-result.json', 'recipe.json']);
  assert.deepEqual(manifest.priorCaseOutcomes, { SMOKE: 'pass' });
  assert.equal(JSON.parse(result.stdout).out, path.resolve(f.out));
  // A sealed verdict outranks its cases: evidence can fail a criterion although every case passed.
  for (const [verdict, expected] of [['FAIL', 'fail'], ['PASS WITH GAPS', 'unknown'], [undefined, 'pass']]) {
    const out = path.join(f.root, `sealed-${expected}`);
    await writeFile(path.join(bundle, 'qa-proof.json'), JSON.stringify({ version: 1, verdict }));
    await stagePriorQa({ from: bundle, out });
    assert.equal(JSON.parse(await readFile(path.join(out, 'manifest.json'), 'utf8')).priorStatus, expected);
  }
  await rm(path.join(bundle, 'qa-proof.json'));
  const unfinished = path.join(f.root, 'unfinished-out');
  await rm(path.join(bundle, 'qa-suite'), { recursive: true });
  await stagePriorQa({ from: bundle, out: unfinished });
  const derived = JSON.parse(await readFile(path.join(unfinished, 'manifest.json'), 'utf8'));
  assert.equal(derived.priorStatus, 'unknown');
  assert.deepEqual(derived.priorCaseOutcomes, {});
});

test('never replaces an existing staged directory', async (t) => {
  const f = await priorTask(t);
  await write(path.join(f.out, 'manifest.json'), 'operator copy');
  await assert.rejects(stagePriorQa({ from: f.task, out: f.out }), /already exists/);
  assert.equal(await readFile(path.join(f.out, 'manifest.json'), 'utf8'), 'operator copy');
  assert.deepEqual(await tree(f.out), ['manifest.json']);
});

test('refuses symlinks, oversized files and executables without creating the output', async (t) => {
  const cases = [
    ['symlinked allowlisted file', async (f, outside) => { await rm(path.join(f.artifacts, 'recipe.json')); await symlink(outside, path.join(f.artifacts, 'recipe.json')); }, /symlink/],
    ['symlinked task-actions directory', async (f) => { await rm(path.join(f.artifacts, 'task-actions'), { recursive: true }); await symlink(path.dirname(path.dirname(f.task)), path.join(f.artifacts, 'task-actions')); }, /symlink/],
    ['symlink inside task-actions', async (f, outside) => { await symlink(outside, path.join(f.artifacts, 'task-actions/actions/linked.mjs')); }, /symlink/],
    ['symlinked artifacts root', async (f) => { await rm(f.artifacts, { recursive: true }); await symlink(path.join(f.root, 'elsewhere'), f.artifacts); }, /symlink/],
    ['oversized file', async (f) => { await writeFile(path.join(f.artifacts, 'learnings.md'), Buffer.alloc(2 * 1024 * 1024 + 1)); }, /2 MiB/],
    ['executable task action', async (f) => { await chmod(path.join(f.artifacts, 'task-actions/actions/custom/index.mjs'), 0o755); }, /executable/],
  ];
  for (const [name, mutate, error] of cases) {
    const f = await priorTask(t);
    const outside = path.join(f.root, 'outside.json');
    await write(outside, '{"secret":true}');
    await mkdir(path.join(f.root, 'elsewhere'), { recursive: true });
    await write(path.join(f.root, 'elsewhere/qa-scope.json'), await readFile(path.join(f.artifacts, 'qa-scope.json')));
    await mutate(f, outside);
    await assert.rejects(stagePriorQa({ from: f.task, out: f.out }), error, name);
    await assert.rejects(readdir(f.out), { code: 'ENOENT' }, name);
  }
});

test('requires a prior scope with exact head and base commits', async (t) => {
  const f = await priorTask(t);
  await assert.rejects(stagePriorQa({ from: path.join(f.root, 'missing'), out: f.out }), /qa-scope\.json/);
  await writeFile(path.join(f.artifacts, 'qa-scope.json'), json({ baseSha: BASE, headSha: 'main' }));
  await assert.rejects(stagePriorQa({ from: f.task, out: f.out }), /headSha/);
  await writeFile(path.join(f.artifacts, 'qa-scope.json'), json({ baseSha: 'c'.repeat(64).slice(0, 50), headSha: HEAD }));
  await assert.rejects(stagePriorQa({ from: f.task, out: f.out }), /baseSha/);
  await writeFile(path.join(f.artifacts, 'qa-scope.json'), json({ baseSha: 'c'.repeat(64), headSha: 'd'.repeat(64) }));
  await stagePriorQa({ from: f.task, out: f.out });
  assert.equal(JSON.parse(await readFile(path.join(f.out, 'manifest.json'), 'utf8')).priorHeadSha, 'd'.repeat(64));
});

test('refuses to warm-stage the checkout head it already validated unless allowed', async (t) => {
  const f = await priorTask(t);
  await assert.rejects(stagePriorQa({ from: f.task, out: f.out, currentHeadSha: HEAD }), /--resume-task-dir/);
  await assert.rejects(readdir(f.out), { code: 'ENOENT' });
  await stagePriorQa({ from: f.task, out: f.out, currentHeadSha: HEAD, allowSameHead: true });
  assert.equal(JSON.parse(await readFile(path.join(f.out, 'manifest.json'), 'utf8')).priorHeadSha, HEAD);
});

test('CLI prints usage and rejects incomplete or invalid arguments', async (t) => {
  const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--from <prior-task-or-bundle-dir> --out <new-task>\/inputs\/prior-qa/);
  assert.notEqual(spawnSync(process.execPath, [script, '--from', 'x'], { encoding: 'utf8' }).status, 0);
  const f = await priorTask(t);
  const bad = spawnSync(process.execPath, [script, '--from', f.task, '--out', f.out, '--prior-status', 'Not A Status'], { encoding: 'utf8' });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /prior-status/);
});
