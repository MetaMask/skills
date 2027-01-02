import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const skills = fileURLToPath(new URL('../domains/agentic/skills/', import.meta.url));
const setupCheck = path.join(skills, 'recipe-setup/scripts/setup-check');
const detectPlatform = path.join(skills, 'recipe-cook/scripts/detect-platform');
const pin = readFileSync(path.join(skills, 'recipe-setup/scripts/harness-package-policy'), 'utf8').match(/^HARNESS_RECOMMENDED_VERSION="(.+)"$/mu)[1];

function scratch(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'mms-setup-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

const run = (file, cwd, env) =>
  new Promise((resolve) => {
    execFile(file, [], { cwd, env, encoding: 'utf8' }, (error, stdout, stderr) => resolve({ status: error?.code ?? 0, output: stdout + stderr }));
  });

// A checkout whose doctor passes, as the real one does for any ID that is not a placeholder.
function mobileCheckout(t, projectId) {
  const cwd = scratch(t);
  const harness = path.join(cwd, 'mm-harness');
  const doctor = { status: 'pass', adapter: 'mobile', runner: { version: pin }, fixture: { status: 'ready' } };
  writeFileSync(harness, `#!/bin/sh\necho '${JSON.stringify(doctor)}'\n`);
  chmodSync(harness, 0o755);
  // CRLF, as a Windows editor leaves it.
  writeFileSync(path.join(cwd, '.js.env'), `export MM_INFURA_PROJECT_ID="${projectId}"\r\n`);
  return { cwd, env: { ...process.env, MM_HARNESS_BIN: harness, MM_INFURA_PROJECT_ID: 'from-the-shell' } };
}

// A real HTTP server in place of mainnet.infura.io; everything else is the shipped script.
async function infura(t, status, body) {
  const paths = [];
  const server = createServer((request, response) => {
    paths.push(request.url);
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const redirect = path.join(scratch(t), 'redirect.mjs');
  writeFileSync(redirect, `const real = globalThis.fetch;
globalThis.fetch = (url, options) => real(String(url).replace('https://mainnet.infura.io', 'http://127.0.0.1:${server.address().port}'), options);\n`);
  return { paths, NODE_OPTIONS: `--import=${pathToFileURL(redirect)}` };
}

test('setup-check prints the pinned install command when the harness is missing', async (t) => {
  const { status, output } = await run(setupCheck, scratch(t), { ...process.env, MM_HARNESS_BIN: '/nonexistent/mm-harness' });
  assert.equal(status, 1);
  assert.match(output, /SETUP INCOMPLETE: harness\n$/u);
  assert.ok(output.includes(`npm i -g '@deeeed/metamask-harness@${pin}'`), output);
});

test('setup-check refuses a placeholder Infura ID without asking the network', async (t) => {
  for (const placeholder of ['00000000000', 'null', '']) {
    const server = await infura(t, 200, { result: '0x1' });
    const { cwd, env } = mobileCheckout(t, placeholder);
    const { status, output } = await run(setupCheck, cwd, { ...env, NODE_OPTIONS: server.NODE_OPTIONS });
    assert.equal(status, 1, output);
    assert.match(output, /missing or a placeholder/u);
    assert.match(output, /SETUP INCOMPLETE: rpc\n$/u);
    assert.deepEqual(server.paths, []);
  }
});

test('setup-check refuses an Infura ID that mainnet refuses, and never prints it', async (t) => {
  for (const [status, body] of [[401, { error: 'invalid project id' }], [200, { error: { message: 'project ID is disabled' } }]]) {
    const server = await infura(t, status, body);
    const { cwd, env } = mobileCheckout(t, 'abc123unauthorized');
    const result = await run(setupCheck, cwd, { ...env, NODE_OPTIONS: server.NODE_OPTIONS });
    assert.equal(result.status, 1, result.output);
    assert.ok(result.output.includes(`HTTP ${status}`), result.output);
    assert.match(result.output, /SETUP INCOMPLETE: rpc\n$/u);
    assert.doesNotMatch(result.output, /abc123unauthorized/u);
    assert.deepEqual(server.paths, ['/v3/abc123unauthorized'], '.js.env wins over the shell');
  }
});

test('setup-check accepts an Infura ID that answers with a block number', async (t) => {
  const server = await infura(t, 200, { jsonrpc: '2.0', id: 1, result: '0x15a3f2b' });
  const { cwd, env } = mobileCheckout(t, 'abc123working');
  const { status, output } = await run(setupCheck, cwd, { ...env, NODE_OPTIONS: server.NODE_OPTIONS });
  assert.equal(status, 0, output);
  assert.match(output, /✓ mainnet RPC answers/u);
  assert.match(output, /SETUP OK/u);
});

test('detect-platform reads package.json when the checkout has no origin', async (t) => {
  const url = (repo) => ({ type: 'git', url: `https://github.com/MetaMask/${repo}.git` });
  for (const [manifest, expected] of [
    [{ name: 'metamask', repository: url('metamask-mobile') }, 'mobile'],
    [{ name: 'metamask' }, 'mobile'],
    [{ name: 'metamask-crx', repository: url('metamask-extension') }, 'extension'],
    [{ name: 'metamask-crx' }, 'extension'],
    [{ name: 'renamed', repository: 'MetaMask/core' }, 'core'],
    [{ name: 'terminal', repository: { url: 'https://github.com/example/va-mmcx-terminal' } }, 'terminal'],
  ]) {
    const checkout = scratch(t);
    execFileSync('git', ['init', '-q'], { cwd: checkout });
    writeFileSync(path.join(checkout, 'package.json'), JSON.stringify(manifest));
    mkdirSync(path.join(checkout, 'src'));
    const { status, output } = await run(detectPlatform, path.join(checkout, 'src'), process.env);
    assert.equal(status, 0, `${JSON.stringify(manifest)}: ${output}`);
    assert.equal(output, `${expected}\n`, JSON.stringify(manifest));
  }
});

test('detect-platform trusts origin before a generic package name, and still refuses other repositories', async (t) => {
  const checkout = scratch(t);
  execFileSync('git', ['init', '-q'], { cwd: checkout });
  writeFileSync(path.join(checkout, 'package.json'), JSON.stringify({ name: 'metamask' }));
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/MetaMask/metamask-extension.git'], { cwd: checkout });
  assert.equal((await run(detectPlatform, checkout, process.env)).output, 'extension\n');
  const other = scratch(t);
  writeFileSync(path.join(other, 'package.json'), JSON.stringify({ name: 'metamask-notes', repository: 'example/metamask-mobile-notes' }));
  assert.equal((await run(detectPlatform, other, process.env)).status, 1);
});
