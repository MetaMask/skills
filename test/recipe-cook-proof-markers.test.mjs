import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const cook = fileURLToPath(new URL('../domains/agentic/skills/recipe-cook/', import.meta.url));
const mobileTesting = fileURLToPath(new URL('../domains/testing/skills/mobile-testing/', import.meta.url));
const markdownFiles = folder => readdirSync(folder, { recursive: true }).filter(file => file.endsWith('.md')).map(file => path.join(folder, file));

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

test('a template whose step declares the run folder says to repeat that mark after a rerun', () => {
  let checked = 0;
  for (const file of markdownFiles(templates)) {
    const all = steps(readFileSync(file, 'utf8'));
    const run = all.findIndex(({ title }) => title.includes('[PROOF: artifacts/recipe-runs]'));
    if (run === -1) continue;
    checked += 1;
    const later = all.slice(run + 1).flatMap(({ body }) => body).join('\n');
    const rule = later.match(/After any rerun, even of an unchanged recipe, run `(?:<task>|\{\{TASK_DIR\}\})\/mark (\d+)` again/);
    assert.equal(Number(rule?.[1]), run + 1, `${file}: completion refuses a run newer than the mark of step ${run + 1}`);
  }
  assert.equal(checked, 9);
});

// The required fields of each kind, from @farmslot/protocol contracts/learnings.
const LEARNING_FIELDS = {
  add: ['evidence', 'examined', 'confirmation'],
  edit: ['evidence', 'family', 'confirmation'],
  retire: ['evidence', 'family', 'confirmation'],
  'recipe-broken': ['recipe', 'failed'],
  'recipe-missing': ['criterion', 'searched'],
  workflow: [],
};

test('every learnings step shows the exact Learnings v1 fields of each kind', () => {
  const files = markdownFiles(templates).filter(file => !/qa[\\/]pr\./.test(file));
  assert.equal(files.length, 9);
  for (const file of files) {
    const [, block] = steps(readFileSync(file, 'utf8')).at(-1).body.join('\n').match(/```md\n([\s\S]*?)\n {2}```/) ?? [];
    assert.ok(block, `${file}: the last step must show the format`);
    const lines = block.split('\n').map(line => line.slice(2));
    assert.equal(lines[0], '# Learnings v1', file);
    const shown = {};
    for (const line of lines.slice(1)) {
      const kind = line.match(/^- ([a-z-]+): \S/)?.[1];
      if (kind) shown[kind] = [];
      else Object.values(shown).at(-1).push(line.match(/^ {2}([a-z]+): \S/)[1]);
    }
    assert.deepEqual(shown, LEARNING_FIELDS, file);
  }
});

