#!/usr/bin/env node
// Refuses a TASK.md whose `## Recipe ACs` section is missing or empty, and otherwise copies the
// section to artifacts/recipe-acs.md. Step 2 declares that file as proof, so the step cannot be
// marked when writing the criteria failed.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const taskDir = process.argv[2];
if (!taskDir) {
  console.error('usage: record-acs.mjs <task-dir>');
  process.exit(2);
}

// A refusal must not leave the proof of an earlier run behind.
const proof = path.join(taskDir, 'artifacts', 'recipe-acs.md');
rmSync(proof, { force: true });
if (!existsSync(path.join(taskDir, 'TASK.md'))) {
  console.error(`record-acs: no TASK.md in ${taskDir}`);
  process.exit(2);
}

// The request is quoted in TASK.md, so a heading inside a code fence is not the section. The last
// section wins: notes are appended below the generated document.
let fence = '';
let section;
let criteria = [];
let inside = false;
for (const line of readFileSync(path.join(taskDir, 'TASK.md'), 'utf8').split(/\r?\n/u)) {
  const quoted = fence !== '';
  const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
  if (fence) {
    if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
  } else if (marker) {
    fence = marker[1];
  } else if (/^##? /u.test(line)) {
    inside = /^## Recipe ACs\s*$/u.test(line);
    if (inside) [section, criteria] = [[], []];
    continue;
  }
  if (!inside) continue;
  section.push(line);
  const criterion = !quoted && /^(?:[-*]|\d+[.)])\s+(\S.*)$/u.exec(line);
  if (criterion) criteria.push(criterion[1]);
}

if (criteria.length === 0) {
  console.error(
    section
      ? 'record-acs: `## Recipe ACs` in TASK.md lists no criteria. Add one list item per AC, then run this again.'
      : 'record-acs: TASK.md has no `## Recipe ACs` section; the write may have failed. Write it, then run this again.',
  );
  process.exit(1);
}
if (criteria.some((text) => /^\[[ xX]\]/u.test(text))) {
  console.error('record-acs: write the ACs as plain list items; CHECKLIST.md holds the only checkboxes.');
  process.exit(1);
}

mkdirSync(path.dirname(proof), { recursive: true });
writeFileSync(proof, `## Recipe ACs\n${section.join('\n').trimEnd()}\n`);
console.log(`${criteria.length} recorded:\n${criteria.map((text) => `- ${text}`).join('\n')}`);
