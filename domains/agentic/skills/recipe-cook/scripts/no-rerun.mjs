#!/usr/bin/env node
// Completion refuses proof captured with uncommitted changes unless artifacts/no-rerun.md says why
// it still holds. Writes that note only when no source file changed since the selected attempt began.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const taskDir = process.argv[2];
if (!taskDir || !existsSync(path.join(taskDir, 'artifacts'))) {
  console.error('usage: no-rerun.mjs <task-dir containing artifacts/>');
  process.exit(2);
}
const artifacts = path.join(realpathSync(taskDir), 'artifacts');
const note = path.join(artifacts, 'no-rerun.md');
rmSync(note, { force: true }); // An earlier note must not cover a later change.

const rerun = (reason) => {
  console.error(`RERUN: ${reason}. Rerun the recipe, then run this again.`);
  process.exit(1);
};
const git = (...args) => {
  const result = spawnSync('git', ['-C', artifacts, ...args], { encoding: 'utf8', maxBuffer: 2 ** 28 });
  if (result.status !== 0) rerun(`git ${args[0]} failed, so the source cannot be checked`);
  return result.stdout;
};

const pointer = path.join(artifacts, 'latest-valid-recipe-run.json');
if (!existsSync(pointer)) {
  console.log('NO ATTEMPT: no recipe attempt is selected, so no note is needed.');
  process.exit(0);
}

let attempt;
let product;
let summary;
try {
  const json = (...parts) => JSON.parse(readFileSync(path.join(artifacts, ...parts), 'utf8'));
  attempt = json('latest-valid-recipe-run.json').relativeArtifactRoot;
  product = json(attempt, 'product-provenance.json');
  summary = json(attempt, 'summary.json');
} catch (error) {
  rerun(`the selected attempt cannot be read (${error.message})`);
}
// The summary's start precedes runner setup; the first trace entry comes later.
const started = Date.parse(summary.startedAt);
if (!Number.isFinite(started)) rerun('the selected attempt records no start time');

const root = git('rev-parse', '--show-toplevel').trim();
if (typeof summary.sourceRoot !== 'string' || typeof summary.sourceCommit !== 'string') rerun('the selected attempt does not record the checkout it ran in');
const observed = path.resolve(artifacts, attempt, summary.sourceRoot);
if (!existsSync(observed) || realpathSync(observed) !== realpathSync(root)) rerun(`the attempt ran in another checkout, ${observed}`);
const head = git('rev-parse', 'HEAD').trim();
// The gate compares both product fields, each possibly short, and the note would override either.
const matchesHead = (commit) => /^[0-9a-f]{7,64}$/iu.test(commit) && head.startsWith(commit.toLowerCase());
for (const commit of [product.git_ref, product.sourceSha, summary.sourceCommit].filter((value) => value !== undefined && value !== null)) {
  if (!matchesHead(String(commit))) rerun(`the attempt ran at ${commit}, but HEAD is ${head}`);
}

// Every source file counts, not only the current diff: a change undone since the run leaves no diff.
// Folders count too, because only a folder's time shows a file removed from it.
const taskPath = path.relative(root, path.dirname(artifacts)).split(path.sep).join('/');
const inTask = (file) => taskPath !== '' && file.startsWith(`${taskPath}/`);
const files = git('-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')
  .split('\0')
  .filter((file) => file && !inTask(file));
const parents = (file) => {
  const found = [];
  for (let folder = path.posix.dirname(file); folder !== '.'; folder = path.posix.dirname(folder)) found.push(folder);
  return found;
};
// The task's own writes move the times of the folders that hold it.
const taskParents = new Set(parents(taskPath));
// Git lists no empty folder and collapses untracked ones, so walk the tree, leaving out ignored folders.
const walked = [];
for (let level = ['']; level.length > 0; ) {
  const found = level.flatMap((folder) =>
    readdirSync(path.join(root, folder), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== '.git')
      .map((entry) => path.posix.join(folder, entry.name))
      // Another repository inside this one is not its source.
      .filter((entry) => entry !== taskPath && !existsSync(path.join(root, entry, '.git'))));
  if (found.length === 0) break;
  const check = spawnSync('git', ['-C', root, 'check-ignore', '-z', '--stdin'], { input: found.join('\0'), encoding: 'utf8', maxBuffer: 2 ** 28 });
  if (check.status !== 0 && check.status !== 1) rerun('git check-ignore failed, so the source cannot be checked');
  const ignored = new Set(check.stdout.split('\0'));
  level = found.filter((entry) => !ignored.has(entry));
  walked.push(...level);
}
const folders = ['.', ...new Set([...files.flatMap(parents), ...walked])].filter((folder) => !taskParents.has(folder));
const changedSince = (file) => {
  let target = path.join(root, file);
  // For a deleted file, the closest folder that still exists shows when it went.
  while (!lstatSync(target, { throwIfNoEntry: false })) target = path.dirname(target);
  const { mtimeMs, ctimeMs } = lstatSync(target);
  return Math.max(mtimeMs, ctimeMs) >= started;
};
const changed = [...files, ...folders].find(changedSince);
if (changed) rerun(`${changed === '.' ? 'the repository root (a file added or removed there)' : changed} changed after the attempt started`);

writeFileSync(
  note,
  `Decision: no-rerun\nReason: ${attempt} ran at ${head} and no source file has changed since it started at ${new Date(started).toISOString()}${product.dirty === false ? '' : '; the change is uncommitted'}.\n`,
);
console.log(`RECORDED: artifacts/no-rerun.md\n${readFileSync(note, 'utf8').trimEnd()}`);
