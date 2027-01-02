import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

function fixture(t, layout = 'bundled') {
  const root = mkdtempSync(path.join(os.tmpdir(), 'cook-acceptance-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scripts = path.join(root, 'scripts');
  const task = path.join(root, 'task with spaces');
  const harness = path.join(root, 'locked harness', 'bin', 'mm-harness');
  const runtime =
    layout === 'bundled'
      ? path.join(root, 'locked harness', 'packages', 'engine', 'task', 'task-runtime')
      : path.join(root, 'locked harness', 'node_modules', '@farmslot', 'agent-runtime', 'scripts');
  for (const dir of [scripts, task, path.dirname(harness), runtime]) mkdirSync(dir, { recursive: true });
  copyFileSync(fileURLToPath(new URL('../acceptance-cli', import.meta.url)), path.join(scripts, 'acceptance-cli'));
  copyFileSync(
    fileURLToPath(new URL('../acceptance-refresh-check.mjs', import.meta.url)),
    path.join(scripts, 'acceptance-refresh-check.mjs'),
  );
  writeFileSync(harness, 'locked executable');
  writeFileSync(path.join(scripts, 'resolve-harness'), '#!/usr/bin/env bash\n[ "$1" = "$EXPECTED_TASK" ] && [ "$2" = "--verify-only" ] && [ -z "${3:-}" ] || exit 42\n[ -z "${REFUSE_LOCK:-}" ] || exit 17\nprintf "%s" "$LOCKED_HARNESS"\n', { mode: 0o755 });
  if (layout === 'legacy') {
    writeFileSync(path.join(path.dirname(runtime), 'package.json'), JSON.stringify({ name: '@farmslot/agent-runtime' }));
  }
  writeFileSync(path.join(runtime, 'acceptance-cli.cjs'), 'if (process.argv[2] === "set") { console.error("Verdicts are engine-owned."); process.exit(1); } console.log(JSON.stringify(process.argv.slice(2))); process.exit(Number(process.env.CLI_EXIT || 0));\n');
  const run = (args, extra = {}) => spawnSync('bash', [path.join(scripts, 'acceptance-cli'), task, ...args], {
    encoding: 'utf8', env: { ...process.env, EXPECTED_TASK: task, LOCKED_HARNESS: harness, ...extra },
  });
  return { task, run };
}

test('resolves from the verified task lock and forwards read commands intact', (t) => {
  for (const layout of ['bundled', 'legacy']) {
    const { task, run } = fixture(t, layout);
    for (const args of [['list'], ['render']]) {
      const result = run(args);
      assert.equal(result.status, 0, `${layout}: ${result.stderr}`);
      assert.deepEqual(JSON.parse(result.stdout), [...args, '--task-dir', task]);
    }
  }
});

test('the wrapper preserves the verdict-write refusal', (t) => {
  const { run } = fixture(t);
  for (const verdict of ['proven', 'untestable']) {
    const result = run(['set', 'AC-1', verdict]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Verdicts are engine-owned/);
    assert.equal(result.stdout, '');
  }
});

test('the published runtime exposes reads and refuses verdict writes', {
  skip: !process.env.MM_HARNESS_BIN && 'Set MM_HARNESS_BIN to the published harness executable.',
}, () => {
  const realHarness = path.resolve(process.env.MM_HARNESS_BIN);
  let dir = path.dirname(realpathSync(realHarness));
  let cli = '';
  while (true) {
    const candidate = path.join(dir, 'packages', 'engine', 'task', 'task-runtime', 'acceptance-cli.cjs');
    if (existsSync(candidate)) {
      cli = candidate;
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (!cli) {
    const require = createRequire(realHarness);
    cli = require.resolve('@farmslot/agent-runtime/scripts/acceptance-cli.cjs');
  }
  const help = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /(?:ac )?list/);
  assert.match(help.stdout, /(?:ac )?render/);
  assert.doesNotMatch(help.stdout, /ac set|set\s+/);
  for (const verdict of ['proven', 'untestable']) {
    const result = spawnSync(process.execPath, [cli, 'set', 'AC-1', verdict], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Verdicts are engine-owned/);
  }
});

test('a refused lock stops execution and the ledger exit code reaches the caller', (t) => {
  const { run } = fixture(t);
  const refused = run(['list'], { REFUSE_LOCK: '1' });
  assert.equal(refused.status, 17);
  assert.equal(refused.stdout, '');
  const failed = run(['list'], { CLI_EXIT: '9' });
  assert.equal(failed.status, 9);
  assert.deepEqual(JSON.parse(failed.stdout).slice(0, 1), ['list']);
});

test('flags URL-only refresh/reload claims as weak in list and render unless backed by post-marker count + screen assertion', (t) => {
  const setupRefreshTask = (recipe, trace, criteria) => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'cook-acceptance-refresh-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const scripts = path.join(root, 'scripts');
    const task = path.join(root, 'task');
    const runDir = path.join(task, 'artifacts', 'recipe-runs', 'r1');
    const harness = path.join(root, 'harness', 'bin', 'mm-harness');
    const runtime = path.join(root, 'harness', 'packages', 'engine', 'task', 'task-runtime');
    for (const dir of [scripts, runDir, path.dirname(harness), runtime]) mkdirSync(dir, { recursive: true });
    copyFileSync(fileURLToPath(new URL('../acceptance-cli', import.meta.url)), path.join(scripts, 'acceptance-cli'));
    copyFileSync(
      fileURLToPath(new URL('../acceptance-refresh-check.mjs', import.meta.url)),
      path.join(scripts, 'acceptance-refresh-check.mjs'),
    );
    writeFileSync(harness, 'locked');
    writeFileSync(
      path.join(scripts, 'resolve-harness'),
      '#!/usr/bin/env bash\nprintf "%s" "$LOCKED_HARNESS"\n',
      { mode: 0o755 },
    );
    writeFileSync(
      path.join(task, 'artifacts', 'latest-valid-recipe-run.json'),
      JSON.stringify({ relativeArtifactRoot: 'recipe-runs/r1' }),
    );
    writeFileSync(path.join(runDir, 'recipe.json'), JSON.stringify(recipe));
    writeFileSync(path.join(runDir, 'trace.json'), JSON.stringify({ entries: trace }));
    writeFileSync(
      path.join(task, 'artifacts', 'acceptance-status.json'),
      JSON.stringify({ schemaVersion: 2, criteria }),
    );
    writeFileSync(
      path.join(runtime, 'acceptance-cli.cjs'),
      `const fs = require('node:fs');
const path = require('node:path');
const cmd = process.argv[2];
const taskDir = process.argv[process.argv.indexOf('--task-dir') + 1];
const ledger = JSON.parse(fs.readFileSync(path.join(taskDir, 'artifacts/acceptance-status.json'), 'utf8'));
if (cmd === 'list') {
  console.log(JSON.stringify(ledger.criteria, null, 2));
} else if (cmd === 'render') {
  const rows = ledger.criteria.map((c) => \`| \${c.id} | \${c.verdict} | \${c.note || ''} |\`).join('\\n');
  const proven = ledger.criteria.filter((c) => c.verdict === 'proven').length;
  const weak = ledger.criteria.filter((c) => c.verdict === 'weak').length;
  console.log(\`| ID | Verdict | Note |\\n| --- | --- | --- |\\n\${rows}\\n\\nOverall recipe coverage: \${proven}/\${ledger.criteria.length} ACs PROVEN (untestable: none, weak: \${weak}, missing: 0)\`);
}
`,
    );
    const run = (cmd) =>
      spawnSync('bash', [path.join(scripts, 'acceptance-cli'), task, cmd], {
        encoding: 'utf8',
        env: { ...process.env, LOCKED_HARNESS: harness },
      });
    return { run };
  };

  // Case 1: URL-only refresh (capture at setup, URL contains match, no screen assertion) -> weak.
  const urlOnly = setupRefreshTask(
    {
      workflow: {
        nodes: {
          'setup-net': { action: 'app.network_capture' },
          'ac2-reloaded': {
            action: 'assert_output',
            source: 'setup-net',
            assert: { path: '$.requests[0].path', operator: 'contains', value: '/v1/venues/kalshi/feeds/trending' },
          },
        },
      },
    },
    [
      { nodeId: 'setup-net', action: 'app.network_capture', ok: true },
      { nodeId: 'ac2-reloaded', action: 'assert_output', ok: true, output: { source: 'setup-net' } },
    ],
    [
      {
        id: 'AC-2',
        text: 'Feed refreshes after stale time expires',
        proofMode: 'state',
        verdict: 'proven',
        recipeNodes: ['ac2-reloaded'],
        assertionIndices: [1],
      },
    ],
  );
  const list1 = JSON.parse(urlOnly.run('list').stdout);
  assert.equal(list1[0].verdict, 'weak');
  assert.match(list1[0].note, /marker node.*screen assertion/i);
  const render1 = urlOnly.run('render').stdout;
  assert.match(render1, /\|\s*AC-2\s*\|\s*weak\s*\|/u);
  assert.match(render1, /Overall recipe coverage: 0\/1 ACs PROVEN \(untestable: none, weak: 1, missing: 0\)/u);

  // Case 2: Post-marker network count WITHOUT screen assertion -> still weak.
  const noScreen = setupRefreshTask(
    {
      workflow: {
        nodes: {
          'marker-initial-loaded': { action: 'ui.wait_for' },
          'net-after-marker': { action: 'app.network_capture', after_marker: 'marker-initial-loaded' },
          'ac2-count': {
            action: 'assert_output',
            source: 'net-after-marker',
            assert: { path: '$.matchedCount', operator: 'gte', value: 1 },
          },
        },
      },
    },
    [
      { nodeId: 'marker-initial-loaded', action: 'ui.wait_for', ok: true },
      { nodeId: 'net-after-marker', action: 'app.network_capture', ok: true },
      { nodeId: 'ac2-count', action: 'assert_output', ok: true, output: { source: 'net-after-marker' } },
    ],
    [
      {
        id: 'AC-2',
        text: 'Feed reloads when pulled to refresh',
        proofMode: 'state',
        verdict: 'proven',
        recipeNodes: ['ac2-count'],
        assertionIndices: [2],
      },
    ],
  );
  assert.equal(JSON.parse(noScreen.run('list').stdout)[0].verdict, 'weak');

  // Case 3: Post-marker network count PLUS passing screen assertion -> stays proven!
  const strong = setupRefreshTask(
    {
      workflow: {
        nodes: {
          'marker-initial-loaded': { action: 'ui.wait_for' },
          'net-after-marker': { action: 'app.network_capture', after_marker: 'marker-initial-loaded' },
          'ac2-count': {
            action: 'assert_output',
            source: 'net-after-marker',
            assert: { path: '$.matchedCount', operator: 'gte', value: 1 },
          },
          'ac2-screen': { action: 'ui.wait_for', test_id: 'feed-card-1' },
        },
      },
    },
    [
      { nodeId: 'marker-initial-loaded', action: 'ui.wait_for', ok: true },
      { nodeId: 'net-after-marker', action: 'app.network_capture', ok: true },
      { nodeId: 'ac2-count', action: 'assert_output', ok: true, output: { source: 'net-after-marker' } },
      { nodeId: 'ac2-screen', action: 'ui.wait_for', ok: true },
    ],
    [
      {
        id: 'AC-2',
        text: 'Feed refreshes after stale time and updates the list',
        proofMode: 'state',
        verdict: 'proven',
        recipeNodes: ['ac2-count', 'ac2-screen'],
        assertionIndices: [2, 3],
      },
    ],
  );
  assert.equal(JSON.parse(strong.run('list').stdout)[0].verdict, 'proven');
  assert.match(strong.run('render').stdout, /Overall recipe coverage: 1\/1 ACs PROVEN \(untestable: none, weak: 0, missing: 0\)/u);

  // Case 4: Capture started BEFORE marker and stopped AFTER marker counts pre-marker requests -> weak!
  const preMarkerStart = setupRefreshTask(
    {
      workflow: {
        nodes: {
          'setup-cap-start': { action: 'app.network_capture', mode: 'start', capture_id: 'feed' },
          'marker-initial-loaded': { action: 'ui.wait_for', test_id: 'feed-loaded' },
          'cap-stop': { action: 'app.network_capture', mode: 'stop', capture_id: 'feed' },
          'ac2-count': {
            action: 'assert_output',
            source: 'cap-stop',
            assert: { path: '$.totalRequests', operator: 'gt', value: 0 },
          },
          'ac2-screen': { action: 'ui.wait_for', test_id: 'feed-card-1' },
        },
      },
    },
    [
      { nodeId: 'setup-cap-start', action: 'app.network_capture', ok: true },
      { nodeId: 'marker-initial-loaded', action: 'ui.wait_for', ok: true },
      { nodeId: 'cap-stop', action: 'app.network_capture', ok: true },
      { nodeId: 'ac2-count', action: 'assert_output', ok: true, output: { source: 'cap-stop' } },
      { nodeId: 'ac2-screen', action: 'ui.wait_for', ok: true },
    ],
    [
      {
        id: 'AC-2',
        text: 'Feed refreshes after stale time and updates the list',
        proofMode: 'state',
        verdict: 'proven',
        recipeNodes: ['ac2-count', 'ac2-screen'],
        assertionIndices: [3, 4],
      },
    ],
  );
  assert.equal(JSON.parse(preMarkerStart.run('list').stdout)[0].verdict, 'weak');

  // Case 5: Capture started AFTER marker, stopped after refresh, asserting totalRequests gt 0 + screen -> proven!
  const postMarkerGt0 = setupRefreshTask(
    {
      workflow: {
        nodes: {
          'marker-initial-loaded': { action: 'ui.wait_for', test_id: 'feed-loaded' },
          'cap-start': { action: 'app.network_capture', mode: 'start', capture_id: 'feed-refresh' },
          'cap-stop': { action: 'app.network_capture', mode: 'stop', capture_id: 'feed-refresh' },
          'ac2-count': {
            action: 'assert_output',
            source: 'cap-stop',
            assert: { path: '$.totalRequests', operator: 'gt', value: 0 },
          },
          'ac2-screen': { action: 'ui.wait_for', test_id: 'feed-card-1' },
        },
      },
    },
    [
      { nodeId: 'marker-initial-loaded', action: 'ui.wait_for', ok: true },
      { nodeId: 'cap-start', action: 'app.network_capture', ok: true },
      { nodeId: 'cap-stop', action: 'app.network_capture', ok: true },
      { nodeId: 'ac2-count', action: 'assert_output', ok: true, output: { source: 'cap-stop' } },
      { nodeId: 'ac2-screen', action: 'ui.wait_for', ok: true },
    ],
    [
      {
        id: 'AC-2',
        text: 'Feed refreshes after stale time and updates the list',
        proofMode: 'state',
        verdict: 'proven',
        recipeNodes: ['ac2-count', 'ac2-screen'],
        assertionIndices: [3, 4],
      },
    ],
  );
  assert.equal(JSON.parse(postMarkerGt0.run('list').stdout)[0].verdict, 'proven');
});
