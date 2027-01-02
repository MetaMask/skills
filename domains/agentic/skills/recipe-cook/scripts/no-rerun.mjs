#!/usr/bin/env node
// Completion refuses proof captured with uncommitted changes unless artifacts/no-rerun.md says why
// it still holds. Compares non-exempt source content hashes against the attempt's snapshot when
// available so byte-identical restores (e.g. after negative-control reverts) and test/doc/changelog
// edits do not force redundant recipe reruns. Exits non-zero on RERUN: so chained marks fail closed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const snapshotOnly = args.includes('--snapshot');
const positional = args.filter((arg) => arg !== '--snapshot');
const taskDir = positional[0];
if (!taskDir || positional.length > 1 || !existsSync(path.join(taskDir, 'artifacts'))) {
  console.error('usage: no-rerun.mjs <task-dir containing artifacts/> [--snapshot]');
  process.exit(2);
}

const artifacts = path.join(realpathSync(taskDir), 'artifacts');
const note = path.join(artifacts, 'no-rerun.md');
const savedSnapshotPath = path.join(artifacts, 'no-rerun-snapshot.json');
if (!snapshotOnly) {
  rmSync(note, { force: true }); // An earlier note must not cover a later change.
}

const rerun = (reason) => {
  rmSync(note, { force: true });
  console.error(`RERUN: ${reason}. Rerun the recipe, then run this again.`);
  process.exit(1);
};

