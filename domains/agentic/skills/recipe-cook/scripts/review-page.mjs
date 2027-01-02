#!/usr/bin/env node
// Writes artifacts/review.html, one page an engineer can open to review a finished dev or fix-bug
// task: every acceptance criterion with its recorded verdict, screenshots and recordings. It reads
// the verdicts the harness recorded and never changes them. Recipe QA's renderer draws the page.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERDICTS = {
  proven: { verdict: 'PASS', detail: 'The selected recipe run asserted this criterion.' },
  failed: { verdict: 'FAIL', detail: 'The selected recipe run failed this criterion.' },
  'awaiting-review': { verdict: 'UNTESTABLE', coverageState: 'awaiting-review', detail: 'Captured. A person still has to review the evidence.' },
  untestable: { verdict: 'UNTESTABLE', detail: 'Recorded as untestable in this run.' },
  weak: { verdict: 'UNTESTABLE', coverageState: 'incomplete-evidence', detail: 'The evidence is too weak to prove this.' },
  missing: { verdict: 'UNTESTABLE', coverageState: 'incomplete-evidence', detail: 'No recorded proof.' },
};

const taskDir = process.argv[2] && path.resolve(process.argv[2]);
if (!taskDir) {
  console.error('usage: review-page.mjs <task-dir>');
  process.exit(2);
}
const artifacts = path.join(taskDir, 'artifacts');
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined);
const skip = (why) => {
  console.log(`SKIPPED: no review page, ${why}`);
  process.exit(0);
};

const ledger = read(path.join(artifacts, 'acceptance-status.json'));
if (!ledger?.criteria?.length) skip('the harness recorded no acceptance verdicts for this task');

// Installed skills carry a prefix (`mms-recipe-cook`), and Recipe QA sits beside this one.
const skill = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const renderer = path.join(path.dirname(skill), path.basename(skill).replace(/recipe-cook$/u, 'recipe-qa'), 'scripts', 'render-report.mjs');
if (!existsSync(renderer)) skip(`${renderer} is not installed`);
const { renderReport } = await import(pathToFileURL(renderer).href);

