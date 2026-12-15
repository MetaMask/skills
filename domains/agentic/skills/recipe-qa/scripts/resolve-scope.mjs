#!/usr/bin/env node
import { writeNewFile } from './write-new-file.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const gitEnvironment = () => Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_PREFIX'].includes(key),
));

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value;
}
function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`);
  return value.trim();
}
/**
 * Remote-config overrides the run must pin (A/B variants, kill switches). Frozen
 * with the scope and rendered as the harness's `launch --remote-flag` spec, so
 * the same grammar reaches mobile and extension: a bare word is a named variant,
 * true/false a boolean, and an object or array is used as authored JSON.
 */
function remoteFeatureFlags(raw) {
  // An emptied farm field arrives as null: no override, like an omitted one.
  if (raw === undefined || raw === null) return undefined;
  // A farm profile field arrives as text; the JSON it holds is the map.
  let value = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return undefined;
    try { value = JSON.parse(raw); } catch { throw new Error('remoteFeatureFlags must be a JSON object, e.g. {"flag":"treatment"}'); }
  }
  const flags = object(value, 'remoteFeatureFlags');
  const keys = Object.keys(flags);
  if (keys.length === 0) throw new Error('remoteFeatureFlags must name at least one flag or be omitted');
  for (const key of keys) {
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)) throw new Error(`remoteFeatureFlags key is not a flag name: ${key}`);
    const flag = flags[key];
    if (typeof flag === 'string' && !/^[A-Za-z0-9_.-]+$/.test(flag)) throw new Error(`remoteFeatureFlags.${key} must be a variant name, a boolean or JSON, got ${JSON.stringify(flag)}`);
    if (flag === null || !['string', 'boolean', 'object'].includes(typeof flag)) throw new Error(`remoteFeatureFlags.${key} must be a variant name, a boolean or JSON`);
  }
  return flags;
}
function remoteFlagSpec(flags) {
  return Object.entries(flags).map(([key, flag]) => `${key}=${typeof flag === 'object' ? JSON.stringify(flag) : String(flag)}`).join(',');
}
// Official artifacts cannot apply checkout remote-flag pins.
const PROOF_LANES = ['source-dev', 'official-unmodified', 'official-qa-derived'];
function proofLane(value, flags) {
  if (value === undefined) return undefined;
  if (!PROOF_LANES.includes(value)) throw new Error(`proofLane must be one of ${PROOF_LANES.join(', ')}`);
  if (flags && value !== 'source-dev') throw new Error('remoteFeatureFlags need a source build: an official artifact cannot pin them');
  return value;
}
function timestamp(value, label) {
  const input = text(value, label);
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input) || !Number.isFinite(Date.parse(input)))
    throw new Error(`${label} must be an ISO timestamp with a timezone`);
  return new Date(input).toISOString();
}
function parsePR(value) {
  const input = text(value, 'scope.url');
  const short = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(input);
  if (short) return { repository: short[1], number: Number(short[2]) };
  const url = new URL(input);
  const match = /^\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/.exec(url.pathname);
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || !match || url.username || url.password)
    throw new Error('scope.url must identify one GitHub PR');
  return { repository: match[1], number: Number(match[2]) };
}
function defaultReadPR(pr) {
  return JSON.parse(execFileSync('gh', ['api', `repos/${pr.repository}/pulls/${pr.number}`, '--method', 'GET'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
}

const FULL_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const PROOF_DIGEST = /^sha256:[a-f0-9]{64}$/;
function fullSha(value, label) {
  if (typeof value !== 'string' || !FULL_SHA.test(value)) throw new Error(`${label} must be a full lowercase commit SHA`);
  return value;
}
function stagedDir(value, label) {
  if (value === undefined) return 'inputs/prior-qa';
  if (typeof value !== 'string' || !value || value.startsWith('/') || value.includes('\\') || value.split('/').some((part) => !part || part === '.' || part === '..'))
    throw new Error(`${label} must be a relative path inside the task`);
  return value;
}
/**
 * A warm run names the prior QA it reuses drafts from. Normalized to the
 * request's `prior*` names; validated again by resolveScope.
 */
function priorQaRequest(raw) {
  const prior = object(raw, 'priorQa');
  if (prior.version !== undefined && prior.version !== 1) throw new Error('priorQa.version must be 1');
  if (prior.runId !== undefined && (typeof prior.runId !== 'string' || !prior.runId.trim())) throw new Error('priorQa.runId must be a non-empty string');
  if (prior.proofDigest !== undefined && (typeof prior.proofDigest !== 'string' || !PROOF_DIGEST.test(prior.proofDigest))) throw new Error('priorQa.proofDigest must be sha256:<64 hex>');
  return {
    priorHeadSha: fullSha(prior.headSha, 'priorQa.headSha'),
    priorBaseSha: fullSha(prior.baseSha, 'priorQa.baseSha'),
    ...(prior.runId ? { priorRunId: prior.runId } : {}),
    ...(prior.proofDigest ? { priorProofDigest: prior.proofDigest } : {}),
    stagedDir: stagedDir(prior.stagedDir, 'priorQa.stagedDir'),
  };
}
const PRIOR_KEYS = ['priorHeadSha', 'priorBaseSha', 'priorRunId', 'priorProofDigest', 'stagedDir'];
function priorQaInput(raw) {
  const prior = object(raw, 'priorQa');
  for (const key of Object.keys(prior)) if (!PRIOR_KEYS.includes(key)) throw new Error(`Unknown priorQa input: ${key}`);
  if (prior.priorRunId !== undefined && (typeof prior.priorRunId !== 'string' || !prior.priorRunId.trim())) throw new Error('priorQa.priorRunId must be a non-empty string');
  if (prior.priorProofDigest !== undefined && (typeof prior.priorProofDigest !== 'string' || !PROOF_DIGEST.test(prior.priorProofDigest))) throw new Error('priorQa.priorProofDigest must be sha256:<64 hex>');
  return {
    headSha: fullSha(prior.priorHeadSha, 'priorQa.priorHeadSha'),
    baseSha: fullSha(prior.priorBaseSha, 'priorQa.priorBaseSha'),
    ...(prior.priorRunId ? { runId: prior.priorRunId } : {}),
    ...(prior.priorProofDigest ? { proofDigest: prior.priorProofDigest } : {}),
    ...(prior.stagedDir !== undefined ? { stagedDir: stagedDir(prior.stagedDir, 'priorQa.stagedDir') } : {}),
  };
}

// Overlay same-kind preset defaults; bind source SHAs only to PR scope.
// Ranges use their own baseline, not the release PR's target-branch tip.
export function scopeRequestFromFarmInput(raw) {
  const farm = object(raw, 'inputs/qa.json');
  const preset = farm.profile?.inputs?.scope ?? {};
  const admitted = object(farm.inputs?.scope, 'inputs.scope');
  const sameKind = admitted.kind === undefined || admitted.kind === preset.kind;
  const scope = sameKind ? { ...preset, ...admitted } : { ...admitted };
  if (farm.inputs?.proof_lane !== undefined) scope.proofLane = farm.inputs.proof_lane;
  if (farm.priorQa !== undefined) scope.priorQa = priorQaRequest(farm.priorQa);
  if (scope.kind !== 'pr') return scope;
  const source = farm.source ?? {};
  return {
    ...scope,
    url: scope.url ?? text(farm.sourceRef, 'sourceRef'),
    ...(source.baseSha && !scope.expectedBaseSha ? { expectedBaseSha: source.baseSha } : {}),
    ...(source.headSha && !scope.expectedHeadSha ? { expectedHeadSha: source.headSha } : {}),
  };
}

/** Resolve data only. Never check out a branch, install packages or launch an app. */
export function resolveScope(raw, { repo = process.cwd(), now = new Date(), readPR = defaultReadPR } = {}) {
  const input = object(raw, 'scope');
  const kind = input.kind;
  const allowed = {
    pr: ['kind', 'url'],
    range: ['kind', 'base', 'head'],
    window: ['kind', 'ref', 'hours', 'since', 'until'],
    ref: ['kind', 'ref'],
  }[kind];
  if (!allowed) throw new Error('scope.kind must be pr, range, window or ref');
  for (const key of Object.keys(input)) if (![...allowed, 'expectedHeadSha', 'expectedBaseSha', 'remoteFeatureFlags', 'proofLane', 'mainnetOptIn', 'priorQa', 'allowSameHead'].includes(key)) throw new Error(`Unknown ${kind} scope input: ${key}`);
  const flags = remoteFeatureFlags(input.remoteFeatureFlags);
  const lane = proofLane(input.proofLane, flags);
  if (input.mainnetOptIn !== undefined && typeof input.mainnetOptIn !== 'boolean') throw new Error('mainnetOptIn must be true or false');
  if (input.allowSameHead !== undefined && typeof input.allowSameHead !== 'boolean') throw new Error('allowSameHead must be true or false');
  const prior = input.priorQa === undefined ? undefined : priorQaInput(input.priorQa);
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { env: gitEnvironment(), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const commit = (ref) => git('rev-parse', '--verify', '--end-of-options', `${text(ref, 'commit reference')}^{commit}`).trim();
  const hashes = (output) => output.trim() ? output.trim().split('\n') : [];
  const changes = (args) => {
    const fields = git(...args).split('\0');
    if (fields.at(-1) === '') fields.pop();
    if (fields.length % 2) throw new Error('Git returned an invalid change list');
    const result = [];
    for (let index = 0; index < fields.length; index += 2) result.push({ status: fields[index], path: fields[index + 1] });
    return result;
  };
  let baseSha, headSha, comparisonBaseSha, commits, files, source;
  if (kind === 'pr') {
    const pr = parsePR(input.url);
    const facts = readPR(pr);
    if (facts.number !== pr.number || facts.base?.repo?.full_name?.toLowerCase() !== pr.repository.toLowerCase())
      throw new Error('PR metadata belongs to another source');
    const fullSha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
    if (!fullSha.test(facts.base.sha) || !fullSha.test(facts.head?.sha ?? ''))
      throw new Error('PR metadata must contain exact commits');
    baseSha = commit(facts.base.sha); headSha = commit(facts.head.sha);
    if (baseSha !== facts.base.sha || headSha !== facts.head.sha) throw new Error('Local objects do not match the PR commits');
    const bases = hashes(git('merge-base', '--all', baseSha, headSha));
    if (bases.length !== 1) throw new Error('PR has no unique merge base; resolve its comparison explicitly');
    comparisonBaseSha = bases[0];
    source = { ...pr, url: `https://github.com/${pr.repository}/pull/${pr.number}`, headRepository: facts.head.repo?.full_name ?? null, trust: facts.head.repo?.full_name?.toLowerCase() === pr.repository.toLowerCase() ? 'same-repository' : 'fork' };
  } else if (kind === 'range') {
    baseSha = commit(input.base); headSha = commit(input.head);
    comparisonBaseSha = baseSha;
    source = { base: input.base, head: input.head };
  } else if (kind === 'ref') {
    // One commit and no diff: the criteria come from a domain plan or the caller.
    headSha = commit(input.ref); baseSha = headSha; comparisonBaseSha = headSha;
    source = { ref: input.ref };
  } else {
    const until = timestamp(input.until ?? now.toISOString(), 'scope.until');
    const hours = input.hours ?? 24;
    if (!input.since && (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0))
      throw new Error('scope.hours must be a positive number');
    const since = timestamp(input.since ?? new Date(Date.parse(until) - hours * 3_600_000).toISOString(), 'scope.since');
    if (Date.parse(since) >= Date.parse(until)) throw new Error('scope.since must precede scope.until');
    const requestedHeadSha = commit(input.ref ?? 'HEAD');
    headSha = git('rev-list', '--first-parent', '-1', `--before=${until}`, requestedHeadSha).trim();
    if (!headSha) throw new Error('No commit exists at the requested cutoff');
    commits = hashes(git('rev-list', '--first-parent', '--reverse', `--since-as-filter=${since}`, `--until=${until}`, headSha));
    const selected = new Map();
    for (const sha of commits) {
      const parent = git('show', '-s', '--format=%P', sha).trim().split(' ')[0];
      const entries = parent
        ? changes(['diff', '--name-status', '--no-renames', '-z', parent, sha, '--'])
        : changes(['diff-tree', '--root', '--no-commit-id', '--name-status', '--no-renames', '-r', '-z', sha, '--']);
      for (const entry of entries) selected.set(entry.path, entry);
    }
    const firstParent = commits.length ? git('show', '-s', '--format=%P', commits[0]).trim().split(' ')[0] : headSha;
    baseSha = firstParent || null;
    comparisonBaseSha = baseSha;
    files = [...selected.values()].sort((a, b) => a.path.localeCompare(b.path));
    source = { ref: input.ref ?? 'HEAD', requestedHeadSha, since, until, selection: 'first-parent commits by committer timestamp; files are the union of their changes' };
  }
  if (input.expectedHeadSha && input.expectedHeadSha !== headSha) throw new Error('Resolved head differs from the requested revision; do not prepare or execute this target');
  if (input.expectedBaseSha && input.expectedBaseSha !== baseSha) throw new Error('Resolved baseline differs from the requested revision; do not prepare or execute this target');
  if (kind !== 'window') {
    commits = hashes(git('rev-list', '--reverse', `${comparisonBaseSha}..${headSha}`));
    files = changes(['diff', '--name-status', '--no-renames', '-z', comparisonBaseSha, headSha, '--']);
  }
  const scope = { schemaVersion: 1, kind, source, baseSha, comparisonBaseSha, headSha, commits, files, empty: files.length === 0 };
  if (flags) Object.assign(scope, { remoteFeatureFlags: flags, remoteFlagSpec: remoteFlagSpec(flags) });
  if (lane) scope.proofLane = lane;
  if (input.mainnetOptIn) scope.mainnetOptIn = true;
  if (prior) scope.priorQa = { ...prior, ...priorDelta(prior.headSha, headSha, input.allowSameHead === true, { git, changes, hashes }) };
  return { ...scope, sha256: createHash('sha256').update(JSON.stringify(scope)).digest('hex') };
}

