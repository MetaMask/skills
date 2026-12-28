import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { bashCandidates } from '../bin/metamask-skills.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'metamask-mobile';

const cleanEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
for (const name of Object.keys(cleanEnv)) {
  if (/^SKILLS_|^(METAMASK|CONSENSYS)_SKILLS_/u.test(name)) delete cleanEnv[name];
}
// postinstall no-ops under CI, which is where this runs.
cleanEnv.SKILLS_FORCE_POSTINSTALL = '1';

function scratch(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'mms-overlay-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

const listSkills = (target) => {
  const dir = path.join(target, '.claude', 'skills');
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

// ---- the shipped catalogue ----

function installEverything(packageRoot, target) {
  mkdirSync(target);
  const result = spawnSync(
    process.execPath,
    [path.join(packageRoot, 'bin', 'metamask-skills.mjs'), 'install', '--target', target, '--repo', REPO, '--maturity', 'experimental'],
    { encoding: 'utf8', env: cleanEnv },
  );
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  const video = path.join(target, '.claude', 'skills', 'mms-explain-video');
  assert.ok(existsSync(path.join(video, 'assets', 'kit', 'kit.ts')));
  assert.ok(existsSync(path.join(video, 'scripts', 'tests', 'fixtures', 'layout', 'bad.timeline.ts')));
}

test('every experimental skill installs from source, explain-video included', (t) => {
  installEverything(root, path.join(scratch(t), 'target'));
});

test('--include adds to the default skills, and the documented recipe-only command installs just those and the base skills', (t) => {
  const install = (...args) => {
    const target = scratch(t);
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'bin', 'metamask-skills.mjs'), 'install', '--target', target, '--repo', REPO, ...args],
      { encoding: 'utf8', env: cleanEnv },
    );
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    return listSkills(target);
  };
  const documented = readFileSync(path.join(root, 'README.md'), 'utf8').match(/yarn skills --domain none \\\n {2}--include (\S+)/u)[1];
  const named = documented.split(',').map((id) => `mms-${id.split('/')[1]}`);
  assert.ok(named.includes('mms-recipe-pretty-pr'));
  const base = install('--domain', 'none');
  const stable = install();
  assert.ok(stable.length > base.length);
  assert.deepEqual(install('--domain', 'none', '--include', documented), [...new Set([...base, ...named])].sort());
  assert.deepEqual(install('--include', documented), [...new Set([...stable, ...named])].sort());
  // Setup's own command names only skills that exist.
  const setup = readFileSync(path.join(root, 'domains/agentic/skills/recipe-setup/skill.md'), 'utf8').match(/yarn skills --include (\S+) --save/u)[1].split(',');
  assert.ok(setup.includes('agentic/recipe-pretty-pr'));
  for (const id of setup) assert.ok(existsSync(path.join(root, 'domains', id.replace('/', '/skills/'), 'skill.md')), id);
});

test('every experimental skill installs from the packed npm tarball', (t) => {
  const directory = scratch(t);
  const tarball = path.join(directory, 'package.tgz');
  // `shell` on Windows, where yarn is a .cmd shim.
  execFileSync('yarn', ['pack', '--out', tarball], { cwd: root, stdio: 'pipe', shell: process.platform === 'win32' });
  execFileSync('tar', ['-xzf', tarball, '-C', directory]);
  installEverything(path.join(directory, 'package'), path.join(directory, 'target'));
});

// ---- a broken CONSENSYS_SKILLS_DIR ----

function writeSkill(source, id, { body = 'public', frontmatter = '' } = {}) {
  const [domain, name] = id.split('/');
  const dir = path.join(source, 'domains', domain, 'skills', name);
  mkdirSync(path.join(dir, 'references'), { recursive: true });
  mkdirSync(path.join(source, 'tools'), { recursive: true });
  writeFileSync(path.join(source, 'tools', '.gitkeep'), '');
  writeFileSync(path.join(dir, 'skill.md'), `---\nname: ${name}\ndescription: Fixture\n${frontmatter}---\n${body}\n`);
  writeFileSync(path.join(dir, 'references', 'guide.md'), `${body}\n`);
  return dir;
}

