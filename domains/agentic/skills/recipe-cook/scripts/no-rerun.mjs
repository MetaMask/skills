#!/usr/bin/env node
// Completion refuses proof captured with uncommitted changes unless artifacts/no-rerun.md says why
// it still holds. Writes that note only when no source file changed since the selected attempt began.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
let started;
try {
  const json = (...parts) => JSON.parse(readFileSync(path.join(artifacts, ...parts), 'utf8'));
  attempt = json('latest-valid-recipe-run.json').relativeArtifactRoot;
  product = json(attempt, 'product-provenance.json');
  const trace = json(attempt, 'trace.json');
  started = Math.min(...(Array.isArray(trace) ? trace : trace.entries).map((entry) => Date.parse(entry.startedAt)));
} catch (error) {
  rerun(`the selected attempt cannot be read (${error.message})`);
}
if (!Number.isFinite(started)) rerun('the selected attempt records no start time');

const head = git('rev-parse', 'HEAD').trim();
if (product.git_ref !== head) rerun(`the attempt ran at ${product.git_ref}, but HEAD is ${head}`);

// Every source file counts, not only the current diff: a change undone since the run leaves no diff.
// A directory's time shows a file removed from it. The repository root is left out, because tools
// write ignored files there.
const root = git('rev-parse', '--show-toplevel').trim();
const taskPath = path.relative(root, path.dirname(artifacts)).split(path.sep).join('/');
const files = git('-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')
  .split('\0')
  .filter((file) => file && !(taskPath && file.startsWith(`${taskPath}/`)));
const taskParents = new Set();
for (let parent = path.posix.dirname(taskPath); parent !== '.'; parent = path.posix.dirname(parent)) taskParents.add(parent);
const folders = [...new Set(files.map((file) => path.posix.dirname(file)))].filter(
  (folder) => folder !== '.' && !taskParents.has(folder),
);
const changedSince = (file) => {
  let target = path.join(root, file);
  // For a deleted file, the closest folder that still exists shows when it went.
  while (!lstatSync(target, { throwIfNoEntry: false })) target = path.dirname(target);
  const { mtimeMs, ctimeMs } = lstatSync(target);
  return Math.max(mtimeMs, ctimeMs) >= started;
};
const changed = [...files, ...folders].find(changedSince);
if (changed) rerun(`${changed} changed after the attempt started`);

writeFileSync(
  note,
  `Decision: no-rerun\nReason: ${attempt} ran at ${head} and no source file has changed since it started at ${new Date(started).toISOString()}${product.dirty === false ? '' : '; the change is uncommitted'}.\n`,
);
console.log(`RECORDED: artifacts/no-rerun.md\n${readFileSync(note, 'utf8').trimEnd()}`);