// Ledger paths are relative to the task, evidence-manifest paths to artifacts/.
const relative = (file) => file.replace(/^artifacts\//u, '');
const retained = (file) => typeof file === 'string' && existsSync(path.join(artifacts, file));
const manifest = read(path.join(artifacts, 'evidence-manifest.json')) ?? {};
const criteria = ledger.criteria.map((criterion) => {
  const { detail, ...recorded } = VERDICTS[criterion.verdict] ?? { ...VERDICTS.missing, detail: 'No verdict recorded yet.' };
  return {
    id: criterion.id, sourceId: 'task', text: criterion.text, ...recorded, recordedVerdict: criterion.verdict ?? 'none', detail: criterion.note || detail,
    evidence: (criterion.evidence ?? []).map(relative).filter(retained).map((file) => ({ label: file, url: file })),
  };
});
const ids = new Set(criteria.map(({ id }) => id));
const covered = (covers) => (covers ?? []).filter((id) => ids.has(id));

const stills = [
  ...(manifest.before_after_pairs ?? []).flatMap(({ label, covers, before, after }) => [
    { path: before, caption: `Before: ${label}`, criterionIds: covered(covers) },
    { path: after, caption: `After: ${label}`, criterionIds: covered(covers) },
  ]),
  ...(manifest.standalone ?? []).map(({ label, covers, file }) => ({ path: file, caption: label, criterionIds: covered(covers) })),
];
const images = stills.filter((still) => retained(still.path) && /\.(?:png|jpe?g)$/iu.test(still.path));

const proof = ledger.criteria.flatMap(({ id, evidence = [], moments = [] }) =>
  evidence.map(relative).filter((file) => /\.(?:mp4|webm|mov)$/iu.test(file)).map((file) => ({ id, file, moments })));
// The harness names the run it selected, which may sit below its attempt (`recipe-runs/r1/mobile`).
const selected = read(path.join(artifacts, 'latest-valid-recipe-run.json'))?.relativeArtifactRoot;
const cited = ledger.criteria.flatMap(({ evidence = [] }) => evidence)
  .map((file) => /^artifacts\/recipe-runs\/[^/]+/u.exec(file)?.[0]).filter(Boolean);
const runs = selected ? [`artifacts/${relative(selected)}`] : [...new Set(cited)];
const findings = [];
const recording = async (file, caption) => {
  const claims = proof.filter((entry) => entry.file === file);
  const plain = { path: file, caption, criterionIds: claims.map(({ id }) => id) };
  const timelinePath = `${file}.timeline.json`;
  if (!retained(timelinePath)) return plain;
  // The verdicts do not depend on step times, so a timeline that fails its checks costs only those.
  try {
    const timed = withTimeline(plain, timelinePath, claims);
    await renderReport({ ...data, images: [], videos: [timed] }, artifacts);
    return timed;
  } catch (error) {
    console.log(`NOTICE: ${file} is shown without step times: ${error.message}`);
    findings.push({ kind: 'Evidence', id: file, title: 'A recording has no step times', detail: error.message, nextAction: 'Play it by hand, or record the run again.' });
    return plain;
  }
};
const withTimeline = (plain, timelinePath, claims) => {
  const timeline = read(path.join(artifacts, timelinePath));
  const markers = claims.flatMap(({ id, moments }) => moments
    .filter((moment) => moment.videoDigest === timeline.videoDigest)
    .map(({ traceIndex }) => ({ traceIndex, criterionIds: [id], label: timeline.markers.find((marker) => marker.traceIndex === traceIndex)?.intent || id })));
  return { ...plain, timelinePath, markers };
};
const recordings = new Map([
  ...[...new Set(proof.map(({ file }) => file))].map((file) => [file, 'Recording of the run that proves this']),
  // The selected run's own recording, also when no criterion cites it.
  ...(runs.length === 1 ? (ledger.recording?.segments ?? []) : [])
    .map(({ videoPath }) => [`${relative(runs[0])}/${videoPath}`, 'Recording of the selected run']).filter(([file]) => !proof.some((entry) => entry.file === file)),
  ...(manifest.videos?.before ? [[manifest.videos.before, 'Before the change']] : []),
  ...(manifest.videos?.after ? [[manifest.videos.after, 'After the change']] : []),
]);

const viewers = runs.map((run) => `mm-harness status --html ${JSON.stringify(path.join(taskDir, run))}`);

const taskText = existsSync(path.join(taskDir, 'TASK.md')) ? readFileSync(path.join(taskDir, 'TASK.md'), 'utf8') : '';
const title = (/^# Task: (.+)$/mu.exec(taskText) ?? /^# (.+)$/mu.exec(taskText))?.[1] ?? path.basename(taskDir);
const count = (verdict) => criteria.filter((criterion) => criterion.verdict === verdict).length;
const data = {
  title, subtitle: 'Task review',
  verdict: count('FAIL') ? 'FAIL' : count('PASS') === criteria.length ? 'PASS' : 'PARTIAL',
  summary: manifest.summary || `${count('PASS')} of ${criteria.length} acceptance criteria are proved.`,
  boundary: 'Verdicts are the ones the harness recorded for this task. This page adds none.',
  sources: [{ id: 'task', label: 'Task', title }],
  criteria, images, findings,
  nextSteps: ['Read each criterion with its evidence, then the diff.', ...viewers.map((command) => `Step through the run with its timeline: ${command}`)],
  exportNote: 'Screenshots and text are inside this file. Recordings play from the files beside it, so keep it in the artifacts folder.',
};
// The page identifies the tested checkout only from what the run itself recorded.
const build = runs.length === 1 ? read(path.join(taskDir, runs[0], 'product-provenance.json')) : undefined;
if (build?.git_ref) data.scope = [
  { label: 'Tested checkout', value: `${build.branch} @ ${build.git_ref}${build.dirty ? ', with uncommitted changes' : ''}` },
];

data.videos = [];
for (const [file, caption] of recordings) if (retained(file)) data.videos.push(await recording(file, caption));

const out = path.join(artifacts, 'review.html');
writeFileSync(out, await renderReport(data, artifacts));
console.log(`Review page: ${out}`);
for (const command of viewers) console.log(`Step-by-step viewer: ${command}`);