// A public source with a base skill, and an overlay checkout that overrides one public skill
// and adds a domain of its own.
function overlayFixture(t) {
  const directory = scratch(t);
  const target = path.join(directory, 'target');
  const publicSource = path.join(directory, 'public');
  const upstream = path.join(directory, 'upstream');
  const overlay = path.join(directory, 'overlay');
  for (const dir of [target, publicSource, upstream]) mkdirSync(dir);
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env: cleanEnv, encoding: 'utf8', stdio: 'pipe' });
  writeSkill(publicSource, 'testing/basic', { frontmatter: 'base: true\n' });
  writeSkill(publicSource, 'testing/shared', { frontmatter: 'base: true\n' });
  writeSkill(upstream, 'testing/shared', { body: 'private', frontmatter: 'base: true\n' });
  writeSkill(upstream, 'secret/hidden', { body: 'private' });
  git(upstream, 'init', '-q', '-b', 'main');
  git(upstream, 'add', '.');
  git(upstream, 'commit', '-q', '-m', 'overlay');
  git(directory, 'clone', '-q', upstream, overlay);
  const run = (command, { env = {}, args = [] } = {}) => {
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'bin', 'metamask-skills.mjs'), command, '--target', target, '--repo', REPO, ...args],
      { encoding: 'utf8', env: { ...cleanEnv, METAMASK_SKILLS_DIR: publicSource, CONSENSYS_SKILLS_DIR: overlay, ...env } },
    );
    return { status: result.status, stderr: result.stderr, output: `${result.stdout}${result.stderr}` };
  };
  const body = (name) => readFileSync(path.join(target, '.claude', 'skills', `mms-${name}`, 'SKILL.md'), 'utf8').trim().split('\n').at(-1);
  return { target, publicSource, overlay, git, run, body, breakPull: () => git(overlay, 'remote', 'set-url', 'origin', path.join(directory, 'gone')) };
}

const BREAKAGES = {
  'cannot be pulled': { apply: (f) => f.breakPull(), reason: /could not be updated/u },
  'is on a branch with no upstream': {
    apply: (f) => {
      f.git(f.overlay, 'checkout', '-q', '-b', 'old-work');
    },
    reason: /could not be updated/u,
  },
  'does not exist': { apply: (f) => rmSync(f.overlay, { recursive: true }), reason: /is not a skills source/u },
  'has no skills, with a private domain saved': {
    apply: (f) => {
      writeFileSync(path.join(f.target, '.skills.local'), 'SKILLS_DOMAINS=secret\n');
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      for (const domain of ['testing', 'secret']) rmSync(path.join(f.overlay, 'domains', domain), { recursive: true });
    },
    reason: /has no skills in it/u,
  },
  'has a truncated copy of a public base skill': {
    apply: (f) => {
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      writeFileSync(path.join(f.overlay, 'domains', 'testing', 'skills', 'shared', 'skill.md'), '');
    },
    reason: /missing name[\s\S]*has skills that cannot be installed/u,
  },
  'has a skill cut off inside a filtered field': {
    apply: (f) => {
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      writeFileSync(
        path.join(f.overlay, 'domains', 'testing', 'skills', 'shared', 'skill.md'),
        '---\nname: shared\ndescription: Fixture\nmaturity: sta',
      );
    },
    reason: /no closing ---[\s\S]*has skills that cannot be installed/u,
  },
  'has an experimental override without a description': {
    apply: (f) => {
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      writeFileSync(
        path.join(f.overlay, 'domains', 'testing', 'skills', 'shared', 'skill.md'),
        '---\nname: shared\nmaturity: experimental\n---\nprivate\n',
      );
    },
    reason: /missing description[\s\S]*has skills that cannot be installed/u,
  },
  'has an override with an unknown maturity': {
    apply: (f) => {
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      writeSkill(f.overlay, 'testing/shared', { frontmatter: 'base: true\nmaturity: stable # production\n' });
    },
    reason: /invalid maturity 'stable # production'[\s\S]*has skills that cannot be installed/u,
  },
  'has an override with an unknown base value': {
    apply: (f) => {
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      writeSkill(f.overlay, 'testing/shared', { frontmatter: 'base: true # required\n' });
    },
    reason: /invalid base 'true # required'[\s\S]*has skills that cannot be installed/u,
  },
  'has an override named after another skill': {
    apply: (f) => {
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      const file = path.join(writeSkill(f.overlay, 'testing/shared'), 'skill.md');
      writeFileSync(file, readFileSync(file, 'utf8').replace('name: shared', 'name: basic'));
    },
    reason: /is named 'basic', not 'shared'[\s\S]*has skills that cannot be installed/u,
  },
  'has a skill cut off inside its frontmatter': {
    apply: (f) => {
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      writeFileSync(path.join(f.overlay, 'domains', 'testing', 'skills', 'shared', 'skill.md'), '---\nname: shared\ndescription: Fixture\n');
    },
    reason: /no closing ---[\s\S]*has skills that cannot be installed/u,
  },
  'holds a skill the installer rejects, with a spaced selection saved': {
    apply: (f) => {
      writeFileSync(path.join(f.target, '.skills.local'), 'SKILLS_DOMAINS=retired, secret, testing\n');
      rmSync(path.join(f.overlay, '.git'), { recursive: true });
      writeFileSync(path.join(f.overlay, 'domains', 'secret', 'skills', 'hidden', 'skill.md'), '');
    },
    reason: /missing name[\s\S]*has skills that cannot be installed/u,
  },
  'holds a skill the installer rejects': {
    apply: (f) => symlinkSync('missing.md', path.join(f.overlay, 'domains', 'testing', 'skills', 'shared', 'references', 'link.md')),
    reason: /has skills that cannot be installed/u,
  },
};