const git = (...gitArgs) => {
  const result = spawnSync('git', ['-C', artifacts, ...gitArgs], { encoding: 'utf8', maxBuffer: 2 ** 28 });
  if (result.status !== 0) rerun(`git ${gitArgs[0]} failed, so the source cannot be checked`);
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
const attemptDir = path.join(artifacts, attempt);

// The summary's start precedes runner setup; the first trace entry comes later.
const started = Date.parse(summary.startedAt);
if (!Number.isFinite(started)) rerun('the selected attempt records no start time');

const root = git('rev-parse', '--show-toplevel').trim();
if (typeof summary.sourceRoot !== 'string' || typeof summary.sourceCommit !== 'string') {
  rerun('the selected attempt does not record the checkout it ran in');
}
const observed = path.resolve(attemptDir, summary.sourceRoot);
if (!existsSync(observed) || realpathSync(observed) !== realpathSync(root)) {
  rerun(`the attempt ran in another checkout, ${observed}`);
}
const head = git('rev-parse', 'HEAD').trim();
// The gate compares both product fields, each possibly short, and the note would override either.
const matchesHead = (commit) => /^[0-9a-f]{7,64}$/iu.test(commit) && head.startsWith(commit.toLowerCase());
for (const commit of [product.git_ref, product.sourceSha, summary.sourceCommit].filter((value) => value !== undefined && value !== null)) {
  if (!matchesHead(String(commit))) rerun(`the attempt ran at ${commit}, but HEAD is ${head}`);
}

const taskPath = path.relative(realpathSync(root), path.dirname(artifacts)).split(path.sep).join('/');
const inTask = (file) => taskPath !== '' && (file === taskPath || file.startsWith(`${taskPath}/`));

// Test-only, doc-only, and changelog-only paths do not change runtime product behavior.
const isExemptPath = (file) => {
  const normalized = file.replace(/\\/gu, '/');
  if (/(?:^|\/)(?:__tests__|__snapshots__|__mocks__|tests?)\//u.test(normalized)) return true;
  if (/(?:\.(?:test|spec)\.[cm]?[jt]sx?|\.snap)$/iu.test(normalized)) return true;
  if (/\.(?:md|mdx)$/iu.test(normalized)) return true;
  if (/(?:^|\/)CHANGELOG(?:\.[^/]+)?$/iu.test(normalized)) return true;
  if (/(?:^|\/)(?:docs?\/.*\.(?:rst|txt)|README(?:\.[^/]+)?|CONTRIBUTING(?:\.[^/]+)?|LICENSE(?:\.[^/]+)?)$/iu.test(normalized)) return true;
  return false;
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const readRegularFileNoFollow = (filePath) => {
  const fd = openSync(filePath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    if (!fstatSync(fd).isFile()) throw new Error(`not a regular file: ${filePath}`);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
};

const hashDiskPath = (filePath) => {
  const stat = lstatSync(filePath, { throwIfNoEntry: false });
  if (!stat) return null;
  if (stat.isSymbolicLink()) return `symlink:${sha256(readlinkSync(filePath))}`;
  if (stat.isDirectory()) return null;
  return sha256(readRegularFileNoFollow(filePath));
};

// Working-tree overlay relative to HEAD: every tracked file differing from HEAD on disk, every
// untracked non-ignored file, and every tracked file deleted from disk (excluding taskDir).
const computeCurrentOverlay = () => {
  const diffNames = git('-C', root, 'diff', '--name-only', '--no-renames', '-z', head, '--')
    .split('\0')
    .filter((file) => file && !inTask(file));
  const untrackedNames = git('-C', root, 'ls-files', '--others', '--exclude-standard', '-z')
    .split('\0')
    .filter((file) => file && !inTask(file));
  const candidates = [...new Set([...diffNames, ...untrackedNames])].sort();
  const files = {};
  const deleted = [];
  for (const rel of candidates) {
    const abs = path.join(root, rel);
    const stat = lstatSync(abs, { throwIfNoEntry: false });
    if (!stat) {
      deleted.push(rel);
      continue;
    }
    if (stat.isDirectory()) continue;
    const digest = hashDiskPath(abs);
    if (digest !== null) files[rel] = digest;
  }
  return { files, deleted };
};

const compareOverlays = (expected, current) => {
  const expectedFiles = expected.files ?? {};
  const expectedDeleted = new Set(expected.deleted ?? []);
  const currentDeleted = new Set(current.deleted);
  const allPaths = new Set([
    ...Object.keys(expectedFiles),
    ...expectedDeleted,
    ...Object.keys(current.files),
    ...currentDeleted,
  ]);
  const changedNonExempt = [];
  const changedExempt = [];
  for (const rel of [...allPaths].sort()) {
    if (inTask(rel)) continue;
    const sameDeleted = expectedDeleted.has(rel) === currentDeleted.has(rel);
    const expectedHash = expectedFiles[rel] ?? null;
    // Support both overlay snapshots (dirty/untracked files only) and full-file snapshots (including
    // clean tracked files whose content matches HEAD) by hashing clean disk files when present in snapshot.
    const currentHash =
      current.files[rel] ??
      (expectedHash !== null && !currentDeleted.has(rel) ? hashDiskPath(path.join(root, rel)) : null);
    const sameHash = expectedHash === currentHash;
    if (sameDeleted && sameHash) continue;
    if (isExemptPath(rel)) changedExempt.push(rel);
    else changedNonExempt.push(rel);
  }
  return { changedNonExempt, changedExempt };
};

// Parse `git status --porcelain=v2 -z` listing into sorted paths, matching harness provenance.
const statusPaths = (listing) => {
  const paths = new Set();
  const fields = listing.split('\0');
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (!field) continue;
    const parts = field.split(' ');
    switch (field[0]) {
      case '1':
        if (parts[2]?.startsWith('S')) return undefined;
        paths.add(parts.slice(8).join(' '));
        break;
      case '2': {
        if (parts[2]?.startsWith('S')) return undefined;
        paths.add(parts.slice(9).join(' '));
        index += 1;
        const original = fields[index];
        if (!original) return undefined;
        paths.add(original);
        break;
      }
      case 'u':
        if (parts[2]?.startsWith('S')) return undefined;
        paths.add(parts.slice(10).join(' '));
        break;
      case '?': {
        const untracked = field.slice(2);
        if (untracked.endsWith('/')) return undefined;
        paths.add(untracked);
        break;
      }
      default:
        return undefined;
    }
  }
  return [...paths].sort();
};

const statusSourceFingerprint = (recordedHead, listing) => {
  const paths = statusPaths(listing);
  if (!paths) return undefined;
  const hash = createHash('sha256');
  hash.update(`${recordedHead}\0status\0`);
  hash.update(listing);
  for (const relative of paths) {
    hash.update(`\0path\0${relative}\0`);
    const absolute = path.join(root, relative);
    const stat = lstatSync(absolute, { throwIfNoEntry: false });
    if (!stat) {
      hash.update('deleted');
      continue;
    }
    if (stat.isDirectory() || stat.isSymbolicLink()) return undefined;
    hash.update(`${stat.mode}\0`);
    hash.update(readRegularFileNoFollow(absolute));
  }
  return hash.digest('hex');
};

const readJsonIfExists = (filePath) => {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
};

const saveOverlaySnapshot = (overlay) => {
  writeFileSync(
    savedSnapshotPath,
    `${JSON.stringify({ schemaVersion: 1, attempt, head, startedAt: summary.startedAt, ...overlay }, null, 2)}\n`,
  );
};

// Normalize explicit per-file snapshot from attempt artifacts (source-snapshot.json or embedded).
const loadAttemptPerFileSnapshot = () => {
  const raw =
    readJsonIfExists(path.join(attemptDir, 'source-snapshot.json')) ??
    product.sourceSnapshot ??
    summary.sourceSnapshot ??
    (product.fileHashes ? { files: product.fileHashes } : null) ??
    (summary.fileHashes ? { files: summary.fileHashes } : null);
  if (!raw || typeof raw !== 'object') return null;
  if (raw.head && !matchesHead(String(raw.head))) return null;
  if (raw.baseCommit && !matchesHead(String(raw.baseCommit))) return null;
  const files = raw.files && typeof raw.files === 'object' ? raw.files : null;
  if (!files) return null;
  return { files, deleted: Array.isArray(raw.deleted) ? raw.deleted : [] };
};

const loadMobileSourceSnapshot = async () => {
  const provenancePath = path.join(artifacts, 'harness-provenance.json');
  const provenance = readJsonIfExists(provenancePath);
  const executable = provenance?.executable;
  if (typeof executable !== 'string' || !existsSync(executable)) return null;
  try {
    const harnessRoot = path.resolve(path.dirname(realpathSync(executable)), '..');
    const modPath = path.join(harnessRoot, 'dist/engine/cli/harness/execution-provenance.js');
    if (!existsSync(modPath)) return null;
    const mod = await import(pathToFileURL(modPath).href);
    return typeof mod.sourceSnapshot === 'function' ? mod.sourceSnapshot : null;
  } catch {
    return null;
  }
};

// Try matching against harness execution-provenance.json product.sourceFingerprint.
const verifyExecutionProvenance = async (current) => {
  const execProv = readJsonIfExists(path.join(attemptDir, 'execution-provenance.json'));
  if (!execProv || execProv.valid === false || !Array.isArray(execProv.snapshots)) return null;
  const snap =
    [...execProv.snapshots].reverse().find((entry) => entry?.phase === 'end' && entry?.product) ??
    execProv.snapshots.find((entry) => entry?.phase === 'start' && entry?.product);
  const recorded = snap?.product;
  if (!recorded || typeof recorded.sourceFingerprint !== 'string' || typeof recorded.status !== 'string') return null;
  if (typeof recorded.head !== 'string' || !matchesHead(recorded.head)) return null;
  if (recorded.status === 'not-a-git-checkout') return null;

  const listing = recorded.status
    .split('\n')
    .filter(Boolean)
    .map((line) => `${line}\0`)
    .join('');
  const recordedPaths = statusPaths(listing);
  if (!recordedPaths) return null;

  const recordedNonExempt = new Set(recordedPaths.filter((file) => !inTask(file) && !isExemptPath(file)));
  const currentNonExempt = new Set(
    [...Object.keys(current.files), ...current.deleted].filter((file) => !inTask(file) && !isExemptPath(file)),
  );
  // Any non-exempt file differing from HEAD now that was not in the recorded status is a new change.
  for (const rel of currentNonExempt) {
    if (!recordedNonExempt.has(rel)) {
      return { matched: false, reason: `${rel} changed after the attempt started` };
    }
  }

  // Mobile computes product.sourceFingerprint with its adapter's mobileProvenanceFingerprint, not
  // Git status hashing. Verify via the locked harness's sourceSnapshot when available; otherwise
  // fall through cleanly instead of rejecting an unchanged Mobile run with the wrong hash algorithm.
  if (product.adapter === 'mobile') {
    const mobileSnapshot = await loadMobileSourceSnapshot();
    if (!mobileSnapshot) return null;
    let liveMobile;
    try {
      liveMobile = mobileSnapshot(root, 'mobile', [artifacts]);
    } catch {
      return null;
    }
    if (liveMobile?.sourceFingerprint === recorded.sourceFingerprint) {
      const changedExempt = [...Object.keys(current.files), ...current.deleted]
        .filter((file) => !inTask(file) && isExemptPath(file) && !recordedPaths.includes(file))
        .sort();
      return { matched: true, changedExempt };
    }
    const hasExemptChange = [...Object.keys(current.files), ...current.deleted, ...recordedPaths].some(
      (file) => !inTask(file) && isExemptPath(file),
    );
    if (!hasExemptChange) {
      const firstNonExempt = [...recordedNonExempt][0] ?? 'Mobile source files';
      return { matched: false, reason: `${firstNonExempt} content changed after the attempt started` };
    }
    return null;
  }

  const recomputed = statusSourceFingerprint(recorded.head, listing);
  if (recomputed === recorded.sourceFingerprint) {
    const changedExempt = [...Object.keys(current.files), ...current.deleted]
      .filter((file) => !inTask(file) && isExemptPath(file) && !recordedPaths.includes(file))
      .sort();
    return { matched: true, changedExempt };
  }
  // If every recorded path is non-exempt and the fingerprint differs, a recorded file's bytes changed.
  const hasRecordedExempt = recordedPaths.some((file) => !inTask(file) && isExemptPath(file));
  if (!hasRecordedExempt && recomputed !== undefined) {
    const firstNonExempt = [...recordedNonExempt][0] ?? 'source files';
    return { matched: false, reason: `${firstNonExempt} content changed after the attempt started` };
  }
  // Fall through (e.g. an already-dirty exempt file was edited again).
  return null;
};

const loadSavedSnapshot = () => {
  const saved = readJsonIfExists(savedSnapshotPath);
  if (
    !saved ||
    saved.schemaVersion !== 1 ||
    saved.attempt !== attempt ||
    saved.head !== head ||
    saved.startedAt !== summary.startedAt ||
    !saved.files ||
    typeof saved.files !== 'object'
  ) {
    return null;
  }
  return { files: saved.files, deleted: Array.isArray(saved.deleted) ? saved.deleted : [] };
};

// Mtime/ctime fallback when no snapshot exists and the attempt ran with dirty source.
const checkMtimeFallback = (current) => {
  const deletedNonExempt = current.deleted.filter((file) => !isExemptPath(file));
  if (deletedNonExempt.length > 0) {
    return { changedNonExempt: deletedNonExempt, changedExempt: [] };
  }

  const files = git('-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter((file) => file && !inTask(file));
  const parents = (file) => {
    const found = [];
    for (let folder = path.posix.dirname(file); folder !== '.'; folder = path.posix.dirname(folder)) found.push(folder);
    return found;
  };
  const taskParents = new Set(parents(taskPath));
  const walked = [];
  for (let level = ['']; level.length > 0; ) {
    const found = level.flatMap((folder) =>
      readdirSync(path.join(root, folder), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== '.git')
        .map((entry) => path.posix.join(folder, entry.name))
        .filter((entry) => entry !== taskPath && !existsSync(path.join(root, entry, '.git'))),
    );
    if (found.length === 0) break;
    const check = spawnSync('git', ['-C', root, 'check-ignore', '-z', '--stdin'], {
      input: found.join('\0'),
      encoding: 'utf8',
      maxBuffer: 2 ** 28,
    });
    if (check.status !== 0 && check.status !== 1) rerun('git check-ignore failed, so the source cannot be checked');
    const ignored = new Set(check.stdout.split('\0'));
    level = found.filter((entry) => !ignored.has(entry));
    walked.push(...level);
  }
  const folders = ['.', ...new Set([...files.flatMap(parents), ...walked])].filter((folder) => !taskParents.has(folder));
  const changedSince = (file) => {
    let target = path.join(root, file);
    while (!lstatSync(target, { throwIfNoEntry: false })) target = path.dirname(target);
    const { mtimeMs, ctimeMs } = lstatSync(target);
    return Math.max(mtimeMs, ctimeMs) >= started;
  };

  const changedExempt = [];
  const changedNonExempt = [];
  for (const file of files) {
    if (!changedSince(file)) continue;
    if (isExemptPath(file)) changedExempt.push(file);
    else changedNonExempt.push(file);
  }
  if (changedNonExempt.length > 0) return { changedNonExempt, changedExempt };

  // Folders catch deleted untracked files when no snapshot exists. Only skip a folder whose own
  // path is an exempt test/doc folder or that contains no non-exempt files; never let an exempt
  // edit in a mixed folder (such as `.` or `src/`) mask a deleted untracked source/config file.
  const nonExemptFolders = new Set(
    files.filter((file) => !isExemptPath(file)).flatMap((file) => ['.', ...parents(file)]),
  );
  const changedFolder = folders.find((folder) => {
    if (!changedSince(folder)) return false;
    if (folder !== '.' && !nonExemptFolders.has(folder) && isExemptPath(`${folder}/placeholder`)) {
      return false;
    }
    return true;
  });
  if (changedFolder) {
    changedNonExempt.push(
      changedFolder === '.' ? 'the repository root (a file added or removed there)' : changedFolder,
    );
  }
  return { changedNonExempt, changedExempt };
};

const current = computeCurrentOverlay();
let changedExempt = [];
let shouldSaveSnapshot = false;

const attemptSnapshot = loadAttemptPerFileSnapshot();
if (attemptSnapshot) {
  const diff = compareOverlays(attemptSnapshot, current);
  if (diff.changedNonExempt.length > 0) {
    rerun(`${diff.changedNonExempt[0]} changed after the attempt started`);
  }
  changedExempt = diff.changedExempt;
} else {
  const savedSnapshot = loadSavedSnapshot();
  if (savedSnapshot) {
    const diff = compareOverlays(savedSnapshot, current);
    if (diff.changedNonExempt.length > 0) {
      rerun(`${diff.changedNonExempt[0]} changed after the attempt started`);
    }
    changedExempt = diff.changedExempt;
  } else {
    const execResult = await verifyExecutionProvenance(current);
    if (execResult) {
      if (!execResult.matched) rerun(execResult.reason);
      changedExempt = execResult.changedExempt;
      shouldSaveSnapshot = true;
    } else if (product.dirty === false && summary.sourceDirty !== true) {
      const diff = compareOverlays({ files: {}, deleted: [] }, current);
      if (diff.changedNonExempt.length > 0) {
        rerun(`${diff.changedNonExempt[0]} changed after the attempt started`);
      }
      changedExempt = diff.changedExempt;
      shouldSaveSnapshot = true;
    } else {
      const fallback = checkMtimeFallback(current);
      if (fallback.changedNonExempt.length > 0) {
        rerun(`${fallback.changedNonExempt[0]} changed after the attempt started`);
      }
      changedExempt = fallback.changedExempt;
      shouldSaveSnapshot = true;
    }
  }
}

if (shouldSaveSnapshot) {
  saveOverlaySnapshot(current);
}

if (snapshotOnly) {
  console.log(`SNAPSHOT: artifacts/no-rerun-snapshot.json (${attempt})`);
  process.exit(0);
}

const dirtySuffix = product.dirty === false ? '' : '; the change is uncommitted';
const changeSummary =
  changedExempt.length > 0
    ? `only exempt test/doc/changelog files changed (${changedExempt.join(', ')}) since it started at ${new Date(started).toISOString()}`
    : `no source file has changed since it started at ${new Date(started).toISOString()}`;

writeFileSync(
  note,
  `Decision: no-rerun\nReason: ${attempt} ran at ${head} and ${changeSummary}${dirtySuffix}.\n`,
);
console.log(`RECORDED: artifacts/no-rerun.md\n${readFileSync(note, 'utf8').trimEnd()}`);
