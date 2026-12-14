import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin', 'metamask-skills.mjs');
const installer = path.join(root, 'tools', 'install');

// A target repo, plus an upstream skills repo to clone sources from. Git is real; the CLI
// runs with GIT_TRACE2_EVENT so each test can see which git commands it started.
function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'mms-postinstall-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const target = path.join(directory, 'target');
  const upstream = path.join(directory, 'upstream');
  const trace = path.join(directory, 'git-trace');
  mkdirSync(target);
  mkdirSync(upstream);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    METAMASK_SKILLS_DIR: '',
    CONSENSYS_SKILLS_DIR: '',
    // postinstall no-ops under CI, which is where this runs.
    SKILLS_FORCE_POSTINSTALL: '1',
  };
  for (const name of Object.keys(env)) {
    if (/^SKILLS_(?!FORCE_POSTINSTALL)/u.test(name)) delete env[name];
  }
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const publish = (revision, tag) => {
    const skill = path.join(upstream, 'domains', 'testing', 'skills', 'fresh');
    mkdirSync(path.join(skill, 'references'), { recursive: true });
    mkdirSync(path.join(upstream, 'tools'), { recursive: true });
    writeFileSync(path.join(upstream, 'tools', '.gitkeep'), '');
    writeFileSync(
      path.join(skill, 'skill.md'),
      `---\nname: fresh\ndescription: Fixture skill\nbase: true\n---\nRevision ${revision}.\n`,
    );
    writeFileSync(path.join(skill, 'references', 'guide.md'), `guide ${revision}\n`);
    git(upstream, 'add', '.');
    git(upstream, 'commit', '-m', revision);
    if (tag) git(upstream, 'tag', tag);
  };
  git(upstream, 'init', '-b', 'main');
  publish('one', 'one');

  const run = (command, extra = {}, cli = bin) => {
    rmSync(trace, { force: true });
    const result = spawnSync(process.execPath, [cli, command, '--target', target, '--repo', 'core'], {
      encoding: 'utf8',
      env: { ...env, ...extra, GIT_TRACE2_EVENT: trace },
    });
    const commands = existsSync(trace)
      ? readFileSync(trace, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
        .filter(({ event }) => event === 'cmd_name').map(({ name }) => name)
      : [];
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      network: commands.filter((name) => ['clone', 'fetch', 'pull', 'ls-remote'].includes(name)),
    };
  };
  const installed = (file = 'SKILL.md') => path.join(target, '.claude', 'skills', 'mms-fresh', file);
  return { directory, target, upstream, git, publish, run, installed, read: (file) => readFileSync(installed(file), 'utf8') };
}

test('a default postinstall installs the bundled release without the network', (t) => {
  const f = fixture(t);
  const result = f.run('postinstall');
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Install complete\./u);
  assert.deepEqual(result.network, []);
  assert.equal(existsSync(path.join(f.target, '.skills-cache')), false);
  assert.ok(readdirSync(path.join(f.target, '.claude', 'skills')).length > 0);
});

test('running the CLI from a git clone never pulls that clone', (t) => {
  const f = fixture(t);
  for (const name of ['bin', 'tools', 'package.json']) cpSync(path.join(root, name), path.join(f.upstream, name), { recursive: true });
  f.publish('two');
  const clone = path.join(f.directory, 'clone');
  f.git(f.directory, 'clone', '-q', f.upstream, clone);
  f.publish('three');
  for (const command of ['postinstall', 'sync']) {
    const result = f.run(command, {}, path.join(clone, 'bin', 'metamask-skills.mjs'));
    assert.equal(result.status, 0, result.output);
    assert.deepEqual(result.network, []);
    assert.match(f.read(), /Revision two\./u);
  }
});

