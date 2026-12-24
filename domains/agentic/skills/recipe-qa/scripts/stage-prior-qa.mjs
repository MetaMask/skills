#!/usr/bin/env node
// Copy a prior QA run's reusable, secret-free drafts into a new task. Never copies
// captures, recordings, logs, traces or credentials: those are SHA_1 evidence and
// cannot become proof for another head.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const FILES = [
  'qa-scope.json', 'qa-proof.json', 'qa-result.json', 'recipe.json', 'recipe-coverage.md', 'learnings.md', 'report-data.json',
  'qa-suite/suite-scope.json', 'qa-suite/suite-result.json',
];
const ACTION_DIRS = ['task-actions/manifests', 'task-actions/actions'];
// Task actions are source and manifests; anything else under them is skipped.
const ACTION_FILE = /\.(?:json|mjs|cjs|js|ts|md|ya?ml)$/;
// Checked on every file and directory name under task-actions.
const SECRET_NAME = /^\.env|credential|secret|^auth|token|\.(?:pem|key|p12)$/i;
const SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const STATUS = /^[a-z][a-z_-]{0,31}$/;
const SAME_HEAD = 'is the head this checkout would validate: resume that task with --resume-task-dir, or correct it with finalize-qa --reselect, instead of a warm re-run (or pass --allow-same-head)';