for (const [name, { apply, reason }] of Object.entries(BREAKAGES)) {
  test(`an overlay that ${name} does not cost the engineer the public skills`, (t) => {
    const f = overlayFixture(t);
    apply(f);

    const automatic = f.run('postinstall');
    assert.equal(automatic.status, 0, 'must never fail yarn install');
    assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-shared'], automatic.output);
    assert.match(automatic.stderr, reason);
    assert.match(automatic.stderr, /public skills were installed WITHOUT the private overlay: CONSENSYS_SKILLS_DIR/u);
    assert.doesNotMatch(automatic.stderr, /auto-update failed/u);

    rmSync(path.join(f.target, '.claude'), { recursive: true });
    const explicit = f.run('sync');
    assert.equal(explicit.status, 3, explicit.output);
    assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-shared']);
    assert.match(explicit.stderr, reason);
    assert.ok(explicit.stderr.includes(`CONSENSYS_SKILLS_DIR=${f.overlay}`), explicit.stderr);
    assert.match(explicit.stderr, /CONSENSYS_SKILLS_DIR= yarn skills/u);
  });
}

test('skipping the overlay keeps the private skills already installed', (t) => {
  const f = overlayFixture(t);
  assert.equal(f.run('sync').status, 0);
  assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-hidden', 'mms-shared']);
  assert.equal(f.body('shared'), 'private');

  const removeClaude = () => rmSync(path.join(f.target, '.claude'), { recursive: true });
  for (const breakOverlay of [f.breakPull, () => rmSync(f.overlay, { recursive: true }), removeClaude]) {
    breakOverlay();
    const result = f.run('sync', { env: { SKILLS_PRUNE_STALE: '1' } });
    assert.equal(result.status, 3, result.output);
    if (breakOverlay !== removeClaude) {
      assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-hidden', 'mms-shared']);
      assert.equal(f.body('shared'), 'private', 'the public version must not replace the override');
    }
    const agents = readFileSync(path.join(f.target, '.agents', 'skills', 'mms-shared', 'SKILL.md'), 'utf8');
    assert.match(agents, /^private$/mu);
  }
});

test('skipping the overlay keeps the private user-scope skills already installed', (t) => {
  const f = overlayFixture(t);
  const home = path.join(scratch(t), 'home');
  for (const operator of ['.claude', '.codex']) mkdirSync(path.join(home, operator), { recursive: true });
  const upstream = f.git(f.overlay, 'remote', 'get-url', 'origin').trim();
  writeSkill(f.publicSource, 'testing/personal', { frontmatter: 'base: true\nscope: user\n' });
  writeSkill(upstream, 'testing/personal', { body: 'private', frontmatter: 'base: true\nscope: user\n' });
  f.git(upstream, 'add', '.');
  f.git(upstream, 'commit', '-qm', 'personal');
  const sync = () => f.run('sync', { args: ['--include-user'], env: { HOME: home } });
  const bodies = () => ['.claude', '.codex'].map((operator) => readFileSync(path.join(home, operator, 'skills', 'mms-personal', 'SKILL.md'), 'utf8').trim().split('\n').at(-1));
  const first = sync();
  assert.equal(first.status, 0, first.output);
  assert.deepEqual(bodies(), ['private', 'private']);
  rmSync(f.overlay, { recursive: true });
  const second = sync();
  assert.equal(second.status, 3, second.output);
  assert.deepEqual(bodies(), ['private', 'private'], 'the public version must not replace the override');
});

