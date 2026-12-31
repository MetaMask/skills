import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const skills = fileURLToPath(new URL('../../../', import.meta.url));
const sha = (value) => `sha256:${createHash('sha256').update(value).digest('hex')}`;
const RUN = 'recipe-runs/run-1';

/** A finished fix-bug task with a recorded run, beside skills installed under their `mms-` names. */
function scratch(t, { withQa = true } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'review-page-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['recipe-cook', ...(withQa ? ['recipe-qa'] : [])])
    cpSync(path.join(skills, name, 'scripts'), path.join(root, `mms-${name}`, 'scripts'), { recursive: true });
  const harness = path.join(root, 'harness');
  const task = path.join(root, 'task');
  const write = (file, body) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const artifact = (file, body) => write(path.join(task, 'artifacts', file), body);
  write(path.join(harness, 'package.json'), { type: 'module' });
  write(path.join(harness, 'dist/core/index.js'), `import { createHash } from 'node:crypto';
    export const validateRecipeRecordingTimelineDocument = () => ({ status: 'valid' });
    export const digestRecipeDocument = value => 'sha256:' + createHash('sha256').update(JSON.stringify(value)).digest('hex');`);
  artifact('harness-provenance.json', { source: { packageRoot: harness } });
  write(path.join(task, 'TASK.md'), '# fix-bug: x\n\n# Task: Clear the <stale> recipient\n');
  const zero = Date.parse('2026-01-01T00:00:00.000Z');
  const at = (ms) => new Date(zero + ms).toISOString();
  const trace = [{ nodeId: 'cleared', action: 'ui.wait_for', ok: true, intent: 'The recipient is cleared.', startedAt: at(1000), endedAt: at(2000) }];
  artifact(`${RUN}/trace.json`, trace);
  artifact(`${RUN}/videos/run.mp4`, 'video bytes');
  const timeline = {
    videoPath: 'videos/run.mp4', videoDigest: sha('video bytes'), traceDigest: sha(JSON.stringify(trace)), durationMs: 5000,
    clock: { earliestZeroUnixMs: zero, latestZeroUnixMs: zero },
    markers: [{ traceIndex: 0, nodeId: 'cleared', action: 'ui.wait_for', ok: true, intent: 'The recipient is cleared.', startRangeMs: [1000, 1000], endRangeMs: [2000, 2000] }],
  };
  artifact(`${RUN}/videos/run.mp4.timeline.json`, timeline);
  artifact(`${RUN}/product-provenance.json`, { branch: 'fix/recipient', git_ref: 'a'.repeat(40), dirty: true });
  artifact(`${RUN}/after.png`, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  artifact('evidence-manifest.json', { version: 1, standalone: [{ label: 'Empty recipient field', covers: ['AC-1'], file: `${RUN}/after.png` }] });
  const evidence = [`artifacts/${RUN}/trace.json`, `artifacts/${RUN}/videos/run.mp4`];
  artifact('acceptance-status.json', { criteria: [
    { id: 'AC-1', text: 'The recipient clears.', verdict: 'proven', evidence, moments: [{ videoDigest: timeline.videoDigest, traceIndex: 0 }] },
    { id: 'AC-2', text: 'It looks right.', verdict: 'awaiting-review', evidence: [] },
    { id: 'AC-3', text: 'No quote is requested.', verdict: null },
  ] });
  const run = () => spawnSync(process.execPath, [path.join(root, 'mms-recipe-cook/scripts/review-page.mjs'), task], { encoding: 'utf8' });
  return { task, artifact, timeline, run, page: path.join(task, 'artifacts/review.html') };
}

test('a finished task gets one review page with its verdicts, evidence and viewer command', (t) => {
  const { task, run, page } = scratch(t);
  const ledger = path.join(task, 'artifacts/acceptance-status.json');
  const before = readFileSync(ledger, 'utf8');
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Review page: .*artifacts\/review\.html$/mu);
  assert.ok(result.stdout.includes(`Step-by-step viewer: mm-harness status --html ${JSON.stringify(path.join(task, 'artifacts', RUN))}`));
  const html = readFileSync(page, 'utf8');
  assert.match(html, /<h1>Clear the &lt;stale&gt; recipient<\/h1>/u);
  assert.match(html, /1\/3 criteria proved/u);
  assert.match(html, /AWAITING REVIEW/u);
  assert.match(html, /Recorded verdict: awaiting-review<\/p>/u);
  assert.match(html, /INCOMPLETE PROOF/u);
  assert.match(html, /src="data:image\/png;base64,/u);
  assert.match(html, /<video [^>]*src="recipe-runs\/run-1\/videos\/run\.mp4"[^>]*><track kind="subtitles"/u);
  assert.match(html, /Watch The recipient is cleared\. at 2\.00s/u);
  assert.match(html, /fix\/recipient @ a{40}, with uncommitted changes/u);
  assert.doesNotMatch(html, /<script\b/iu);
  assert.equal(readFileSync(ledger, 'utf8'), before);
});

test('a timeline that does not verify costs only its own recording the step times', (t) => {
  const { task, artifact, timeline, run, page } = scratch(t);
  cpSync(path.join(task, 'artifacts', RUN), path.join(task, 'artifacts/baseline'), { recursive: true });
  artifact('evidence-manifest.json', { version: 1, videos: { before: 'baseline/videos/run.mp4' } });
  for (const [bad, reason] of [[{ ...timeline, traceDigest: 'sha256:other' }, /Timeline trace digest mismatch/u], ['{broken', /JSON/u]]) {
    artifact('baseline/videos/run.mp4.timeline.json', bad);
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^NOTICE: baseline\/videos\/run\.mp4 is shown without step times: /mu);
    assert.match(result.stdout, reason);
    const html = readFileSync(page, 'utf8');
    assert.match(html, /<video [^>]*src="recipe-runs\/run-1\/videos\/run\.mp4"[^>]*><track /u);
    assert.match(html, /<video [^>]*src="baseline\/videos\/run\.mp4"[^>]*><\/video>/u);
    assert.match(html, /A recording has no step times/u);
  }
});

