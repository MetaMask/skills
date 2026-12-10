import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, afterEach, describe, test } from 'node:test';

const SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'domains',
  'perps',
  'skills',
  'perps-validate-multiproject',
  'scripts',
  'perps-validate.sh',
);

const SKIP = process.platform === 'win32' ? 'perps-validate.sh is POSIX only' : false;

const cleanups = [];
afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()();
  }
});
after(() => {
  while (cleanups.length > 0) {
    try {
      cleanups.pop()();
    } catch {
      // ignore
    }
  }
});

function tmpDir(prefix = 'perps-validate-test-') {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), prefix)));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeExecutable(filePath, content) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

function writeJson(filePath, data) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function initGitRepo(dir) {
  const opts = { cwd: dir, encoding: 'utf8' };
  const git = (args) => {
    const res = spawnSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
      opts,
    );
    assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
  };
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'init']);
}

function makeFakeNode(binPath, versionString) {
  // Wraps the real node binary for `-e` execution while reporting a controlled `-v`.
  writeExecutable(
    binPath,
    `#!/usr/bin/env bash
if [ "\${1:-}" = "-v" ] || [ "\${1:-}" = "--version" ]; then
  echo "${versionString}"
  exit 0
fi
exec "${process.execPath}" "$@"
`,
  );
}

function makeFakeYarn(binDir, body) {
  writeExecutable(
    path.join(binDir, 'yarn'),
    `#!/usr/bin/env bash
set -euo pipefail
${body}
`,
  );
}

function makeFakeYalc(binDir, logFile) {
  writeExecutable(
    path.join(binDir, 'yalc'),
    `#!/usr/bin/env bash
set -euo pipefail
if [ "\${1:-}" = "--version" ]; then
  echo "1.0.0-pre.53"
  exit 0
fi
printf '%s %s\\n' "$(pwd)" "$*" >> "${logFile}"
sub="\${1:-}"
pkg="\${2:-}"
case "$sub" in
  publish)
    exit 0
    ;;
  add|update)
    mkdir -p ".yalc/$pkg"
    node -e '
      const fs = require("fs");
      const pkgName = process.argv[1];
      const ver = process.env.FAKE_YALC_PUSHED_VERSION || "28.0.0";
      fs.writeFileSync(".yalc/" + pkgName + "/package.json", JSON.stringify({ name: pkgName, version: ver, type: "module" }, null, 2));
      fs.writeFileSync(".yalc/" + pkgName + "/yalc.sig", "sig-" + ver);
      fs.mkdirSync("node_modules/" + pkgName, { recursive: true });
      fs.writeFileSync("node_modules/" + pkgName + "/package.json", JSON.stringify({ name: pkgName, version: ver, type: "module" }, null, 2));
      const cpkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
      cpkg.dependencies = cpkg.dependencies || {};
      cpkg.dependencies[pkgName] = "file:.yalc/" + pkgName;
      fs.writeFileSync("package.json", JSON.stringify(cpkg, null, 2) + "\\n");
      fs.writeFileSync("yalc.lock", JSON.stringify({ packages: { [pkgName]: { signature: "sig-" + ver } } }, null, 2));
    ' "$pkg"
    ;;
  remove)
    rm -rf ".yalc/$pkg"
    ;;
esac
`,
  );
}

function runScript(args, { env = {} } = {}) {
  const basePath = `${path.dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`;
  return spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      PATH: basePath,
      HOME: env.HOME || tmpDir('perps-home-'),
      ...env,
    },
  });
}

