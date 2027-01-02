import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const script = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

function scratch(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'recipe-cook-standalone-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('check-recorder names the missing recorder and how to continue, and never stops the run', (t) => {
  const helper = path.join(scratch(t), 'capture-helper');
  const check = (body) => {
    if (body !== undefined) {
      writeFileSync(helper, `#!/bin/sh\n${body}\n`);
      chmodSync(helper, 0o755);
    }
    const result = spawnSync(process.execPath, [script('check-recorder.mjs')], {
      env: { ...process.env, CAPTURE_HELPER_PATH: helper },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const missing = check();
  assert.match(missing, /^NO RECORDER: .* is not installed\./u);
  assert.match(missing, /npm install -g @farmslot\/capture-helper$/mu);
  assert.match(missing, /leave out --record-video/u);
  assert.match(missing, /proofMode: "state"/u);
  const denied = check(`echo '{"ok":false,"checks":[{"name":"screen-recording","required":true,"ok":false}]}'; exit 1`);
  assert.match(denied, /^NO RECORDER: .* doctor failed \(screen-recording\)\./u);
  assert.match(denied, /doctor --open-permissions/u);
  assert.match(check('echo broken'), /^NO RECORDER: /u);
  assert.equal(check(`echo '{"ok":true,"checks":[]}'`), 'RECORDER: ready\n');
});

// A checkout with an uncommitted change and one selected attempt that started after it. The task
// directory is not ignored, as in a checkout that never expected one.
async function attempted(t, provenance = {}, recorded = {}) {
  const root = scratch(t);
  const git = (...args) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' },
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  git('init', '-q', '-b', 'main');
  write('src/a.ts', 'one\n');
  write('src/b.ts', 'one\n');
  write('lone/c.ts', 'one\n');
  write('root.config.js', 'one\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  write('src/a.ts', 'two\n');
  write('untracked.config.js', 'one\n');
  write('nested/only/folder.ts', 'one\n');
  await delay(20);
  const run = 'temp/task/artifacts/recipe-runs/r1';
  write('temp/task/artifacts/latest-valid-recipe-run.json', JSON.stringify({ relativeArtifactRoot: 'recipe-runs/r1' }));
  write(`${run}/product-provenance.json`, JSON.stringify({ git_ref: git('rev-parse', 'HEAD'), dirty: true, ...provenance }));
  const summary = { startedAt: new Date().toISOString(), sourceCommit: git('rev-parse', 'HEAD'), sourceRoot: '../../../../..' };
  write(`${run}/summary.json`, JSON.stringify({ ...summary, ...recorded }));
  await delay(20);
  const note = path.join(root, 'temp/task/artifacts/no-rerun.md');
  const decide = () => {
    const result = spawnSync(process.execPath, [script('no-rerun.mjs'), path.join(root, 'temp/task')], { encoding: 'utf8' });
    return { status: result.status, stderr: result.stderr, note: existsSync(note) ? readFileSync(note, 'utf8') : undefined };
  };
  return { root, git, write, decide };
}

test('no-rerun accepts uncommitted proof while the source is unchanged', async (t) => {
  const f = await attempted(t);
  const accepted = f.decide();
  assert.equal(accepted.status, 0, accepted.stderr);
  // The two lines the harness gate reads, in any order.
  assert.match(accepted.note, /^Decision: no-rerun\nReason: recipe-runs\/r1 ran at [0-9a-f]{40} and .*; the change is uncommitted\.\n$/u);
});

test('no-rerun refuses, and drops an earlier note, once any source changed', async (t) => {
  const changes = {
    'an edit': (f) => f.write('src/a.ts', 'three\n'),
    'an edit undone, which leaves no diff': (f) => f.git('checkout', '--', 'src/a.ts'),
    'a new file': (f) => f.write('src/new.ts', 'x\n'),
    'a removed file': (f) => rmSync(path.join(f.root, 'src/b.ts')),
    'a removed folder': (f) => rmSync(path.join(f.root, 'lone'), { recursive: true }),
    'a removed untracked file at the root': (f) => rmSync(path.join(f.root, 'untracked.config.js')),
    'a removed untracked folder': (f) => rmSync(path.join(f.root, 'nested/only'), { recursive: true }),
    'a file removed from an untracked folder that stays': (f) => rmSync(path.join(f.root, 'nested/only/folder.ts')),
    'a staged deletion at the root': (f) => f.git('rm', '-q', 'root.config.js'),
    'a rename': (f) => renameSync(path.join(f.root, 'src/b.ts'), path.join(f.root, 'src/d.ts')),
    'a commit': (f) => f.git('commit', '-qam', 'later'),
  };
  for (const [name, change] of Object.entries(changes)) {
    const f = await attempted(t);
    assert.ok(f.decide().note, name);
    await delay(20);
    change(f);
    const refused = f.decide();
    assert.equal(refused.status, 1, name);
    assert.match(refused.stderr, /^RERUN: /u, name);
    assert.equal(refused.note, undefined, `${name}: the earlier note must go`);
  }
});

test('no-rerun ignores what Git ignores, and accepts a short product commit', async (t) => {
  const f = await attempted(t);
  f.write('.git/info/exclude', 'cache/\n');
  f.write('src/cache/deep/x', '1\n');
  const run = 'temp/task/artifacts/recipe-runs/r1';
  f.write(`${run}/product-provenance.json`, JSON.stringify({ git_ref: f.git('rev-parse', '--short=10', 'HEAD') }));
  const summary = JSON.parse(readFileSync(path.join(f.root, run, 'summary.json'), 'utf8'));
  await delay(20);
  f.write(`${run}/summary.json`, JSON.stringify({ ...summary, startedAt: new Date().toISOString() }));
  await delay(20);
  f.write('src/cache/deep/y', '1\n');
  const accepted = f.decide();
  assert.equal(accepted.status, 0, accepted.stderr);
});

test('no-rerun counts an edit made while the runner was still setting up', async (t) => {
  const f = await attempted(t);
  f.write('src/a.ts', 'three\n');
  await delay(20);
  f.write('temp/task/artifacts/recipe-runs/r1/trace.json', JSON.stringify([{ startedAt: new Date().toISOString() }]));
  assert.match(f.decide().stderr, /src\/a\.ts changed after the attempt started/u);
});

test('no-rerun refuses an attempt it cannot check', async (t) => {
  const moved = await attempted(t, { git_ref: '0'.repeat(40) });
  assert.match(moved.decide().stderr, /ran at 0{40}, but HEAD is/u);
  const staleSource = await attempted(t, { sourceSha: '2'.repeat(40) });
  assert.match(staleSource.decide().stderr, /ran at 2{40}/u);
  for (const field of ['sourceRoot', 'sourceCommit']) {
    const unidentified = await attempted(t, {}, { [field]: undefined });
    assert.match(unidentified.decide().stderr, /does not record the checkout/u, field);
  }
  const unreadable = await attempted(t);
  rmSync(path.join(unreadable.root, 'temp/task/artifacts/recipe-runs/r1/summary.json'));
  assert.equal(unreadable.decide().status, 1);
  const undated = await attempted(t);
  undated.write('temp/task/artifacts/recipe-runs/r1/summary.json', '{}');
  assert.match(undated.decide().stderr, /no start time/u);
  const elsewhere = await attempted(t, {}, { sourceRoot: os.tmpdir() });
  assert.match(elsewhere.decide().stderr, /ran in another checkout/u);
  const otherCommit = await attempted(t, {}, { sourceCommit: '1'.repeat(40) });
  assert.match(otherCommit.decide().stderr, /ran at 1{40}/u);
});

test('no-rerun compares content hashes so byte-identical restores after revert print Decision: no-rerun', async (t) => {
  // 1. Saved snapshot from initial check or --snapshot survives revert + byte-identical restore.
  const f = await attempted(t);
  const snap = spawnSync(process.execPath, [script('no-rerun.mjs'), path.join(f.root, 'temp/task'), '--snapshot'], {
    encoding: 'utf8',
  });
  assert.equal(snap.status, 0, snap.stderr);
  await delay(20);
  // Negative-control revert, then byte-identical restore (updates mtime/ctime >= started).
  f.git('checkout', '--', 'src/a.ts');
  await delay(20);
  f.write('src/a.ts', 'two\n');
  const restored = f.decide();
  assert.equal(restored.status, 0, restored.stderr);
  assert.match(restored.note, /^Decision: no-rerun\nReason: recipe-runs\/r1 ran at [0-9a-f]{40} and no source file has changed/u);

  // 2. Explicit source-snapshot.json in the attempt directory catches content drift and accepts restores.
  const { createHash } = await import('node:crypto');
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const f2 = await attempted(t);
  f2.write(
    'temp/task/artifacts/recipe-runs/r1/source-snapshot.json',
    JSON.stringify({
      head: f2.git('rev-parse', 'HEAD'),
      files: {
        'src/a.ts': sha('two\n'),
        'src/b.ts': sha('one\n'),
        'untracked.config.js': sha('one\n'),
        'nested/only/folder.ts': sha('one\n'),
      },
      deleted: [],
    }),
  );
  await delay(20);
  f2.write('src/a.ts', 'one\n');
  await delay(20);
  f2.write('src/a.ts', 'two\n');
  const restored2 = f2.decide();
  assert.equal(restored2.status, 0, restored2.stderr);
  assert.match(restored2.note, /^Decision: no-rerun\n/u);
  // Changing content fails closed with exit 1.
  f2.write('src/a.ts', 'changed\n');
  const drifted = f2.decide();
  assert.equal(drifted.status, 1);
  assert.match(drifted.stderr, /^RERUN: src\/a\.ts changed/u);
  assert.equal(drifted.note, undefined);

  // 3. Clean attempt (dirty: false) survives revert-to-prior and byte-identical restore to HEAD.
  const f3 = await attempted(t, { dirty: false }, { sourceDirty: false });
  f3.git('checkout', '--', 'src/a.ts');
  rmSync(path.join(f3.root, 'untracked.config.js'));
  rmSync(path.join(f3.root, 'nested'), { recursive: true });
  await delay(20);
  f3.write('src/a.ts', 'temp-revert\n');
  await delay(20);
  f3.git('checkout', '--', 'src/a.ts');
  const cleanRestored = f3.decide();
  assert.equal(cleanRestored.status, 0, cleanRestored.stderr);
  assert.match(cleanRestored.note, /^Decision: no-rerun\n/u);
});

test('no-rerun exempts test-only, doc-only, and changelog-only edits and fails closed on RERUN', async (t) => {
  // 1. Mobile execution-provenance.json with adapter-specific mobileProvenanceFingerprint must not
  // falsely reject an unchanged Mobile run by comparing against Git status hashing.
  const mob = await attempted(t, { adapter: 'mobile' });
  mob.write(
    'temp/task/artifacts/recipe-runs/r1/execution-provenance.json',
    JSON.stringify({
      schemaVersion: 1,
      valid: true,
      snapshots: [
        {
          phase: 'start',
          product: {
            head: mob.git('rev-parse', 'HEAD'),
            status: '1 .M N... 100644 100644 100644 0000000 0000000 src/a.ts\n? untracked.config.js\n? nested/only/folder.ts\n',
            sourceFingerprint: 'a'.repeat(64), // Mobile adapter fingerprint differs from Git status hash
          },
        },
      ],
    }),
  );
  const mobUnchanged = mob.decide();
  assert.equal(mobUnchanged.status, 0, mobUnchanged.stderr);
  assert.match(mobUnchanged.note, /^Decision: no-rerun\n/u);

  // 2. Without a snapshot, editing README.md at repo root must NOT mask deleting an untracked root config.
  const masked = await attempted(t);
  masked.write('README.md', '# Initial\n');
  const maskedRun = 'temp/task/artifacts/recipe-runs/r1';
  const maskedSummary = JSON.parse(readFileSync(path.join(masked.root, maskedRun, 'summary.json'), 'utf8'));
  await delay(20);
  masked.write(`${maskedRun}/summary.json`, JSON.stringify({ ...maskedSummary, startedAt: new Date().toISOString() }));
  await delay(20);
  masked.write('README.md', '# Updated\n');
  rmSync(path.join(masked.root, 'untracked.config.js'));
  const maskedRes = masked.decide();
  assert.equal(maskedRes.status, 1);
  assert.match(maskedRes.stderr, /^RERUN: /u);

  // 3. Without a snapshot, editing an existing exempt file in place passes cleanly.
  const existing = await attempted(t);
  existing.write('README.md', '# Initial\n');
  const existingRun = 'temp/task/artifacts/recipe-runs/r1';
  const existingSummary = JSON.parse(readFileSync(path.join(existing.root, existingRun, 'summary.json'), 'utf8'));
  await delay(20);
  existing.write(`${existingRun}/summary.json`, JSON.stringify({ ...existingSummary, startedAt: new Date().toISOString() }));
  await delay(20);
  existing.write('README.md', '# Edited in place\n');
  const existingRes = existing.decide();
  assert.equal(existingRes.status, 0, existingRes.stderr);
  assert.match(existingRes.note, /^Decision: no-rerun\nReason: .*only exempt test\/doc\/changelog files changed/u);

  // 4. With a snapshot, adding/editing test-only, doc-only, and changelog-only files passes,
  // while non-exempt edits exit 1 and block chained marks.
  const f = await attempted(t);
  assert.equal(f.decide().status, 0);
  await delay(20);
  f.write('src/a.test.ts', 'test("ok", () => {});\n');
  f.write('tests/integration.ts', 'export {};\n');
  f.write('__snapshots__/a.snap', 'snap\n');
  f.write('README.md', '# Docs\n');
  f.write('packages/core/CHANGELOG.md', '## Unreleased\n');
  f.write('src/a.spec.tsx', 'it("works", () => {});\n');
  const exemptOnly = f.decide();
  assert.equal(exemptOnly.status, 0, exemptOnly.stderr);
  assert.match(exemptOnly.note, /^Decision: no-rerun\nReason: .*only exempt test\/doc\/changelog files changed/u);

  await delay(20);
  f.write('src/a.ts', 'real-product-change\n');
  const chained = spawnSync(
    'sh',
    ['-c', `"${process.execPath}" "${script('no-rerun.mjs')}" "${path.join(f.root, 'temp/task')}" && echo MARKED`],
    { encoding: 'utf8' },
  );
  assert.notEqual(chained.status, 0);
  assert.match(chained.stderr, /^RERUN: /u);
  assert.doesNotMatch(chained.stdout, /MARKED/);
});

test('record-acs says at plan time when no reviewer can settle visual or change-size ACs', (t) => {
  const record = (contract) => {
    const task = scratch(t);
    mkdirSync(path.join(task, 'inputs'));
    writeFileSync(path.join(task, 'inputs/worker-terminal-contract.json'), JSON.stringify(contract));
    writeFileSync(path.join(task, 'TASK.md'), '## Recipe ACs\n- AC-1: the banner shows\n- AC-2: the diff stays under 50 lines\n');
    const result = spawnSync(process.execPath, [script('record-acs.mjs'), task], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const alone = record({ flowType: 'dev' });
  assert.match(alone, /^NO REVIEWER: /mu);
  const flagged = alone.slice(alone.indexOf('About the change itself'));
  assert.match(flagged, /AC-2/u);
  assert.doesNotMatch(flagged, /AC-1/u);
  assert.doesNotMatch(record({ flowType: 'dev', claimReviewGate: true }), /NO REVIEWER|About the change/u);
});
