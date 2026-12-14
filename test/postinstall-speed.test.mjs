import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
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
  assert.match(repeat.output, /recently pulled/u);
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

test('a script that lost its executable bit in the npm package is installed executable', (t) => {
  const f = fixture(t);
  // The package as Yarn packs it: every file but the declared bin is 0644.
  const packaged = path.join(f.directory, 'package');
  for (const name of ['bin', 'tools', 'package.json']) cpSync(path.join(root, name), path.join(packaged, name), { recursive: true });
  cpSync(path.join(f.upstream, 'domains'), path.join(packaged, 'domains'), { recursive: true });
  const scripts = path.join(packaged, 'domains', 'testing', 'skills', 'fresh', 'scripts');
  mkdirSync(scripts);
  writeFileSync(path.join(scripts, 'helper'), '#!/bin/sh\necho ran\n');
  writeFileSync(path.join(scripts, 'data.txt'), 'no shebang\n');
  for (const file of readdirSync(scripts)) chmodSync(path.join(scripts, file), 0o644);
  const install = () => {
    const result = f.run('postinstall', {}, path.join(packaged, 'bin', 'metamask-skills.mjs'));
    assert.equal(result.status, 0, result.output);
    assert.doesNotMatch(result.output, /auto-update failed/u);
  };

  install();
  const helper = f.installed('scripts/helper');
  assert.equal(execFileSync(helper, { encoding: 'utf8' }), 'ran\n');
  assert.equal(statSync(f.installed('scripts/data.txt')).mode & 0o111, 0);

  const before = treeTimes(f.target);
  install();
  assert.deepEqual(treeTimes(f.target), before);

  chmodSync(helper, 0o644);
  install();
  assert.equal(execFileSync(helper, { encoding: 'utf8' }), 'ran\n', 'a copy installed without the bit is repaired');
});

test('every executable skill file starts with #!, which is what survives packing', () => {
  const executables = readdirSync(path.join(root, 'domains'), { recursive: true })
    .map((file) => path.join(root, 'domains', file))
    .filter((file) => statSync(file).isFile() && statSync(file).mode & 0o100);
  assert.ok(executables.length > 0);
  assert.deepEqual(executables.filter((file) => !readFileSync(file, 'latin1').startsWith('#!')), []);
});

test('a repeat install of a skill with several bundles writes nothing', (t) => {
  const f = fixture(t);
  const skill = path.join(f.upstream, 'domains', 'testing', 'skills', 'fresh');
  mkdirSync(path.join(skill, 'scripts'));
  writeFileSync(path.join(skill, 'scripts', 'run.sh'), '#!/bin/sh\necho one\n');
  const install = () =>
    spawnSync('/bin/bash', [installer, '--source', f.upstream, '--target', f.target, '--repo', 'core'], { encoding: 'utf8' });
  const bundles = () => readFileSync(f.installed('.mms-install-manifest'), 'utf8').trim().split('\n').map((row) => row.split(' ')[0]);
  assert.equal(install().status, 0);
  assert.deepEqual(bundles(), ['references', 'scripts']);

  const before = treeTimes(f.target);
  assert.equal(install().status, 0);
  assert.deepEqual(treeTimes(f.target), before);

  f.publish('two');
  assert.equal(install().status, 0);
  assert.deepEqual(bundles(), ['references', 'scripts'], 'an updated row keeps its place');
  const updated = treeTimes(f.target);
  assert.equal(install().status, 0);
  assert.deepEqual(treeTimes(f.target), updated);
});