/** How the frozen head moved since the prior QA head, from Git alone. */
function priorDelta(priorHeadSha, headSha, allowSameHead, { git, changes, hashes }) {
  try {
    git('cat-file', '-e', `${priorHeadSha}^{commit}`);
  } catch {
    throw new Error(`Prior QA head ${priorHeadSha} is not available in this checkout; fetch it before a warm run`);
  }
  if (priorHeadSha === headSha) {
    if (!allowSameHead) throw new Error(`Prior QA head ${priorHeadSha} equals the frozen head: resume that task with --resume-task-dir, or correct it with finalize-qa --reselect, instead of a warm re-run (allowSameHead overrides)`);
    return { deltaRelation: 'identical', deltaCommits: [], deltaFiles: [] };
  }
  let fastForward = true;
  try {
    git('merge-base', '--is-ancestor', priorHeadSha, headSha);
  } catch (error) {
    if (error.status !== 1) throw error;
    fastForward = false;
  }
  return {
    deltaRelation: fastForward ? 'fast-forward' : 'rewritten',
    deltaCommits: fastForward ? hashes(git('rev-list', '--reverse', `${priorHeadSha}..${headSha}`)) : [],
    deltaFiles: changes(['diff', '--name-status', '--no-renames', '-z', priorHeadSha, headSha, '--']),
  };
}