describe('perps-validate.sh', { skip: SKIP }, () => {
  test('build verifies ESM-only dist/index.js + dist/index.d.ts and rejects stale .cjs or missing .js', () => {
    const root = tmpDir();
    const core = path.join(root, 'core');
    const pkgDir = path.join(core, 'packages', 'perps-controller');
    const binDir = path.join(root, 'bin');
    const yarnLog = path.join(root, 'yarn.log');

    mkdirSync(core, { recursive: true });
    writeFileSync(path.join(core, '.nvmrc'), 'lts/*\n');
    writeJson(path.join(pkgDir, 'package.json'), {
      name: '@metamask/perps-controller',
      version: '28.0.0',
      type: 'module',
      exports: {
        '.': {
          types: './dist/index.d.ts',
          default: './dist/index.js',
        },
      },
    });

    // 1. Stale dist/index.cjs + types only (no dist/index.js) must FAIL on ESM package
    mkdirSync(path.join(pkgDir, 'dist'), { recursive: true });
    writeFileSync(path.join(pkgDir, 'dist', 'index.cjs'), 'module.exports = {};\n');
    makeFakeYarn(
      binDir,
      `
echo "$*" >> "${yarnLog}"
mkdir -p packages/perps-controller/dist
echo "export declare const x: number;" > packages/perps-controller/dist/index.d.ts
`,
    );

    const pathEnv = `${binDir}:${path.dirname(process.execPath)}:/usr/bin:/bin`;
    let res = runScript(['build', core], { env: { PATH: pathEnv } });
    assert.equal(res.status, 3, `expected exit 3 when dist/index.js missing, got ${res.status}\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stderr, /no dist\/index\.js produced/);

    // 2. When workspace build emits both dist/index.js and dist/index.d.ts, build passes
    makeFakeYarn(
      binDir,
      `
echo "$*" >> "${yarnLog}"
mkdir -p packages/perps-controller/dist
echo "export const x = 1;" > packages/perps-controller/dist/index.js
echo "export declare const x: number;" > packages/perps-controller/dist/index.d.ts
`,
    );

    res = runScript(['build', core], { env: { PATH: pathEnv } });
    assert.equal(res.status, 0, `expected exit 0, got ${res.status}\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /built version: 28\.0\.0 \(ESM\)/);
    assert.match(res.stdout, /dist OK -> .* \(index\.js \+ index\.d\.ts\)/);

    // 3. Non-TS6305 build failure must fail with its exit code even if dist/ already exists
    makeFakeYarn(
      binDir,
      `
echo "src/index.ts(1,1): error TS2322: Type 'string' is not assignable to type 'number'."
exit 2
`,
    );

    res = runScript(['build', core], { env: { PATH: pathEnv } });
    assert.equal(res.status, 2, `expected exit 2 on compile error, got ${res.status}`);
    assert.match(res.stderr, /yarn workspace @metamask\/perps-controller build failed \(exit 2\)/);
  });

  test('build --full runs root yarn build followed by yarn workspace build for JS output', () => {
    const root = tmpDir();
    const core = path.join(root, 'core');
    const pkgDir = path.join(core, 'packages', 'perps-controller');
    const binDir = path.join(root, 'bin');
    const yarnLog = path.join(root, 'yarn.log');

    mkdirSync(core, { recursive: true });
    writeFileSync(path.join(core, '.nvmrc'), 'lts/*\n');
    writeJson(path.join(pkgDir, 'package.json'), {
      name: '@metamask/perps-controller',
      version: '28.0.0',
      type: 'module',
    });

    // Simulate Core where root `yarn build` emits only `.d.ts` and workspace build emits `.js`
    makeFakeYarn(
      binDir,
      `
echo "$*" >> "${yarnLog}"
mkdir -p packages/perps-controller/dist
if [ "$*" = "build" ]; then
  echo "export declare const a: string;" > packages/perps-controller/dist/index.d.ts
elif [ "$*" = "workspace @metamask/perps-controller build" ]; then
  echo "export const a = 'ok';" > packages/perps-controller/dist/index.js
  echo "export declare const a: string;" > packages/perps-controller/dist/index.d.ts
fi
`,
    );

    const pathEnv = `${binDir}:${path.dirname(process.execPath)}:/usr/bin:/bin`;
    const res = runScript(['build', core, '--full'], { env: { PATH: pathEnv } });
    assert.equal(res.status, 0, `expected exit 0, got ${res.status}\n${res.stdout}\n${res.stderr}`);

    const calls = readFileSync(yarnLog, 'utf8').trim().split('\n');
    assert.deepEqual(calls, ['build', 'workspace @metamask/perps-controller build']);
    assert.ok(existsSync(path.join(pkgDir, 'dist', 'index.js')));
    assert.ok(existsSync(path.join(pkgDir, 'dist', 'index.d.ts')));
  });

  test('build still accepts legacy non-ESM dist/index.cjs + dist/index.d.cts when type is not module', () => {
    const root = tmpDir();
    const core = path.join(root, 'core');
    const pkgDir = path.join(core, 'packages', 'perps-controller');
    const binDir = path.join(root, 'bin');

    writeJson(path.join(pkgDir, 'package.json'), {
      name: '@metamask/perps-controller',
      version: '25.0.0',
    });

    makeFakeYarn(
      binDir,
      `
mkdir -p packages/perps-controller/dist
echo "module.exports = {};" > packages/perps-controller/dist/index.cjs
echo "export {};" > packages/perps-controller/dist/index.d.cts
`,
    );

    const pathEnv = `${binDir}:${path.dirname(process.execPath)}:/usr/bin:/bin`;
    const res = runScript(['build', core], { env: { PATH: pathEnv } });
    assert.equal(res.status, 0, `expected exit 0 for legacy CJS, got ${res.status}\n${res.stderr}`);
    assert.match(res.stdout, /built version: 25\.0\.0 \(legacy CJS\)/);
  });

  test('push and verify print pinned vs pushed versions and warn on major version mismatch', () => {
    const root = tmpDir();
    const core = path.join(root, 'core');
    const clientMismatch = path.join(root, 'client-mismatch');
    const clientMatch = path.join(root, 'client-match');
    const binDir = path.join(root, 'bin');
    const yalcLog = path.join(root, 'yalc.log');

    writeJson(path.join(core, 'packages', 'perps-controller', 'package.json'), {
      name: '@metamask/perps-controller',
      version: '28.0.0',
      type: 'module',
    });
    writeJson(path.join(clientMismatch, 'package.json'), {
      name: 'metamask-extension',
      dependencies: { '@metamask/perps-controller': '^26.2.0' },
    });
    writeJson(path.join(clientMatch, 'package.json'), {
      name: 'metamask-mobile',
      dependencies: { '@metamask/perps-controller': '^28.1.0' },
    });
    initGitRepo(core);
    initGitRepo(clientMismatch);
    initGitRepo(clientMatch);

    makeFakeYalc(binDir, yalcLog);
    makeFakeYarn(binDir, 'exit 0');

    const env = {
      PATH: `${binDir}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      FAKE_YALC_PUSHED_VERSION: '28.0.0',
    };

    // Snapshot before push
    let res = runScript(['prestate', clientMismatch, clientMatch], { env });
    assert.equal(res.status, 0, res.stderr);

    // Push into both clients
    res = runScript(['push', core, clientMismatch, clientMatch], { env });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /client pinned version: \^26\.2\.0/);
    assert.match(res.stdout, /pushed version:\s+28\.0\.0/);
    assert.match(
      res.stdout,
      /WARNING: major version mismatch for @metamask\/perps-controller — client pinned \^26\.2\.0 \(major 26\) vs pushed 28\.0\.0 \(major 28\)/,
    );
    assert.match(res.stdout, /client pinned version: \^28\.1\.0/);

    // Verify client with major mismatch (package.json now points to file:.yalc/...)
    res = runScript(['verify', clientMismatch], { env });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /client pinned version: \^26\.2\.0/);
    assert.match(res.stdout, /installed version:\s+28\.0\.0/);
    assert.match(res.stdout, /yalc link version:\s+28\.0\.0/);
    assert.match(res.stdout, /WARNING: major version mismatch/);

    // Verify client with matching major has NO warning
    res = runScript(['verify', clientMatch], { env });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /client pinned version: \^28\.1\.0/);
    assert.doesNotMatch(res.stdout, /WARNING: major version mismatch/);

    // Even if snapshot dir is deleted, verify recovers pinned version from git HEAD:package.json
    rmSync(path.join(clientMismatch, 'tmp'), { recursive: true, force: true });
    res = runScript(['verify', clientMismatch], { env });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /client pinned version: \^26\.2\.0/);
    assert.match(res.stdout, /WARNING: major version mismatch/);

    // Doctor reports core version, pinned version, and mismatch warning
    res = runScript(['doctor', core, clientMismatch], { env });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /core pkg version:\s+28\.0\.0 \(type=module\)/);
    assert.match(res.stdout, /client pinned version: \^26\.2\.0/);
    assert.match(res.stdout, /WARNING: major version mismatch/);
  });

  test('resolves .nvmrc lts/* aliases via nvm without tripping and falls back cleanly without nvm', () => {
    const root = tmpDir();
    const home = path.join(root, 'home');
    const core = path.join(root, 'core');
    const pkgDir = path.join(core, 'packages', 'perps-controller');
    const nvmDir = path.join(home, '.nvm');
    const binDir = path.join(root, 'bin');
    const seenNodeFile = path.join(root, 'seen-node.txt');

    mkdirSync(home, { recursive: true });
    mkdirSync(core, { recursive: true });
    writeFileSync(path.join(core, '.nvmrc'), 'lts/*\n');
    writeJson(path.join(pkgDir, 'package.json'), {
      name: '@metamask/perps-controller',
      version: '28.0.0',
      type: 'module',
    });

    // 1. Without nvm installed, lts/* does not trip and keeps working node on PATH
    let res = runScript(['resolve-node', core], { env: { HOME: home, NVM_DIR: nvmDir } });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /\.nvmrc=lts\/\*/);

    // 2. With nvm.sh (including an unbound variable that would crash under set -u)
    const ltsNodeBin = path.join(nvmDir, 'versions', 'node', 'v24.14.0', 'bin', 'node');
    makeFakeNode(ltsNodeBin, 'v24.14.0');
    writeFileSync(
      path.join(nvmDir, 'nvm.sh'),
      `# Simulate nvm.sh referencing an unset variable
_nvm_unused="$SOME_UNSET_NVM_VAR"
nvm() {
  if [ "$1" = "which" ] && [ "$2" = "lts/*" ]; then
    echo "${ltsNodeBin}"
    return 0
  fi
  return 1
}
`,
    );

    res = runScript(['resolve-node', core], { env: { HOME: home, NVM_DIR: nvmDir } });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, new RegExp(ltsNodeBin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(res.stdout, /v24\.14\.0, \.nvmrc=lts\/\*/);

    // Verify `build` actually places the resolved lts/* node first on PATH when invoking yarn
    makeFakeYarn(
      binDir,
      `
echo "$(command -v node) $(node -v)" > "${seenNodeFile}"
mkdir -p packages/perps-controller/dist
echo "export const ok = true;" > packages/perps-controller/dist/index.js
echo "export declare const ok: boolean;" > packages/perps-controller/dist/index.d.ts
`,
    );
    res = runScript(['build', core], {
      env: {
        HOME: home,
        NVM_DIR: nvmDir,
        PATH: `${binDir}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      },
    });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.equal(readFileSync(seenNodeFile, 'utf8').trim(), `${ltsNodeBin} v24.14.0`);

    // 3. Alias file resolution (NVM_DIR/alias/lts/* -> lts/krypton -> v24.14.0) without nvm.sh
    rmSync(path.join(nvmDir, 'nvm.sh'));
    mkdirSync(path.join(nvmDir, 'alias', 'lts'), { recursive: true });
    writeFileSync(path.join(nvmDir, 'alias', 'lts', '*'), 'lts/krypton\n');
    writeFileSync(path.join(nvmDir, 'alias', 'lts', 'krypton'), 'v24.14.0\n');

    res = runScript(['resolve-node', core], { env: { HOME: home, NVM_DIR: nvmDir } });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /v24\.14\.0, \.nvmrc=lts\/\*/);

    // 4. Broken shim on PATH (exits 0 printing asdf error) recovers via managed node
    const brokenBin = path.join(root, 'broken-bin');
    writeExecutable(
      path.join(brokenBin, 'node'),
      `#!/usr/bin/env bash
echo "No version is set for command node"
exit 0
`,
    );
    res = runScript(['resolve-node', core], {
      env: {
        HOME: home,
        NVM_DIR: nvmDir,
        PATH: `${brokenBin}:/usr/bin:/bin`,
      },
    });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /v24\.14\.0/);

    // 5. Explicit NODE_BIN override wins over .nvmrc
    const pinnedNode = path.join(root, 'custom', 'node');
    makeFakeNode(pinnedNode, 'v22.20.0');
    res = runScript(['resolve-node', core], {
      env: { HOME: home, NVM_DIR: nvmDir, NODE_BIN: pinnedNode },
    });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /v22\.20\.0/);
  });

  test('prestate and restore handle both REGISTRY and PREEXISTING_YALC clients', () => {
    const root = tmpDir();
    const core = path.join(root, 'core');
    const regClient = path.join(root, 'reg-client');
    const preClient = path.join(root, 'pre-client');
    const binDir = path.join(root, 'bin');
    const yalcLog = path.join(root, 'yalc.log');

    writeJson(path.join(core, 'packages', 'perps-controller', 'package.json'), {
      name: '@metamask/perps-controller',
      version: '28.0.0',
      type: 'module',
    });
    writeJson(path.join(regClient, 'package.json'), {
      name: 'reg-client',
      dependencies: { '@metamask/perps-controller': '^27.0.0' },
    });
    writeJson(path.join(preClient, 'package.json'), {
      name: 'pre-client',
      dependencies: { '@metamask/perps-controller': 'file:.yalc/@metamask/perps-controller' },
    });
    writeJson(path.join(preClient, '.yalc', '@metamask', 'perps-controller', 'package.json'), {
      name: '@metamask/perps-controller',
      version: '27.5.0',
    });
    writeFileSync(path.join(preClient, '.yalc', '@metamask', 'perps-controller', 'yalc.sig'), 'sig-original');
    writeFileSync(path.join(preClient, 'yalc.lock'), '{"packages":{"@metamask/perps-controller":{"signature":"sig-original"}}}\n');

    initGitRepo(core);
    initGitRepo(regClient);
    initGitRepo(preClient);

    makeFakeYalc(binDir, yalcLog);
    makeFakeYarn(binDir, 'exit 0');

    const env = {
      PATH: `${binDir}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      FAKE_YALC_PUSHED_VERSION: '28.0.0',
    };

    assert.equal(runScript(['prestate', regClient, preClient], { env }).status, 0);
    assert.equal(runScript(['push', core, regClient, preClient], { env }).status, 0);

    // After push, both have sig-28.0.0
    assert.equal(readFileSync(path.join(preClient, '.yalc', '@metamask', 'perps-controller', 'yalc.sig'), 'utf8'), 'sig-28.0.0');

    const restoreRes = runScript(['restore', regClient, preClient], { env });
    assert.equal(restoreRes.status, 0, `${restoreRes.stdout}\n${restoreRes.stderr}`);

    // Registry client is un-yalc'd and back to ^27.0.0
    assert.equal(existsSync(path.join(regClient, '.yalc')), false);
    assert.equal(
      JSON.parse(readFileSync(path.join(regClient, 'package.json'), 'utf8')).dependencies['@metamask/perps-controller'],
      '^27.0.0',
    );

    // Preexisting yalc client got its exact original sig back
    assert.equal(readFileSync(path.join(preClient, '.yalc', '@metamask', 'perps-controller', 'yalc.sig'), 'utf8'), 'sig-original');
  });
});
