import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const templates = fileURLToPath(new URL('../domains/agentic/skills/recipe-cook/references/templates/', import.meta.url));
const PROOF = /\[PROOF:\s*([^\]]+?)\s*\]/;

// A step and the indented lines under it, keyed by the step's own checkbox line.
function steps(markdown) {
  const found = [];
  for (const line of markdown.split('\n')) {
    if (/^- \[ \] \d+\. /.test(line)) found.push({ title: line, body: [] });
    else if (found.length && line.startsWith('  ')) found.at(-1).body.push(line);
    else if (found.length && line.trim()) found.push({ title: '', body: [] });
  }
  return found.filter(step => step.title);
}

test('every [PROOF: path] marker is task-relative, and a declared file is named by its own step', () => {
  const files = readdirSync(templates, { recursive: true }).filter(file => file.endsWith('.md'));
  let declared = 0;
  for (const file of files) {
    for (const step of steps(readFileSync(path.join(templates, file), 'utf8'))) {
      assert.ok(!step.title.includes('[PROOF') || PROOF.test(step.title), `${file}: malformed marker in "${step.title}"`);
      const match = step.title.match(PROOF);
      if (!match) continue;
      declared += 1;
      const proof = match[1];
      assert.match(proof, /^artifacts\/[A-Za-z0-9._/-]+$/, `${file}: "${proof}" must sit under artifacts/`);
      assert.ok(!proof.split('/').includes('..'), `${file}: "${proof}" escapes the task directory`);
      assert.ok(!/\[OPTIONAL:/.test(step.title), `${file}: an optional step cannot declare proof it may legitimately never write`);
      // A run directory is placed by the harness; a declared file must be named where the step says to write it.
      if (path.extname(proof)) assert.ok(step.body.join('\n').includes(`\`${proof}\``), `${file}: "${step.title}" must name ${proof} in its instructions`);
    }
  }
  assert.ok(declared >= 30, `expected the recipe proof and file-producing steps to declare proof, found ${declared}`);
});