const missing = (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR';
async function entry(file) {
  try { return await lstat(file); } catch (error) { if (missing(error)) return null; throw error; }
}
/** Read one regular, non-symlinked, bounded file inside root; null when absent. */
async function readContained(root, relative) {
  let current = root;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    const stat = await entry(current);
    if (!stat) return null;
    if (stat.isSymbolicLink()) throw new Error(`Prior QA ${path.relative(root, current)} is a symlink; refusing to follow it`);
  }
  // O_NOFOLLOW and fstat on the opened handle: a file swapped for a symlink after lstat is still refused.
  let handle;
  try { handle = await open(current, constants.O_RDONLY | constants.O_NOFOLLOW); } catch (error) {
    if (error.code === 'ELOOP') throw new Error(`Prior QA ${relative} is a symlink; refusing to follow it`);
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error(`Prior QA ${relative} is not a regular file`);
    if (stat.size > MAX_FILE_BYTES) throw new Error(`Prior QA ${relative} exceeds the 2 MiB staging limit`);
    if (relative.startsWith('task-actions/') && stat.mode & 0o111) throw new Error(`Prior QA ${relative} is executable; task actions are staged as data`);
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}
async function walkActions(root, relative, found, skipped) {
  const directory = path.join(root, relative);
  const stat = await entry(directory);
  if (!stat) return;
  if (stat.isSymbolicLink()) throw new Error(`Prior QA ${relative} is a symlink; refusing to follow it`);
  if (!stat.isDirectory()) throw new Error(`Prior QA ${relative} is not a directory`);
  for (const child of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = `${relative}/${child.name}`;
    if (child.isSymbolicLink()) throw new Error(`Prior QA ${name} is a symlink; refusing to follow it`);
    if (SECRET_NAME.test(child.name)) skipped.push(name);
    else if (child.isDirectory()) await walkActions(root, name, found, skipped);
    else if (!ACTION_FILE.test(child.name)) skipped.push(name);
    else found.push(name);
  }
}

function outcome(status) {
  if (status === 'pass' || status === 'passed') return 'pass';
  if (status === 'fail' || status === 'failed' || status === 'error') return 'fail';
  return 'not_executed';
}
function caseOutcomes(suiteScope, suiteResult) {
  // A Map keeps any case id, `__proto__` included, as its own key.
  const outcomes = new Map();
  for (const item of Array.isArray(suiteScope?.cases) ? suiteScope.cases : []) if (typeof item?.id === 'string') outcomes.set(item.id, 'not_executed');
  for (const item of Array.isArray(suiteResult?.resolutions) ? suiteResult.resolutions : []) if (typeof item?.id === 'string') outcomes.set(item.id, outcome(item.status));
  return Object.fromEntries(outcomes);
}

export async function stagePriorQa({ from, out, priorStatus, currentHeadSha, allowSameHead = false }) {
  if (priorStatus !== undefined && !STATUS.test(priorStatus)) throw new Error('--prior-status must be a lowercase status word such as done, failed or blocked');
  let source;
  try { source = await realpath(from); } catch (error) { if (missing(error)) throw new Error(`No prior QA task or bundle with qa-scope.json at ${from}`); throw error; }
  // A task keeps its proof under artifacts/; an exported bundle is that directory itself.
  const artifactsStat = await entry(path.join(source, 'artifacts'));
  if (artifactsStat?.isSymbolicLink()) throw new Error('Prior QA artifacts directory is a symlink; refusing to follow it');
  const isTask = Boolean(artifactsStat?.isDirectory() && await entry(path.join(source, 'artifacts/qa-scope.json')));
  const root = isTask ? path.join(source, 'artifacts') : source;

  const files = new Map();
  for (const relative of FILES) {
    const bytes = await readContained(root, relative);
    if (bytes) files.set(relative, bytes);
  }
  if (!files.has('qa-scope.json')) throw new Error(`No prior QA task or bundle with qa-scope.json at ${from}`);
  const actions = [];
  const skipped = [];
  for (const relative of ACTION_DIRS) {
    if (relative === ACTION_DIRS[0] && (await entry(path.join(root, 'task-actions')))?.isSymbolicLink()) throw new Error('Prior QA task-actions is a symlink; refusing to follow it');
    await walkActions(root, relative, actions, skipped);
  }
  for (const relative of actions) files.set(relative, await readContained(root, relative));

  const parse = (relative) => files.has(relative) ? JSON.parse(files.get(relative).toString('utf8')) : null;
  const scope = parse('qa-scope.json');
  for (const key of ['headSha', 'baseSha']) if (!SHA.test(scope?.[key] ?? '')) throw new Error(`Prior qa-scope.json ${key} must be a full commit SHA`);
  if (currentHeadSha === scope.headSha && !allowSameHead) throw new Error(`Prior QA head ${scope.headSha} ${SAME_HEAD}`);

  let runId = parse('qa-result.json')?.runId;
  if (typeof runId !== 'string' && isTask) {
    const farm = await readContained(source, 'inputs/qa.json');
    runId = farm ? JSON.parse(farm.toString('utf8')).runId : undefined;
  }
  const outcomes = caseOutcomes(parse('qa-suite/suite-scope.json'), parse('qa-suite/suite-result.json'));
  const values = Object.values(outcomes);
  // A declared verdict wins: evidence can contradict a criterion although every case passed.
  const verdict = parse('qa-proof.json')?.verdict;
  const derivedStatus = verdict === 'FAIL' || values.includes('fail') ? 'fail' : verdict ? 'unknown' : files.has('qa-proof.json') && values.length && values.every((value) => value === 'pass') ? 'pass' : 'unknown';
  const stagedFiles = [...files.keys()].sort();
  const manifest = {
    schemaVersion: 1,
    priorRunId: typeof runId === 'string' && runId ? runId : null,
    priorHeadSha: scope.headSha,
    priorBaseSha: scope.baseSha,
    priorProofDigest: files.has('qa-proof.json') ? `sha256:${createHash('sha256').update(files.get('qa-proof.json')).digest('hex')}` : null,
    priorStatus: priorStatus ?? derivedStatus,
    stagedFiles,
    priorCaseOutcomes: outcomes,
  };

  const target = path.resolve(out);
  await mkdir(path.dirname(target), { recursive: true });
  try { await mkdir(target); } catch (error) { if (error.code === 'EEXIST') throw new Error(`Prior QA staging directory already exists: ${out}`); throw error; }
  try {
    for (const relative of stagedFiles) {
      await mkdir(path.dirname(path.join(target, relative)), { recursive: true });
      await writeFile(path.join(target, relative), files.get(relative), { flag: 'wx', mode: 0o644 });
    }
    await writeFile(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
  return { out: target, manifest, skipped };
}

const USAGE = 'Usage: stage-prior-qa --from <prior-task-or-bundle-dir> --out <new-task>/inputs/prior-qa [--allow-same-head] [--prior-status <done|failed|blocked|...>] [--repo <checkout>]';

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { from: { type: 'string' }, out: { type: 'string' }, 'allow-same-head': { type: 'boolean' }, 'prior-status': { type: 'string' }, repo: { type: 'string' }, help: { type: 'boolean' } } });
    if (values.help) {
      console.log(USAGE);
    } else {
      if (!values.from || !values.out) throw new Error(USAGE);
      // Refuse early when the checkout already sits at the prior head; resolve-scope enforces it again.
      let currentHeadSha;
      try { currentHeadSha = execFileSync('git', ['-C', values.repo ?? process.cwd(), 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { currentHeadSha = undefined; }
      const result = await stagePriorQa({ from: values.from, out: values.out, priorStatus: values['prior-status'], currentHeadSha, allowSameHead: values['allow-same-head'] === true });
      console.log(JSON.stringify({ out: result.out, stagedFiles: result.manifest.stagedFiles.length, skipped: result.skipped, priorHeadSha: result.manifest.priorHeadSha }));
    }
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