test('a private override installed before overlays were recorded is kept', (t) => {
  const f = overlayFixture(t);
  assert.equal(f.run('sync').status, 0);
  for (const dir of ['.claude/skills', '.agents/skills', '.cursor/rules']) {
    rmSync(path.join(f.target, dir, 'mms-shared', '.mms-install-origin'));
  }
  // The checkout moves on to a version the installer rejects.
  const skill = writeSkill(f.overlay, 'testing/shared', { body: 'private two', frontmatter: 'base: true\n' });
  symlinkSync('missing.md', path.join(skill, 'references', 'link.md'));
  f.git(f.overlay, 'commit', '-qam', 'two');
  f.breakPull();
  assert.equal(f.run('sync').status, 3);
  assert.equal(f.body('shared'), 'private');
});

test('an override that predates `base` still installs, and `base: false` opts out', (t) => {
  const f = overlayFixture(t);
  rmSync(path.join(f.overlay, '.git'), { recursive: true });
  writeSkill(f.overlay, 'testing/shared', { body: 'private' });
  const inherited = f.run('postinstall');
  assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-shared'], inherited.output);
  assert.equal(f.body('shared'), 'private');

  rmSync(path.join(f.target, '.claude'), { recursive: true });
  writeSkill(f.overlay, 'testing/shared', { body: 'private', frontmatter: 'base: false\n' });
  f.run('postinstall');
  assert.deepEqual(listSkills(f.target), ['mms-basic']);
});

test('an automatic install survives a saved domain the overlay no longer has', (t) => {
  const f = overlayFixture(t);
  assert.equal(f.run('sync').status, 0);
  rmSync(path.join(f.overlay, '.git'), { recursive: true });
  rmSync(path.join(f.overlay, 'domains', 'secret'), { recursive: true });
  rmSync(path.join(f.target, '.claude', 'skills', 'mms-basic'), { recursive: true });
  const env = { SKILLS_DOMAINS: 'secret', SKILLS_PRUNE_STALE: '1' };
  const automatic = f.run('postinstall', { env });
  assert.match(automatic.stderr, /ignoring domain\(s\) not found: secret[\s\S]*CONSENSYS_SKILLS_DIR/u);
  assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-hidden', 'mms-shared'], automatic.output);
  const explicit = f.run('sync', { env });
  assert.equal(explicit.status, 1, 'an explicit sync still rejects an unknown domain');
  assert.match(explicit.stderr, /unknown domain\(s\): secret[\s\S]*CONSENSYS_SKILLS_DIR .* old commit or branch/u);
});

for (const [name, breakOverlay] of [
  ['cannot be pulled', (f) => f.breakPull()],
  ['has an empty skill.md', (f) => {
    rmSync(path.join(f.overlay, '.git'), { recursive: true });
    writeFileSync(path.join(f.overlay, 'domains', 'testing', 'skills', 'shared', 'skill.md'), '');
  }],
]) test(`a public copy installed while the overlay ${name} still gets public updates`, (t) => {
  const f = overlayFixture(t);
  breakOverlay(f);
  assert.equal(f.run('sync').status, 3);
  writeSkill(f.publicSource, 'testing/shared', { body: 'public two', frontmatter: 'base: true\n' });
  assert.equal(f.run('sync').status, 3);
  assert.equal(f.body('shared'), 'public two');
});

test('an overlay pull that stalls is ended, and the public skills install', (t) => {
  const f = overlayFixture(t);
  f.git(f.overlay, 'remote', 'set-url', 'origin', 'ssh://overlay.invalid/skills.git');
  const started = Date.now();
  // The trailing # comments out the arguments git and the CLI append.
  const env = { GIT_SSH_COMMAND: 'sleep 60 #', GIT_SSH_VARIANT: 'ssh', SKILLS_OVERLAY_TIMEOUT_SECONDS: '1' };
  const result = f.run('postinstall', { env });
  assert.ok(Date.now() - started < 30_000, 'the stalled ssh must not outlive the limit');
  assert.equal(result.status, 0);
  assert.match(result.stderr, /git pull did not finish within 1s/u);
  assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-shared'], result.output);
  assert.equal(existsSync(path.join(f.overlay, '.git', 'skills-sync.lock.d')), false);
});