test('Mobile Jest commands run without Watchman and exit when done', () => {
  const files = [...markdownFiles(mobileTesting), ...markdownFiles(path.join(cook, 'references/mobile-testing'))]
    .filter(file => !file.endsWith('pr-description-template.md')); // Text for a PR body, not a command.
  let commands = 0;
  for (const file of files) {
    const text = readFileSync(file, 'utf8').replace(/\\\n/g, ' ');
    for (const [command] of text.matchAll(/yarn (?:jest|test:unit(?::coverage)?)\b[^`\n]*/g)) {
      commands += 1;
      assert.match(command, /--watchman=false/, `${file}: ${command}`);
      assert.equal(/--forceExit/.test(command), !/--watch(?!man)/.test(command), `${file}: ${command}`);
    }
  }
  assert.ok(commands >= 30, `found ${commands}`);
  assert.match(readFileSync(path.join(cook, 'references/proof-rules-mobile.md'), 'utf8'), /Mobile Jest runs?[^.]*`--watchman=false --forceExit`/);
});

test('domain docs open only after domain-diff asks for the review', () => {
  for (const platform of ['core', 'extension', 'mobile', 'terminal']) {
    assert.match(
      readFileSync(path.join(cook, `references/proof-rules-${platform}.md`), 'utf8'),
      /Do not read a domain's docs[^\n]*only after `domain-diff\.mjs` prints `REVIEW:`/,
      platform,
    );
  }
  assert.match(readFileSync(path.join(cook, 'references/team-libraries.md'), 'utf8'), /Only `REVIEW:` opens the domain's review material/);
});

test('dev and fix-bug templates check AC verdicts at the recipe run, order ui.wait_for after an input, and leave passing recipes alone', () => {
  const files = markdownFiles(templates).filter(file => /^(dev|fix-bug)[\\/]/.test(path.relative(templates, file)));
  assert.equal(files.length, 8);
  for (const file of files) {
    const all = steps(readFileSync(file, 'utf8'));
    const one = pattern => {
      const found = all.filter(({ title }) => pattern.test(title));
      assert.equal(found.length, 1, `${file}: ${pattern} matched ${found.length} steps`);
      return found[0];
    };
    const run = one(/\. Run the (recorded recipe|recipe and inspect|recorded after recipe|required recipe)/);
    const coverage = one(/Record coverage and per-AC/);
    assert.ok(all.indexOf(run) < all.indexOf(one(/Self-review/)), `${file}: the run precedes review`);
    // Last in its step, so it reads the verdicts of the run above it.
    assert.match(run.body.at(-1), /^ {2}Before marking this step, run `[^`]*acceptance-cli <task> list`\..*`null`, `missing`, `weak` or `failed`.*rerun now/, file);
    assert.match(coverage.body.join('\n'), /never rewrite or rerun a passing recipe for a `short`, `composed` or `parameterized` warning/, file);
    const drafts = all.filter(({ title }) => /\. (Draft the (baseline )?recipe|Write the fixed-behavior after recipe)/.test(title));
    assert.equal(drafts.length, /fix-bug[\\/](extension|mobile|terminal)/.test(file) ? 2 : 1, file);
    for (const { title, body } of drafts) assert.match(body.join('\n'), /`ui\.wait_for` proves an AC only after an earlier input action.*navigation does not count/, `${file}: ${title}`);
  }
});

test('proof rules split by platform stay under 15KB each and name every input action the engine accepts before a ui.wait_for proof', () => {
  for (const file of ['proof-rules.md', 'proof-rules-core.md', 'proof-rules-extension.md', 'proof-rules-mobile.md', 'proof-rules-terminal.md']) {
    const bytes = Buffer.byteLength(readFileSync(path.join(cook, 'references', file), 'utf8'), 'utf8');
    assert.ok(bytes < 15000, `${file} is ${bytes} bytes; must stay strictly under 15KB`);
  }
  assert.match(readFileSync(path.join(cook, 'references/proof-rules.md'), 'utf8'), /^## Coverage and finish$/m);
  for (const platform of ['core', 'extension', 'mobile', 'terminal']) {
    const rules = readFileSync(path.join(cook, `references/proof-rules-${platform}.md`), 'utf8');
    const section = heading => rules.split(`### ${heading}\n`)[1]?.split('\n### ')[0] ?? '';
    // PROOF_INPUT_ACTIONS in the harness runner's evidence/assertions.
    const listed = section('`ui.wait_for` needs an earlier input').split('\n').find(line => line.includes('counts a passing'));
    assert.deepEqual([...listed.split('same run:')[1].matchAll(/`(ui\.\w+)`/g)].map(([, action]) => action).sort(),
      ['ui.drag', 'ui.key_press', 'ui.long_press', 'ui.press', 'ui.set_input', 'ui.swipe'], platform);
    assert.match(listed, /Navigation[^.]*do not count/, platform);
    assert.match(section('Verdict check after the run'), /Before marking the recipe-run step, run `[^`]*acceptance-cli <task> list`/, platform);
    assert.match(rules, /shape scores[^\n]*never rewrite or rerun a passing recipe/i, platform);
  }
  const skill = readFileSync(path.join(cook, 'skill.md'), 'utf8');
  assert.match(skill, /proves an AC only after an earlier input action[^\n]*navigation does not count/);
  assert.match(skill, /never rewrite or rerun a passing recipe for a `short`, `composed` or `parameterized` warning/);
  assert.match(skill, /`Read` tool \(never `cat`\)/);
});

test('testnet is the default network, and every mainnet instruction sits under the opt-in condition', () => {
  const skill = readFileSync(path.join(cook, 'skill.md'), 'utf8');
  const lines = skill.split('\n## Mainnet rule\n')[1].split('\n## ')[0].split('\n').filter(Boolean);
  assert.match(lines[0], /^- \*\*Testnet is the default\.\*\* Set `network: testnet`.*Never switch to mainnet or set `network: mainnet` unless the task or dispatch explicitly requests mainnet AND the operator opt-in is enabled/);
  const scope = lines.findIndex(line => /^- \*\*Only when mainnet is explicitly requested and opted in \(`PERPS_ALLOW_MAINNET_WRITES=1`; Core also accepts `CORE_PERPS_ALLOW_MAINNET_WRITES=1`\)\*\*/.test(line));
  assert.ok(scope > 0);
  // An instruction to use mainnet: only as an indented child of the conditional bullet.
  const nested = lines.slice(scope + 1).findIndex(line => !line.startsWith('  - '));
  assert.equal(nested, 4, 'shared limits, Mobile, Extension and Core');
  const outside = [...lines.slice(1, scope), ...lines.slice(scope + 1 + nested)];
  for (const line of outside) assert.doesNotMatch(line, /network(: |=)mainnet|to mainnet/, line);
  // Nowhere else in Cook or Recipe QA docs.
  const qa = path.join(cook, '../recipe-qa');
  const elsewhere = [...markdownFiles(cook), ...markdownFiles(qa)].filter(file => file !== path.join(cook, 'skill.md'));
  for (const file of elsewhere) assert.doesNotMatch(readFileSync(file, 'utf8'), /network"?(: ?"?|=)mainnet|(switch|toggle)[^.\n]* to mainnet/i, file);
});

test('every AC needs an observable outcome, exact citations and an honest class, with no proof shortcuts', () => {
  const rule = readFileSync(path.join(cook, 'skill.md'), 'utf8').split('\n').find(line => line.startsWith('| AC proof |')) ?? '';
  assert.match(rule, /observable outcome.*negative control.*artifacts\/recipe\.json`.*recipe-runs\/<attempt>\/trace\.json/);
  assert.deepEqual([...rule.matchAll(/`(\w+)` \(/g)].map(([, name]) => name), ['observed_behavior', 'controlled_probe', 'tests_only', 'unverified']);
  assert.match(rule, /Never use `app\.status` alone.*`hasTotals`.*never silently substitute Jest or downgrade `proofMode`/);
  for (const platform of ['core', 'extension', 'mobile', 'terminal']) {
    assert.match(
      readFileSync(path.join(cook, `references/proof-rules-${platform}.md`), 'utf8'),
      /recipe-coverage\.md` with one row per AC[^\n]*Cook's `AC proof` rule/,
      platform,
    );
  }
});

test('self-review on every client and review-pr follow each AC citation and block proof shortcuts', () => {
  const section = (file, heading) => readFileSync(file, 'utf8').split(`\n## ${heading}\n`)[1]?.split('\n## ')[0] ?? '';
  const shortcuts = /`app\.status` alone.*`hasTotals`.*none of its cited nodes asserts.*silent Jest fallback or `proofMode` downgrade, or no observable outcome/;
  for (const platform of ['core', 'extension', 'mobile', 'terminal']) {
    const self = section(path.join(cook, `references/proof-rules-${platform}.md`), 'Self-review').split('\n').find(line => line.includes("verify every AC's proof")) ?? '';
    assert.match(self, /^- On all four clients, Core included.*`artifacts\/recipe\.json`.*`trace\.json`.*Block, then fix and rerun proof/, platform);
    assert.match(self, shortcuts, platform);
    assert.match(self, /`tests_only` or `unverified` entries stay recorded as gaps, never `PROVEN`/, platform);
  }
  const reasoning = path.join(cook, '../../../pr-workflow/skills/review-pr/references/reasoning.md');
  const review = section(reasoning, '5. Match evidence to the claim').split('\n').find(line => line.includes('recipe.json')) ?? '';
  assert.match(review, /trace\.json`.*allowed read tools.*Report a `HIGH` finding/);
  assert.match(review, shortcuts);
  assert.match(review, /`unverified` classification stays an open gap, not a `HIGH` finding.*`unavailable`; never run a disallowed shell command/);
});

const proofRulesFor = platform => readFileSync(path.join(cook, `references/proof-rules-${platform}.md`), 'utf8');
const ruleSection = (heading, platform = 'mobile') =>
  proofRulesFor(platform).split(`### ${heading}\n`)[1]?.split(/\n##+ /)[0] ?? '';

test('every proof-rules section a template names exists in its platform rules file', () => {
  const headingsByFile = new Map(
    ['proof-rules.md', 'proof-rules-core.md', 'proof-rules-extension.md', 'proof-rules-mobile.md', 'proof-rules-terminal.md'].map(file => [
      file,
      new Set([...readFileSync(path.join(cook, 'references', file), 'utf8').matchAll(/^##+ (.+)$/gm)].map(([, heading]) => heading.replace(/`/g, ''))),
    ]),
  );
  for (const file of markdownFiles(templates)) {
    for (const [, rulesFile, cited] of readFileSync(file, 'utf8').matchAll(/\(rules: (proof-rules(?:-[a-z]+)?\.md), ([^)]+)\)/g)) {
      assert.ok(headingsByFile.get(rulesFile)?.has(cited.replace(/`/g, '')), `${file}: no section "${cited}" in ${rulesFile}`);
    }
  }
});

test('Loop 11 P0/P1 evidence and self-review hardening rules are present across platform rules and templates', () => {
  for (const platform of ['core', 'extension', 'mobile', 'terminal']) {
    const text = proofRulesFor(platform);
    assert.match(text, /Remote feature flags.*BOTH flag-off.*flag-on/i, platform);
    assert.match(text, /Clean re-baseline.*`git stash`.*`product-provenance\.json`.*"dirty": false/i, platform);
    assert.match(text, /BEFORE\*\* the final recorded `prove`/i, platform);
    assert.match(text, /Mixed-casing check.*base.*config/i, platform);
    assert.match(text, /Error-path & SDK sequence check.*callback-vs-final-result/i, platform);
    assert.match(text, /Description-vs-diff claim check.*`mark complete`/i, platform);
    assert.match(text, /Use `Read` \(never `cat`\)/, platform);
    if (platform !== 'core') {
      assert.match(text, /Refresh\/reload claims.*marker node plus a screen assertion.*`weak` in `acceptance-cli`/i, platform);
    }
  }
  assert.match(proofRulesFor('extension'), /extension-review-antipatterns\.md.*BEFORE writing Extension regression tests|before writing Extension regression tests.*extension-review-antipatterns\.md/i);
  for (const flow of ['dev', 'fix-bug']) {
    assert.match(
      readFileSync(path.join(templates, flow, 'extension.md'), 'utf8'),
      /Read `temp\/recipe\/runtime\/extension-review-antipatterns\.md` if present BEFORE writing Extension regression tests/,
      flow,
    );
  }
});

test('dev and fix-bug templates keep workers out of harness source, prove in one command and chain marks', () => {
  for (const file of markdownFiles(templates).filter(name => /^(dev|fix-bug)[\\/]/.test(path.relative(templates, name)))) {
    const markdown = readFileSync(file, 'utf8');
    const all = steps(markdown);
    const body = pattern => all.filter(({ title }) => pattern.test(title)).map(step => step.body.join('\n')).join('\n');
    assert.match(markdown.split('\n## ')[0], /same shell command as the next step's first action: `<task>\/mark N && <next command>`\. Never mark a step before it is finished/, file);
    assert.match(body(/Discover loaded harness/), /Do not read harness source \(`dist\/`, `packages\/`, `library\/actions\/`\).*after two failed tries/, file);
    assert.match(body(/Draft the (baseline )?recipe/), /Stay out of harness source/, file);
    assert.match(body(/Run the (recorded recipe|recipe and inspect|recorded after recipe|required recipe)/), /one shell command|same shell command/, file);
    assert.match(body(/Run the (recorded recipe|recipe and inspect|recorded after recipe|required recipe)/), /only the failed nodes/, file);
    if (!file.endsWith('core.md')) assert.match(markdown, /on a rerun, open only the screens your change affects/, file);
  }
});

test('fix-bug templates save the fix before a revert, allow a hidden-bug baseline and ask for a test per AC', () => {
  for (const platform of ['core', 'extension', 'mobile', 'terminal']) {
    const all = steps(readFileSync(path.join(templates, 'fix-bug', `${platform}.md`), 'utf8'));
    const body = pattern => all.find(({ title }) => pattern.test(title)).body.join('\n');
    assert.match(body(/Write regression tests/), /at least one test per AC, or record in TASK\.md why an AC has none/, platform);
    assert.match(body(platform === 'core' ? /Write regression tests/ : /after recipe and plan it/), /[Ss]ave the fix.*commit it with its tests, or `git add` both when commits are not authorized/, platform);
    if (platform !== 'core') assert.match(body(/Run the recorded baseline/), /do not exit as not reproduced.*reverted build-mode change or a failing test/, platform);
  }
});

test('fix-bug UI templates and proof-rules keep step 9 marker commits intact while requiring clean dirty: false baselines when commits are forbidden', () => {
  for (const platform of ['mobile', 'terminal']) {
    const markdown = readFileSync(path.join(templates, 'fix-bug', `${platform}.md`), 'utf8');
    const all = steps(markdown);
    const step9 = all.find(({ title }) => /reproduction marker/i.test(title));
    assert.ok(step9, `${platform}: missing reproduction marker step`);
    const step9Body = step9.body.join('\n');
    assert.match(step9Body, /When commits are authorized.*debug\(<ticket>\): add reproduction marker/, platform);
    assert.match(step9Body, /When commits are forbidden.*revert\/remove the uncommitted marker before step 11.*`dirty: false`/, platform);
    assert.match(step9Body, /visibly reproduces on-screen with unambiguous native\/UI proof.*`dirty: false`.*without leaving an uncommitted marker/, platform);
    assert.match(markdown, /When commits are authorized,.*chore\(<ticket>\): remove reproduction marker.*separately from and before the fix commit/, platform);
  }
  for (const platform of ['mobile', 'extension', 'terminal']) {
    const all = steps(readFileSync(path.join(templates, 'fix-bug', `${platform}.md`), 'utf8'));
    const baseline = all.find(({ title }) => /Run the recorded baseline/.test(title)).body.join('\n');
    assert.match(baseline, /`dirty: false` provenance/, platform);
    assert.match(baseline, /when commits are forbidden/i, platform);
  }
  const bugFixing = ruleSection('Bug fixing', 'mobile');
  assert.match(bugFixing, /debug\(<ticket>\): add reproduction marker.*chore\(<ticket>\): remove reproduction marker.*before the fix commit/);
  assert.match(bugFixing, /When commits are forbidden.*dirty: true.*revert\/remove the uncommitted marker before running the baseline.*dirty: false/);
  assert.match(bugFixing, /visibly reproduces on-screen with unambiguous native\/UI proof.*dirty: false.*without leaving an uncommitted marker/);
});

test('the documented revert check brings back every fix file, committed or only staged', t => {
  const command = ruleSection('Revert check').match(/`(git restore --source=[^`]+)`/)[1];
  for (const committed of [true, false]) {
    const repo = mkdtempSync(path.join(os.tmpdir(), 'mms-revert-'));
    t.after(() => rmSync(repo, { recursive: true, force: true }));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd: repo, encoding: 'utf8' });
    const read = file => (existsSync(path.join(repo, file)) ? readFileSync(path.join(repo, file), 'utf8') : null);
    const state = () => ['edited', 'added'].map(read);
    git('init', '-q');
    writeFileSync(path.join(repo, 'edited'), 'bug');
    git('add', '.');
    git('commit', '-qm', 'before');
    writeFileSync(path.join(repo, 'edited'), 'fix');
    writeFileSync(path.join(repo, 'added'), 'new');
    git('add', '-A');
    if (committed) git('commit', '-qm', 'fix');
    const parts = command
      .replace('<before-fix>', committed ? 'HEAD~1' : 'HEAD')
      .replaceAll('<fix files>', 'edited added')
      .replace('<run the recipe or test>', 'false')
      .split('; ');
    assert.equal(parts.length, 3);
    // Interrupted after the revert, then restored by the last part alone.
    execFileSync('sh', ['-c', parts[0]], { cwd: repo });
    assert.deepEqual(state(), ['bug', null]);
    execFileSync('sh', ['-c', parts[2]], { cwd: repo });
    assert.deepEqual(state(), ['fix', 'new']);
    execFileSync('sh', ['-c', parts.join('; ')], { cwd: repo });
    assert.deepEqual(state(), ['fix', 'new'], 'a failing run does not stop the restore');
    assert.equal(git('diff', '--', 'edited', 'added'), '');
  }
});

test('the documented proof command prints the status and only the failed nodes', t => {
  const snippet = ruleSection('One command per proof run').match(/```sh\n([\s\S]*?)```/)[1];
  const task = mkdtempSync(path.join(os.tmpdir(), 'mms-proof-run-'));
  t.after(() => rmSync(task, { recursive: true, force: true }));
  mkdirSync(path.join(task, 'artifacts'));
  const trace = path.join(task, 'trace.json');
  writeFileSync(trace, JSON.stringify({ entries: [{ nodeId: 'setup-open', ok: true }, { nodeId: 'ac1-total', ok: false, error: 'expected 2' }] }));
  const prove = (refresh, payload) => {
    writeFileSync(path.join(task, 'mm-harness'), `#!/bin/sh\necho '${JSON.stringify(payload)}'\nexit 1\n`);
    chmodSync(path.join(task, 'mm-harness'), 0o755);
    return spawnSync('bash', ['-c', snippet.replaceAll('<task>', task).replace('<refresh>', refresh)], { encoding: 'utf8' }).stdout;
  };
  // The harness reports the trace path in either place, depending on how the run failed.
  for (const payload of [{ status: 'fail', result: { tracePath: trace } }, { status: 'fail', tracePath: trace }]) {
    const output = prove('true', payload);
    assert.match(output, /"status": "fail"/);
    assert.match(output, /\{"nodeId":"ac1-total","error":"expected 2"\}/);
    assert.doesNotMatch(output, /setup-open/);
  }
  assert.equal(prove('false', {}), '', 'a failed refresh never shows an earlier run');
});

test('steps 1 and 2 are marked before the sandbox starts', () => {
  const skill = readFileSync(path.join(cook, 'skill.md'), 'utf8');
  const startup = skill.split('run the startup sequence in this order')[1].split('\n## ')[0];
  const order = ['mark start`', 'mark 1`', '## Recipe ACs', 'mark 2`', 'scripts/prepare-sandbox <task>', 'mark 3`'].map(text => startup.indexOf(text));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? 0)), String(order));
  assert.match(skill, /^6\. After selection[^\n]*Do not add `--prepare`/m);
  for (const flow of ['dev', 'fix-bug']) {
    for (const platform of ['mobile', 'extension', 'core']) {
      const steps = readFileSync(path.join(templates, flow, `${platform}.md`), 'utf8').split(/^(?=- \[ \] \d+\.)/m);
      const runs = steps.filter(step => step.includes(`scripts/prepare-sandbox <task> --platform ${platform}`));
      assert.deepEqual(runs.map(step => step.slice(6, 8)), ['3.'], `${flow}/${platform}`);
    }
  }
});

test('the recipe entry skills document the Pi command form', () => {
  for (const name of ['recipe-cook', 'recipe-dev', 'recipe-fix-bug', 'recipe-setup']) {
    assert.ok(readFileSync(path.join(cook, '..', name, 'skill.md'), 'utf8').includes(`In Pi, type \`/skill:mms-${name}\``), name);
  }
});