test('an interrupted install is finished by the next one, not refused as a local edit', (t) => {
  const f = fixture(t);
  const install = () =>
    spawnSync('/bin/bash', [installer, '--source', f.upstream, '--target', f.target, '--repo', 'core'], { encoding: 'utf8' });
  assert.equal(install().status, 0);
  f.publish('two');

  // Stopped while deleting the old bundle: the new one is in place, the old one set aside.
  const setAside = f.installed('references.old');
  mkdirSync(setAside);

  // Stopped while writing the new bundle: the old one is still in place.
  const partial = f.installed('references.tmp');
  mkdirSync(partial);
  writeFileSync(path.join(partial, 'guide.md'), 'gui');
  const resumed = install();
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(readFileSync(f.installed('references/guide.md'), 'utf8'), 'guide two\n');
  assert.equal(existsSync(partial), false);
  assert.equal(existsSync(setAside), false);

  // Stopped after the new bundle landed but before its hash was recorded.
  f.publish('three');
  writeFileSync(f.installed('references/guide.md'), 'guide three\n');
  const recorded = install();
  assert.equal(recorded.status, 0, recorded.stderr);
  assert.equal(install().status, 0);
});

test('an interrupted delivery of another domain\'s knowledge is not refused', (t) => {
  const f = fixture(t);
  const install = () =>
    spawnSync('/bin/bash', [installer, '--source', f.upstream, '--target', f.target, '--repo', 'core'], { encoding: 'utf8' });
  const shared = path.join(f.upstream, 'domains', 'other', 'knowledge', 'shared.md');
  mkdirSync(path.dirname(shared), { recursive: true });
  writeFileSync(shared, 'one\n');
  writeFileSync(
    path.join(f.upstream, 'domains', 'testing', 'skills', 'fresh', 'skill.md'),
    '---\nname: fresh\ndescription: Fixture skill\n---\nRead knowledge/shared.md.\n',
  );
  assert.equal(install().status, 0);
  writeFileSync(shared, 'two\n');
  writeFileSync(f.installed('knowledge/shared.md'), 'two\n');
  const resumed = install();
  assert.equal(resumed.status, 0, resumed.stderr);
});

test('a source skill cannot write or link outside its own directory', (t) => {
  const f = fixture(t);
  const install = () =>
    spawnSync('/bin/bash', [installer, '--source', f.upstream, '--target', f.target, '--repo', 'core'], { encoding: 'utf8' });
  const skill = path.join(f.upstream, 'domains', 'testing', 'skills', 'fresh');
  const original = readFileSync(path.join(skill, 'skill.md'), 'utf8');

  writeFileSync(path.join(skill, 'skill.md'), original.replace('name: fresh', 'name: x/../../../../escaped'));
  const badName = install();
  assert.equal(badName.status, 1);
  assert.match(badName.stderr, /invalid name 'x\/\.\.\/\.\.\/\.\.\/\.\.\/escaped'/u);
  writeFileSync(path.join(skill, 'skill.md'), original);

  const link = path.join(skill, 'references', 'link.md');
  for (const target of ['../skill.md', path.join(skill, 'references', 'guide.md'), 'missing.md']) {
    symlinkSync(target, link);
    const badLink = install();
    assert.equal(badLink.status, 1, target);
    assert.match(badLink.stderr, /references\/link\.md links outside its directory or to a missing file/u);
    rmSync(link);
  }
  assert.deepEqual(readdirSync(f.target), [], 'nothing may be written before the source is checked');

  symlinkSync('guide.md', link);
  assert.equal(install().status, 0);
  rmSync(f.installed('references/link.md'));
  symlinkSync('../SKILL.md', f.installed('references/link.md'));
  const edited = install();
  assert.equal(edited.status, 1, 'a changed link is a local edit');
  assert.match(edited.stderr, /REFUSED \.claude\/skills\/mms-fresh\/references\//u);
});

test('a pull that cannot be recorded still counts as an update', (t) => {
  const f = fixture(t);
  const source = path.join(f.directory, 'source');
  f.git(f.directory, 'clone', '-q', f.upstream, source);
  symlinkSync(path.join(f.directory, 'missing', 'stamp'), path.join(source, '.git', 'skills-sync.pulled'));
  f.publish('two');
  const result = f.run('sync', { METAMASK_SKILLS_DIR: source });
  assert.equal(result.status, 0, result.output);
  assert.match(f.read(), /Revision two\./u);
});

test('tools/install runs through a symlink', (t) => {
  const f = fixture(t);
  const link = path.join(f.directory, 'linked-install');
  symlinkSync(installer, link);
  const result = spawnSync('/bin/bash', [link, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Usage: install/u);
});