/** Read a staged prior-qa manifest as a scope request's priorQa, checking any priorQa already requested. */
function priorQaFromManifest(dir, requested) {
  const manifest = object(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')), 'prior QA manifest');
  if (manifest.schemaVersion !== 1) throw new Error('Unsupported prior QA manifest schemaVersion');
  const fromManifest = {
    priorHeadSha: fullSha(manifest.priorHeadSha, 'manifest.priorHeadSha'),
    priorBaseSha: fullSha(manifest.priorBaseSha, 'manifest.priorBaseSha'),
    ...(manifest.priorRunId ? { priorRunId: manifest.priorRunId } : {}),
    ...(manifest.priorProofDigest ? { priorProofDigest: manifest.priorProofDigest } : {}),
    // Only the conventional location is recorded; the resolver cannot see the task root.
    ...(path.resolve(dir).endsWith(`${path.sep}inputs${path.sep}prior-qa`) ? { stagedDir: 'inputs/prior-qa' } : {}),
  };
  if (requested === undefined) return fromManifest;
  const prior = object(requested, 'priorQa');
  // A requested run or proof the staged manifest does not record is a mismatch too.
  for (const key of ['priorHeadSha', 'priorBaseSha', 'priorRunId', 'priorProofDigest'])
    if (prior[key] !== undefined && prior[key] !== fromManifest[key]) throw new Error(`priorQa.${key} does not match the staged prior QA manifest`);
  if (prior.stagedDir !== undefined && fromManifest.stagedDir !== undefined && prior.stagedDir !== fromManifest.stagedDir) throw new Error('priorQa.stagedDir does not match the staged prior QA manifest');
  return { ...fromManifest, ...prior };
}

function main() {
  const { values } = parseArgs({ options: { input: { type: 'string' }, out: { type: 'string' }, repo: { type: 'string' }, 'farm-input': { type: 'string' }, 'prior-qa': { type: 'string' }, 'allow-same-head': { type: 'boolean' }, help: { type: 'boolean' } } });
  if (values.help) {
    console.log('resolve-scope --input <scope-request.json> --out <new-qa-scope.json> [--repo <checkout>] [--prior-qa <task>/inputs/prior-qa] [--allow-same-head]');
    console.log('resolve-scope --farm-input <task>/inputs/qa.json --out <task>/inputs/qa-scope-request.json');
    return;
  }
  if (values['farm-input']) {
    if (!values.out) throw new Error('--farm-input requires --out');
    const request = JSON.stringify(scopeRequestFromFarmInput(JSON.parse(readFileSync(values['farm-input'], 'utf8'))), null, 2) + '\n';
    if (existsSync(values.out)) {
      if (readFileSync(values.out, 'utf8') !== request) throw new Error('Scope request differs from the frozen one: this is a new task, not a resume.');
    } else {
      mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
      writeNewFile(values.out, request);
    }
    console.log(request.trim());
    return;
  }
  if (!values.input || !values.out) throw new Error('--input and --out are required');
  if (existsSync(values.out)) throw new Error('Scope output already exists. Reuse the frozen artifact or create a new task.');
  const input = JSON.parse(readFileSync(values.input, 'utf8'));
  if (values['prior-qa']) input.priorQa = priorQaFromManifest(values['prior-qa'], input.priorQa);
  if (values['allow-same-head']) input.allowSameHead = true;
  const result = resolveScope(input, { repo: values.repo });
  mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
  writeNewFile(values.out, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ path: path.resolve(values.out), sha256: result.sha256, headSha: result.headSha, files: result.files.length, empty: result.empty }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
