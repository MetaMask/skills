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

test('dev and fix-bug templates write tests before changed-file CI, and gate the ACs', () => {
  const files = readdirSync(templates, { recursive: true }).filter(file => /^(dev|fix-bug)[\\/].*\.md$/.test(file));
  assert.equal(files.length, 8);
  for (const file of files) {
    const markdown = readFileSync(path.join(templates, file), 'utf8');
    const all = steps(markdown);
    all.forEach(({ title }, index) => assert.ok(title.startsWith(`- [ ] ${index + 1}. `), `${file}: "${title}" is out of sequence`));
    const at = pattern => all.findIndex(({ title }) => pattern.test(title));
    const tests = at(/write regression tests/i);
    const ci = at(/DETERMINISTIC: ci\.local_check/);
    assert.ok(tests !== -1 && tests < ci, `${file}: regression tests must precede changed-file CI`);
    const [beforeCall, call] = all.slice(tests + 1, ci + 1).flatMap(({ body }) => body).join('\n').split('Call `<task>/mark ');
    assert.ok(call?.startsWith(`${ci + 1}\``), `${file}: the CI step must call its own mark`);
    assert.match(all[ci].body.join('\n'), new RegExp(`Call \`<task>/mark ${ci + 1}\``), `${file}: that call belongs in the CI step`);
    assert.match(beforeCall, /commit the (change and its|fix and regression) tests/i, `${file}: commit before CI`);
    // Any other step that repeats the CI mark must name its current number.
    const ciBody = [...markdown.matchAll(/(?:repeat|Call) `<task>\/mark (\d+)`/g)].map(match => Number(match[1]));
    assert.ok(ciBody.length > 0 && ciBody.every(number => number === ci + 1), `${file}: CI mark numbers ${ciBody} should be ${ci + 1}`);
    for (const [, number] of markdown.matchAll(/--step (\d+)/g)) assert.equal(Number(number), at(/Run the domain review/) + 1, file);
    assert.match(all[1].title, /PROOF: artifacts\/recipe-acs\.md/, `${file}: step 2 must need the recorded ACs`);
    assert.match(all[1].body.join('\n'), /record-acs\.mjs <task>/, file);
    assert.match(markdown, /domain-diff\.mjs <task> --base <sha>/, file);
    assert.match(markdown, /Never add `Co-Authored-By`/, file);
    assert.match(markdown, /no-rerun\.mjs <task>/, `${file}: uncommitted proof needs its note`);
    assert.match(markdown, /repeat any `NOTICE:` line in the final report/, file);
    if (/(extension|terminal)\.md$/.test(file)) {
      const recorder = at(/sandbox ready gate/i);
      assert.match(all[recorder].body.join('\n'), /check-recorder\.mjs/, `${file}: check the recorder before any build`);
    }
  }
});
