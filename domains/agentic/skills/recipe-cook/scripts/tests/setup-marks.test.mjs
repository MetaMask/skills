import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const script = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

// The published harness owns the marks and the status view. Only `prepare` is replaced: it
// blocks until the test releases it, like a cold app start.
function checkout(t) {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'cook-setup-marks-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const real = realpathSync(process.env.MM_HARNESS_BIN);
  const harness = path.join(root, 'harness');
  const repo = path.join(root, 'repo');
  const task = path.join(repo, 'temp/tasks/recipe-cook/task');
  const [started, release] = [path.join(root, 'started'), path.join(root, 'release')];
  mkdirSync(path.join(harness, 'bin'), { recursive: true });
  mkdirSync(path.join(harness, 'dist/engine/cli/harness'), { recursive: true });
  mkdirSync(repo);
  const { name, version } = JSON.parse(readFileSync(path.join(path.dirname(real), '../package.json'), 'utf8'));
  writeFileSync(path.join(harness, 'package.json'), JSON.stringify({ name, version }));
  writeFileSync(path.join(harness, 'dist/engine/cli/harness/index.js'), 'export {};\n');
  const bin = path.join(harness, 'bin/mm-harness');
  writeFileSync(bin, `#!/usr/bin/env bash
if [ "\${1:-}" != prepare ]; then exec '${real}' "$@"; fi
touch '${started}'
for _ in $(seq 1 600); do [ -e '${release}' ] && break; sleep 0.05; done
echo '{"schemaVersion":1,"platform":"mobile","steps":[],"ready":true}' >'${task}/artifacts/sandbox.json'
`);
  chmodSync(bin, 0o755);
  writeFileSync(path.join(repo, 'package.json'), '{"name":"metamask"}\n');
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  // The harness detects Mobile from the remote; the protocol limit keeps git off the network.
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/MetaMask/metamask-mobile.git']);
  const env = { ...process.env, MM_HARNESS_BIN: bin, GIT_ALLOW_PROTOCOL: 'file' };
  for (const key of Object.keys(env)) if (key.startsWith('FARMSLOT_')) delete env[key];
  const run = (command, ...args) => execFileSync(command, args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' });
  return {
    task,
    run,
    status: () => run(real, 'status', '--task', task),
    init: [script('init-template'), '--task-kind', 'dev', '--platform', 'mobile', '--task-dir', task, '--title', 'T', '--acceptance', 'First AC', '--acceptance', 'Second AC'],
    // Runs a command that prepares, and returns the status view from while preparation blocks.
    async during(command, ...args) {
      const child = spawn(command, args, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
      const closed = once(child, 'close');
      try {
        while (!existsSync(started)) {
          assert.equal(child.exitCode, null, output);
          await sleep(20);
        }
        const view = this.status();
        assert.equal(existsSync(path.join(task, 'artifacts/sandbox.json')), false, 'preparation must still be running');
        return view;
      } finally {
        writeFileSync(release, '');
        const [code] = await closed;
        assert.equal(code, 0, output);
      }
    },
  };
}

function assertSandboxRunning(view) {
  assert.match(view, /step ▶ 3 Pass the sandbox ready gate/u);
  assert.match(view, /✓ +1 Confirm the checklist handoff/u);
  assert.match(view, /✓ +2 Capture the ACs/u);
  assert.match(view, /acceptance +0\/2 proven\n +AC-1 .*First AC\n +AC-2 .*Second AC/u);
}

const live = { skip: !process.env.MM_HARNESS_BIN && 'Set MM_HARNESS_BIN to the published harness executable.', timeout: 60_000 };

test('the status view shows step 3 running while init-template --prepare prepares', live, async (t) => {
  const f = checkout(t);
  assertSandboxRunning(await f.during(...f.init, '--prepare'));
  // An agent that repeats the startup marks keeps the progress.
  for (const mark of ['start', '1', '2']) f.run(path.join(f.task, 'mark'), mark);
  assertSandboxRunning(f.status());
});

test('the documented startup sequence shows step 3 running while prepare-sandbox prepares', live, async (t) => {
  const f = checkout(t);
  f.run(...f.init);
  assert.match(f.status(), /step ▶ 1 /u);
  const mark = path.join(f.task, 'mark');
  f.run(mark, 'start');
  f.run(mark, '1');
  writeFileSync(path.join(f.task, 'TASK.md'), '\n## Recipe ACs\n\n- First AC\n- Second AC\n', { flag: 'a' });
  f.run(process.execPath, script('record-acs.mjs'), f.task);
  f.run(mark, '2');
  assertSandboxRunning(await f.during(script('prepare-sandbox'), f.task, '--platform', 'mobile'));
  f.run(mark, '3');
  assert.match(f.status(), /step ▶ 4 /u);
});
