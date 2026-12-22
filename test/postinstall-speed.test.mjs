import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

test('a clone on a detached commit is used as it is, without pulling', (t) => {
  const f = fixture(t);
  const source = path.join(f.directory, 'source');
  f.git(f.directory, 'clone', '-q', f.upstream, source);
  f.publish('two');
  f.git(source, 'checkout', '-q', '--detach');
  const env = { METAMASK_SKILLS_DIR: source };
  const pinned = f.run('sync', env);
  assert.equal(pinned.status, 0, pinned.output);
  assert.deepEqual(pinned.network, []);
  assert.match(pinned.output, /at detached commit [0-9a-f]+, without pulling/u);
  assert.match(f.read(), /Revision one\./u);

  // A stopped rebase detaches HEAD too, but its half-applied tree must not be installed.
  mkdirSync(path.join(source, '.git', 'rebase-merge'));
  const rebasing = f.run('sync', env);
  assert.notEqual(rebasing.status, 0);
  assert.match(rebasing.output, /failed to update configured skill source/u);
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

// What 0.6.0 left behind: its depth-1 clone of `main`, and plain copies of the skill's
// directories with no manifest.
function installLike060(f) {
  const cache = path.join(f.target, '.skills-cache', 'metamask-skills');
  mkdirSync(path.dirname(cache), { recursive: true });
  f.git(f.directory, 'clone', '-q', '--depth', '1', `file://${f.upstream}`, cache);
  for (const destination of ['.claude/skills', '.cursor/rules', '.agents/skills']) {
    const installed = path.join(f.target, destination, 'mms-fresh');
    cpSync(path.join(cache, 'domains', 'testing', 'skills', 'fresh', 'references'), path.join(installed, 'references'), { recursive: true });
    cpSync(path.join(cache, 'domains', 'testing', 'knowledge'), path.join(installed, 'knowledge'), { recursive: true });
  }
  return cache;
}

function publishKnowledge(f, revision) {
  mkdirSync(path.join(f.upstream, 'domains', 'testing', 'knowledge'), { recursive: true });
  writeFileSync(path.join(f.upstream, 'domains', 'testing', 'knowledge', 'topic.md'), `topic ${revision}\n`);
  if (revision !== 'one') writeFileSync(path.join(f.upstream, 'domains', 'testing', 'knowledge', `added-${revision}.md`), 'new\n');
  f.publish(revision);
}

test('an unedited 0.6.0 install upgrades without --force', (t) => {
  for (const source of ['package', 'checkout']) {
    const f = fixture(t);
    publishKnowledge(f, 'one');
    const cache = installLike060(f);
    // A later 0.6.0 run moved the cache on but, with a narrower --domain, left this skill alone.
    publishKnowledge(f, 'two');
    f.git(cache, 'fetch', '-q', '--depth', '1', 'origin', 'main');
    f.git(cache, 'reset', '-q', '--hard', 'origin/main');
    publishKnowledge(f, 'three');

    let directory = f.upstream;
    if (source === 'package') {
      directory = path.join(f.directory, 'package');
      cpSync(path.join(f.upstream, 'domains'), path.join(directory, 'domains'), { recursive: true });
    } else {
      rmSync(path.dirname(cache), { recursive: true });
    }
    const install = () =>
      spawnSync('/bin/bash', [installer, '--source', directory, '--target', f.target, '--repo', 'core'], { encoding: 'utf8' });
    const upgrade = install();
    assert.equal(upgrade.status, 0, `${source}: ${upgrade.stderr}`);
    assert.equal(readFileSync(f.installed('knowledge/topic.md'), 'utf8'), 'topic three\n');
    assert.equal(readFileSync(f.installed('references/guide.md'), 'utf8'), 'guide three\n');
    assert.equal(install().status, 0);
  }
});

test('an edited 0.6.0 install is still refused without --force', (t) => {
  const f = fixture(t);
  publishKnowledge(f, 'one');
  installLike060(f);
  publishKnowledge(f, 'two');
  const install = (...args) =>
    spawnSync('/bin/bash', [installer, '--source', f.upstream, '--target', f.target, '--repo', 'core', ...args], { encoding: 'utf8' });
  const topic = f.installed('knowledge/topic.md');
  writeFileSync(topic, 'topic one, edited\n');
  const note = path.join(f.target, '.agents', 'skills', 'mms-fresh', 'references', 'note.md');
  writeFileSync(note, 'mine\n');

  const refused = install();
  assert.equal(refused.status, 1);
  assert.deepEqual(refused.stderr.match(/REFUSED \S+/gu), [
    'REFUSED .claude/skills/mms-fresh/knowledge/',
    'REFUSED .agents/skills/mms-fresh/references/',
  ]);
  assert.equal(readFileSync(topic, 'utf8'), 'topic one, edited\n');
  assert.equal(readFileSync(note, 'utf8'), 'mine\n');

  assert.equal(install('--force').status, 0);
  assert.equal(readFileSync(topic, 'utf8'), 'topic two\n');
  assert.equal(existsSync(note), false);
});

test('--help says which installed files are protected from being overwritten', () => {
  for (const tool of ['install', 'sync']) {
    const help = spawnSync('/bin/bash', [path.join(root, 'tools', tool), '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0);
    const text = help.stdout.replace(/\s+/gu, ' ');
    assert.match(text, /--force Overwrite edited files in an installed skill's knowledge\/ and bundled directories/u);
    assert.match(text, /Generated files such as SKILL\.md and RULE\.mdc are not protected: every install rewrites them\./u);
  }
  // The CLI says the same at the top level, and passes `<command> --help` to the tool's own help.
  for (const args of [['--help'], ['sync', '--help'], ['install', '--help']]) {
    const help = spawnSync(process.execPath, [path.join(root, 'bin', 'metamask-skills.mjs'), ...args], { encoding: 'utf8' });
    assert.equal(help.status, 0);
    const text = help.stdout.replace(/\s+/gu, ' ');
    assert.match(text, /--force overwrites? edited files in an installed skill's knowledge\/ and bundled directories/iu);
    assert.match(text, /Generated files such as SKILL\.md and RULE\.mdc are not protected: every install rewrites them\./u);
    if (args[0] === '--help') {
      assert.match(text, /sync and install exit non-zero, and postinstall warns and exits 0/u);
    }
  }
});

// The baseline digest of one directory, as tools/install.mjs computes it from its Git blob ids.
function baselineDigest(relative, files) {
  const version = files.map(([name, id]) => `file ${id} ${name}`).sort().join('\n');
  return createHash('sha256').update(`${relative}\n${version}`).digest('hex').slice(0, 32);
}

const blobId = (text) => createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');

test('an unedited 0.6.0 install from the package alone upgrades, and an edited one is refused', (t) => {
  // A Windows checkout with core.autocrlf=true ends each line of the baseline and of skill.md with \r.
  for (const eol of ['\n', '\r\n']) {
    upgradeFromPackage(t, eol);
  }
});

function upgradeFromPackage(t, eol) {
  const f = fixture(t);
  publishKnowledge(f, 'one');
  // 0.6.0 without .skills-cache installed from its own package, which has no Git history.
  const packaged = path.join(f.directory, 'package');
  for (const name of ['bin', 'tools', 'package.json']) cpSync(path.join(root, name), path.join(packaged, name), { recursive: true });
  const shipped = {
    'domains/testing/skills/fresh/references': [['guide.md', blobId('guide one\n')]],
    'domains/testing/knowledge': [['topic.md', blobId('topic one\n')]],
  };
  writeFileSync(
    path.join(packaged, 'tools', 'manifest-baseline-0.6.0.txt'),
    Object.entries(shipped).map(([relative, files]) => `${baselineDigest(relative, files)}${eol}`).join(''),
  );
  for (const destination of ['.claude/skills', '.agents/skills']) {
    const installed = path.join(f.target, destination, 'mms-fresh');
    cpSync(path.join(f.upstream, 'domains/testing/skills/fresh/references'), path.join(installed, 'references'), { recursive: true });
    cpSync(path.join(f.upstream, 'domains/testing/knowledge'), path.join(installed, 'knowledge'), { recursive: true });
  }
  writeFileSync(path.join(f.target, '.agents/skills/mms-fresh/knowledge/topic.md'), 'topic one, edited\n');
  publishKnowledge(f, 'two');
  cpSync(path.join(f.upstream, 'domains'), path.join(packaged, 'domains'), { recursive: true });
  const skill = path.join(packaged, 'domains/testing/skills/fresh/skill.md');
  writeFileSync(skill, readFileSync(skill, 'utf8').replaceAll('\n', eol));

  const result = spawnSync('/bin/bash', [path.join(packaged, 'tools', 'install'), '--target', f.target, '--repo', 'core'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.deepEqual(result.stderr.match(/REFUSED .*/gu), ['REFUSED .agents/skills/mms-fresh/knowledge/ — installed copy has local changes']);
  assert.equal(readFileSync(f.installed('knowledge/topic.md'), 'utf8'), 'topic two\n');
  assert.equal(readFileSync(f.installed('references/guide.md'), 'utf8'), 'guide two\n');
}

// The baseline is frozen: it records what the v0.6.0 package shipped and never follows later tags.
test('the 0.6.0 baseline lists every directory the v0.6.0 tag shipped', (t) => {
  const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  if (git('rev-parse', '--verify', '-q', 'v0.6.0^{commit}').status !== 0) {
    t.skip('no v0.6.0 tag in this clone');
    return;
  }
  const shipped = new Map();
  for (const row of git('ls-tree', '-r', '-z', 'v0.6.0', 'domains').stdout.split('\0').filter(Boolean)) {
    const [, id, file] = /^\d+ blob (\w+)\t(.*)$/su.exec(row);
    const dir = /^domains\/[^/]+\/(knowledge|skills\/[^/]+\/(references|scripts|assets|adapters|workflows))\//u.exec(file)?.[0];
    if (dir) shipped.set(dir.slice(0, -1), [...(shipped.get(dir.slice(0, -1)) ?? []), [file.slice(dir.length), id]]);
  }
  const expected = [...shipped].map(([dir, files]) => baselineDigest(dir, files));
  const listed = readFileSync(path.join(root, 'tools', 'manifest-baseline-0.6.0.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(listed, [...new Set(expected)].sort());
});

test('a refused 0.6.0 install reads Git history with a few commands, and says when it cannot', (t) => {
  const f = fixture(t);
  publishKnowledge(f, 'one');
  for (let revision = 2; revision <= 5; revision += 1) publishKnowledge(f, `r${revision}`);
  installLike060(f);
  writeFileSync(f.installed('references/guide.md'), 'guide edited\n');
  const install = () =>
    spawnSync('/bin/bash', [installer, '--source', f.upstream, '--target', f.target, '--repo', 'core'], {
      encoding: 'utf8',
      env: { ...process.env, GIT_TRACE2_EVENT: path.join(f.directory, 'trace') },
    });
  const refused = install();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /REFUSED \.claude\/skills\/mms-fresh\/references\/ — installed copy has local changes/u);
  const gitCommands = readFileSync(path.join(f.directory, 'trace'), 'utf8')
    .split('\n')
    .filter((line) => line.includes('"event":"cmd_name"')).length;
  // Three per checkout for this one-level directory, not one per commit.
  assert.ok(gitCommands <= 6, `${gitCommands} git commands`);

  writeFileSync(path.join(f.upstream, '.git', 'HEAD'), 'not a ref\n');
  const unreadable = install();
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /REFUSED \.claude\/skills\/mms-fresh\/references\/ — no record of what was installed, and Git history could not be read: git rev-list failed in /u);
});