test('postinstall pulls a configured checkout once a day; sync always pulls', (t) => {
  const f = fixture(t);
  const source = path.join(f.directory, 'source');
  f.git(f.directory, 'clone', '-q', f.upstream, source);
  const env = { METAMASK_SKILLS_DIR: source };

  assert.ok(f.run('postinstall', env).network.includes('pull'), 'the first automatic install must pull');
  f.publish('two');
  const repeat = f.run('postinstall', env);
  assert.deepEqual(repeat.network, []);
  assert.match(repeat.output, /pulled within the last day/u);
  assert.match(f.read(), /Revision one\./u);

  assert.ok(f.run('sync', env).network.includes('pull'));
  assert.match(f.read(), /Revision two\./u);

  f.publish('three');
  const stamp = path.join(source, '.git', 'skills-sync.pulled');
  const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
  utimesSync(stamp, twoDaysAgo, twoDaysAgo);
  assert.ok(f.run('postinstall', env).network.includes('pull'), 'a day-old pull must be repeated');
  assert.match(f.read(), /Revision three\./u);
});

test('a failed pull does not count as a recent one', (t) => {
  const f = fixture(t);
  const source = path.join(f.directory, 'source');
  f.git(f.directory, 'clone', '-q', f.upstream, source);
  f.git(source, 'remote', 'set-url', 'origin', path.join(f.directory, 'missing'));
  for (const attempt of ['first', 'second']) {
    const result = f.run('postinstall', { METAMASK_SKILLS_DIR: source });
    assert.equal(result.status, 0, 'must never fail yarn install');
    assert.match(result.output, /Refusing to install potentially stale skills/u, attempt);
    assert.equal(existsSync(f.installed()), false);
  }
});

test('SKILLS_REF can change, and an unfetchable ref never installs what the cache held before', (t) => {
  const f = fixture(t);
  f.publish('two', 'two');
  const cache = path.join(f.target, '.skills-cache', 'metamask-skills');
  mkdirSync(path.dirname(cache));
  f.git(f.directory, 'clone', '-q', '--depth', '1', '--branch', 'one', `file://${f.upstream}`, cache);

  const changed = f.run('sync', { SKILLS_REF: 'two' });
  assert.equal(changed.status, 0, changed.output);
  assert.match(f.read(), /Revision two\./u);

  rmSync(path.join(f.target, '.claude'), { recursive: true });
  assert.equal(f.run('sync', { SKILLS_REF: 'absent' }).status, 1);
  const automatic = f.run('postinstall', { SKILLS_REF: 'absent' });
  assert.equal(automatic.status, 0, 'must never fail yarn install');
  assert.match(automatic.output, /auto-update skipped because SKILLS_REF could not be fetched/u);
  assert.equal(existsSync(f.installed()), false);

  // Back on the pinned release, the leftover cache is not a source.
  assert.equal(f.run('postinstall').status, 0);
  assert.equal(existsSync(f.installed()), false);
});

function treeTimes(dir) {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true }).map((file) => [file, statSync(path.join(dir, file)).mtimeMs]),
  );
}

test('a repeat install writes nothing, and still catches an edit that keeps size and mtime', (t) => {
  const f = fixture(t);
  const install = () =>
    spawnSync('/bin/bash', [installer, '--source', f.upstream, '--target', f.target, '--repo', 'core'], { encoding: 'utf8' });
  assert.equal(install().status, 0);
  const before = treeTimes(f.target);
  assert.equal(install().status, 0);
  assert.deepEqual(treeTimes(f.target), before);

  const guide = f.installed('references/guide.md');
  const { atime, mtime } = statSync(guide);
  writeFileSync(guide, 'GUIDE one\n');
  utimesSync(guide, atime, mtime);
  const refused = install();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /REFUSED \.claude\/skills\/mms-fresh\/references\//u);
  assert.equal(readFileSync(guide, 'utf8'), 'GUIDE one\n');
});

test('tools/install runs through a symlink', (t) => {
  const f = fixture(t);
  const link = path.join(f.directory, 'linked-install');
  symlinkSync(installer, link);
  const result = spawnSync('/bin/bash', [link, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Usage: install/u);
});
