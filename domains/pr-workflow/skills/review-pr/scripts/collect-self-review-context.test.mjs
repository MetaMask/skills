import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { collectSelfReviewContext } from "./collect-self-review-context.mjs";

const BASE_SHA = "1".repeat(40);
const HEAD_SHA = "2".repeat(40);

const createGit = (calls) => (args) => {
  calls.push(args);
  const key = args.join(" ");
  const values = {
    "rev-parse --show-toplevel": "/repo\n",
    "remote get-url origin": "git@github.com:MetaMask/repo.git\n",
    "rev-parse HEAD": `${HEAD_SHA}\n`,
    [`merge-base ${HEAD_SHA} origin/main`]: `${BASE_SHA}\n`,
    [`log --format=%H%x09%s ${BASE_SHA}..${HEAD_SHA}`]: `${HEAD_SHA}\tChange review flow\n`,
    [`diff --name-only ${BASE_SHA}...${HEAD_SHA}`]: "src/file.ts\n",
    [`diff ${BASE_SHA}...${HEAD_SHA}`]: "committed diff\n",
    "status --porcelain": " M src/file.ts\n",
    "diff --cached": "staged diff\n",
    diff: "unstaged diff\n",
  };

  return {
    status: 0,
    stdout: values[key] ?? "",
    stderr: "",
  };
};

test("collectSelfReviewContext includes working-tree evidence when requested", () => {
  const calls = [];
  const context = collectSelfReviewContext("included", createGit(calls));

  assert.equal(context.baseSha, BASE_SHA);
  assert.equal(context.headSha, HEAD_SHA);
  assert.deepEqual(context.changedPaths, ["src/file.ts"]);
  assert.deepEqual(context.commits, [{ oid: HEAD_SHA, messageHeadline: "Change review flow" }]);
  assert.equal(context.stagedDiff, "staged diff\n");
  assert.equal(context.unstagedDiff, "unstaged diff\n");
  assert.ok(calls.some((args) => args.join(" ") === "status --porcelain"));
});

test("collectSelfReviewContext omits working-tree commands for branch scope", () => {
  const calls = [];
  const context = collectSelfReviewContext("excluded", createGit(calls));

  assert.equal(context.status, "");
  assert.equal(context.stagedDiff, "");
  assert.equal(context.unstagedDiff, "");
  assert.equal(
    calls.some((args) => args.join(" ") === "status --porcelain"),
    false,
  );
});

test("collectSelfReviewContext validates the requested scope", () => {
  assert.throws(
    () => collectSelfReviewContext("maybe", createGit([])),
    /working tree must be included or excluded/u,
  );
});

test("the collector works in a repository without remotes", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "self-review-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { FARMSLOT_CI_BASE_REF: _ignored, ...inherited } = process.env;
  const env = { ...inherited, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
  const identity = ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false"];
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...identity, ...args], { env, encoding: "utf8", stdio: "pipe" }).trim();
  const commit = (content) => {
    writeFileSync(path.join(root, "file.txt"), content);
    git("add", ".");
    git("commit", "-qm", content);
    return git("rev-parse", "HEAD");
  };
  const script = fileURLToPath(new URL("./collect-self-review-context.mjs", import.meta.url));
  const collect = (args = [], extra = {}) =>
    spawnSync(process.execPath, [script, "included", ...args], {
      cwd: root,
      env: { ...env, ...extra },
      encoding: "utf8",
    });
  const context = (...input) => {
    const result = collect(...input);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };

  git("init", "-q", "-b", "main");
  const first = commit("one");
  git("checkout", "-qb", "task");
  const second = commit("two");
  commit("three");
  assert.equal(git("remote"), "");

  const local = context();
  assert.equal(local.remoteUrl, null);
  assert.deepEqual([local.baseRef, local.baseSha], ["main", first]);
  assert.deepEqual(local.changedPaths, ["file.txt"]);
  assert.equal(context(["--base", second]).baseSha, second);
  assert.equal(context([], { FARMSLOT_CI_BASE_REF: second }).baseSha, second);
  assert.equal(context(["--base", first], { FARMSLOT_CI_BASE_REF: second }).baseSha, first);
  assert.equal(context([], { FARMSLOT_CI_BASE_REF: "origin/main" }).baseRef, "main");

  const missing = collect(["--base", "origin/main"]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no merge base with origin\/main; pass --base/u);
  assert.equal(collect(["--base"]).status, 1);

  git("branch", "-qD", "main");
  assert.match(collect().stderr, /no merge base with origin\/main, main; pass --base/u);
});