test('the selected run shows its recording when no criterion cites it', (t) => {
  const { task, artifact, run, page } = scratch(t);
  const ledger = JSON.parse(readFileSync(path.join(task, 'artifacts/acceptance-status.json'), 'utf8'));
  ledger.criteria[0].evidence.pop();
  ledger.recording = { status: 'complete', segments: [{ videoPath: 'videos/run.mp4' }] };
  artifact('acceptance-status.json', ledger);
  assert.equal(run().status, 0);
  assert.match(readFileSync(page, 'utf8'), /Recipe recordings<\/h2><figure><video [^>]*run\.mp4"[^>]*><track /u);
});

test('a selected run below its attempt keeps its recording and viewer command', (t) => {
  const { task, artifact, run, page } = scratch(t);
  const nested = 'recipe-runs/r1/mobile';
  cpSync(path.join(task, 'artifacts', RUN), path.join(task, 'artifacts', nested), { recursive: true });
  const ledger = JSON.parse(readFileSync(path.join(task, 'artifacts/acceptance-status.json'), 'utf8'));
  ledger.criteria[0].evidence = [`artifacts/${nested}/trace.json`];
  ledger.recording = { status: 'complete', segments: [{ videoPath: 'videos/run.mp4' }] };
  artifact('acceptance-status.json', ledger);
  artifact('latest-valid-recipe-run.json', { version: 1, relativeArtifactRoot: nested });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`mm-harness status --html ${JSON.stringify(path.join(task, 'artifacts', nested))}`));
  assert.match(readFileSync(page, 'utf8'), /<video [^>]*src="recipe-runs\/r1\/mobile\/videos\/run\.mp4"[^>]*><track /u);
});

test('a task without verdicts, or without Recipe QA installed, is skipped with the reason', (t) => {
  const bare = scratch(t);
  rmSync(path.join(bare.task, 'artifacts/acceptance-status.json'));
  const alone = scratch(t, { withQa: false });
  for (const [{ run, page }, reason] of [[bare, /no acceptance verdicts/u], [alone, /mms-recipe-qa.* is not installed/u]]) {
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^SKIPPED: /u);
    assert.match(result.stdout, reason);
    assert.equal(existsSync(page), false);
  }
});

test('every dev and fix-bug checklist writes the page just before its terminal mark', () => {
  for (const flow of ['dev', 'fix-bug']) {
    const folder = path.join(skills, 'recipe-cook/references/templates', flow);
    for (const file of readdirSync(folder))
      assert.match(readFileSync(path.join(folder, file), 'utf8'), /review-page\.mjs <task>`[^\n]*\n  Finish with `<task>\/mark complete --mark-last`/u, `${flow}/${file}`);
  }
});