test('an overlay directory without a skill.md does not hide the public skill', (t) => {
  const f = overlayFixture(t);
  mkdirSync(path.join(f.overlay, 'domains', 'testing', 'skills', 'basic'));
  const result = f.run('postinstall');
  assert.equal(result.status, 0);
  assert.match(result.stderr, /no skill\.md in .*basic, using the earlier source/u);
  assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-shared'], result.output);
});

test('a saved selection of private domains survives a skipped overlay', (t) => {
  const f = overlayFixture(t);
  const config = path.join(f.target, '.skills.local');
  writeFileSync(config, 'SKILLS_DOMAINS=secret\n');
  f.breakPull();
  const automatic = f.run('postinstall');
  assert.equal(automatic.status, 0);
  assert.match(automatic.stderr, /ignoring domain\(s\) not found: secret/u);
  assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-shared'], automatic.output);

  assert.equal(f.run('sync', { args: ['--save'] }).status, 3);
  assert.equal(readFileSync(config, 'utf8'), 'SKILLS_DOMAINS=secret\n');
});

test('without the overlay skipped, an unknown domain is still an error', (t) => {
  const f = overlayFixture(t);
  const result = f.run('sync', { args: ['--domain', 'testing,typo'] });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown domain\(s\): typo/u);

  // An overlay without any skills is allowed, and does not turn a typo into a warning.
  rmSync(path.join(f.overlay, '.git'), { recursive: true });
  for (const domain of ['testing', 'secret']) rmSync(path.join(f.overlay, 'domains', domain), { recursive: true });
  assert.equal(f.run('sync', { args: ['--domain', 'testing,typo'] }).status, 1);

  // Nor does one that cannot be used at all.
  rmSync(f.overlay, { recursive: true });
  const broken = f.run('sync', { args: ['--domain', 'testing,typo'] });
  assert.equal(broken.status, 1, broken.output);
  assert.match(broken.stderr, /unknown domain\(s\): typo[\s\S]*CONSENSYS_SKILLS_DIR .* is not a skills source/u);
  assert.deepEqual(listSkills(f.target), []);
});

test('a skipped overlay does not relax the local-edit refusal', (t) => {
  const f = overlayFixture(t);
  assert.equal(f.run('sync').status, 0);
  const guide = path.join(f.target, '.claude', 'skills', 'mms-basic', 'references', 'guide.md');
  writeFileSync(guide, 'my edit\n');
  f.breakPull();
  const result = f.run('sync');
  assert.equal(result.status, 1, result.output);
  assert.match(result.stderr, /REFUSED \.claude\/skills\/mms-basic\/references\//u);
  assert.match(result.stderr, /the private overlay was skipped/u);
  assert.equal(readFileSync(guide, 'utf8'), 'my edit\n');
});

test('an overlay citation that matches two knowledge files is caught before anything is written', (t) => {
  const f = overlayFixture(t);
  for (const domain of ['a', 'b']) {
    mkdirSync(path.join(f.overlay, 'domains', domain, 'knowledge'), { recursive: true });
    writeFileSync(path.join(f.overlay, 'domains', domain, 'knowledge', 'twice.md'), domain);
  }
  writeSkill(f.overlay, 'secret/hidden', { body: 'Read knowledge/twice.md.' });
  const result = f.run('sync');
  assert.equal(result.status, 3, result.output);
  assert.match(result.stderr, /'twice\.md' exists in more than one domain/u);
  assert.deepEqual(listSkills(f.target), ['mms-basic', 'mms-shared']);
});

test('a stale checkout configured as both sources is never installed', (t) => {
  const f = overlayFixture(t);
  f.breakPull();
  const result = f.run('sync', { env: { METAMASK_SKILLS_DIR: f.overlay } });
  assert.equal(result.status, 1, result.output);
  assert.match(result.stderr, /Refusing to install potentially stale skills/u);
  assert.deepEqual(listSkills(f.target), []);
});

test('a broken overlay with no public source still fails', (t) => {
  const f = overlayFixture(t);
  f.breakPull();
  const result = spawnSync(bashCandidates().find((file) => existsSync(file)), [path.join(root, 'tools', 'sync'), '--target', f.target, '--repo', REPO], {
    encoding: 'utf8',
    env: { ...cleanEnv, CONSENSYS_SKILLS_DIR: f.overlay },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CONSENSYS_SKILLS_DIR .* no public source is configured/u);
  assert.deepEqual(listSkills(f.target), []);
});
