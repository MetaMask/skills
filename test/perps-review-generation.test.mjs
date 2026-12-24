import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
// A delegation row is a short `- [ ]` title with the verbatim instruction indented under it.
const hasRow = (text, instruction) => { const lines = text.split('\n'); const i = lines.indexOf('  ' + instruction); return i > 0 && lines[i - 1].startsWith('- [ ] '); };

const root = fileURLToPath(new URL('..', import.meta.url));
const OWNED = { mobile: ['app/perps/**'], extension: ['ui/pages/perps/**'], core: ['packages/perps-controller/**'], terminal: ['src/perps/**'] };
const generator = path.join(root, 'domains/perps/skills/perps-review-pr/scripts/materialize-review.mjs');
const PROOF_ROW = /Check the proof behind each AC\n[^\n]*\n[^\n]*recipe\.json[^\n]*trace\.json[^\n]*\n[^\n]*`major` blocking finding[^\n]*`app\.status`[^\n]*`hasTotals`[^\n]*Jest[^\n]*no observable proof/;

test('generated shared and client checks compose through the standard installer without a second catalog', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'perps-checklist-'));
  try {
    const library = path.join(temp, 'library');
    const source = path.join(temp, 'source');
    const skill = path.join(source, 'domains/perps/skills/perps-review-pr');
    mkdirSync(path.join(library, 'review'), { recursive: true });
    const rules = { shared: 'Check shared state', mobile: 'Check native gestures', extension: 'Check background messages', core: 'Check package exports', terminal: 'Check provider boundary' };
    for (const [client, rule] of Object.entries(rules)) {
      writeFileSync(path.join(library, `review/antipatterns${client === 'shared' ? '' : `.${client}`}.md`), `# Rules\n\n## ${rule}\n\nA standing invariant for \`src/**/fees.ts\` spans\ntwo physical lines.\n\n- **Failure case**: Inspect the ${client} failure and its callers.\n  - Preserve this nested example.\n`);
    }
    for (const file of ['parity', 'shared-packages']) writeFileSync(path.join(library, `review/${file}.md`), '# Reference\nContext\n');
    writeFileSync(path.join(library, 'review/report-template.md'), '# Posted review template\n\nCopy this filled example; keep its order and marks.\n');
    writeFileSync(path.join(library, 'owned-paths.json'), JSON.stringify({ domain: 'perps', repos: OWNED }));
    const git = (...args) => execFileSync('git', ['-C', library, ...args], { stdio: 'pipe' });
    git('init'); git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'test: seed review rules');
    mkdirSync(path.join(skill, 'references/templates/review-pr'), { recursive: true });
    writeFileSync(path.join(skill, 'references/templates/review-pr/old.md'), 'old duplicate');
    const generate = (...extra) => execFileSync(process.execPath, [generator, '--library', library, '--out', skill, ...extra], { encoding: 'utf8', stdio: 'pipe' });
    generate(); generate('--check');
    assert.equal(existsSync(path.join(skill, 'references/templates/review-pr/old.md')), false);
    assert.match(readFileSync(path.join(skill, 'references/shared.md'), 'utf8'), /two physical lines/);
    assert.match(readFileSync(path.join(skill, 'references/shared.md'), 'utf8'), /  - Preserve this nested example/);
    for (const [client, repo] of Object.entries({ mobile: 'metamask-mobile', extension: 'metamask-extension', core: 'core', terminal: 'va-mmcx-terminal' })) {
      const target = path.join(temp, client); mkdirSync(target);
      execFileSync('bash', [path.join(root, 'tools/install'), '--source', source, '--target', target, '--repo', repo, '--domain', 'none', '--include', 'perps-review-pr'], { stdio: 'pipe' });
      const installed = path.join(target, '.agents/skills/mms-perps-review-pr');
      const body = readFileSync(path.join(installed, 'SKILL.md'), 'utf8');
      assert.ok(body.includes(rules.shared)); assert.ok(body.includes(rules[client]));
      assert.ok(body.includes("`src/**/fees.ts`"), "scan summaries preserve recursive glob paths");
      assert.ok(body.includes('artifacts/ticket-context.md'), `${repo}: consumes frozen ticket context before live Jira lookup`);
      assert.match(body, /In an isolated or blind eval task, never read a sibling `\*-ref\/` checkout[^\n]*NOT_CHECKED[^\n]*Otherwise, use the reference checkouts/, `${repo}: blind evals read no reference checkout`);
      assert.match(body, PROOF_ROW, `${repo}: reviews the proof behind each AC`);
      assert.ok(body.includes('Concrete Production Trigger Gate'), `${repo}: includes concrete production trigger gate`);
      assert.ok(body.includes('Severity calibration'), `${repo}: includes severity calibration`);
      assert.ok(body.includes('Follow-up / re-review convergence'), `${repo}: includes follow-up convergence guidance`);
      assert.ok(body.includes('Docs and suppression bookkeeping stay non-blocking'), `${repo}: docs wording and suppression relocation stay non-blocking`);
      assert.ok(body.includes('zero net new suppressions is bookkeeping'), `${repo}: suppression relocation compares net entries per rule`);
      assert.ok(body.includes('Round 2+ Scope Lock'), `${repo}: includes round 2+ scope lock`);
      assert.ok(body.includes('Round 3+ Convergence Gate'), `${repo}: includes round 3+ convergence gate`);
      for (const other of Object.keys(rules).filter(x => x !== client && x !== 'shared')) assert.ok(!body.includes(rules[other]));
      assert.equal((body.match(/## Verdict and handoff/g) || []).length, 1);
      for (const [, file, anchor] of body.matchAll(/See (references\/[^#\s]+)#([^\s]+)/g)) {
        assert.ok(readFileSync(path.join(installed, file), 'utf8').includes(`id="${anchor}"`), `${repo}: broken criterion link`);
      }
      const analyzer = path.join(temp, client + '.md');
      generate('--analyzer-out', analyzer, '--client', client);
      const inline = readFileSync(analyzer, 'utf8');
      assert.ok(inline.includes(`Inspect the ${client} failure`));
      assert.ok(inline.includes('artifacts/ticket-context.md'));
      assert.match(inline, PROOF_ROW);
      assert.ok(inline.includes('Concrete Production Trigger Gate'));
      assert.ok(inline.includes('Severity calibration'));
      assert.ok(inline.includes('Follow-up / re-review convergence'));
      assert.ok(inline.includes('Docs and suppression bookkeeping stay non-blocking'));
      assert.ok(inline.includes('Round 2+ Scope Lock'));
      assert.ok(inline.includes('Round 3+ Convergence Gate'));
      assert.ok(!inline.includes('See references/'));
    }
    writeFileSync(path.join(skill, 'references/mobile.md'), 'stale');
    assert.throws(() => generate('--check'), /stale/);
    generate();
    writeFileSync(path.join(library, 'review/antipatterns.mobile.md'), '# changed');
    assert.throws(() => generate(), /Commit the canonical review sources/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('direct delegations and the compact report template survive installation and inline output', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'perps-delegation-'));
  try {
    const library = path.join(temp, 'library');
    const source = path.join(temp, 'source');
    const skill = path.join(source, 'domains/perps/skills/perps-review-pr');
    mkdirSync(path.join(library, 'review'), { recursive: true });
    const skip = 'Skip this delegation when `perps-review-pr` runs as a capability under `pr-workflow/review-pr`; that router already owns specialist routing.';
    const shared = 'Run `domains/testing/skills/test-i18n-usage` by name when locale assertions change. ' + skip;
    const mobile = 'Run `domains/testing/skills/mobile-testing` by name for application behavior or test changes. ' + skip;
    const extension = 'Run `domains/testing/skills/extension-testing` by name for application behavior or test changes. ' + skip;
    writeFileSync(path.join(library, 'review/antipatterns.md'), '# Shared\n\n## Locale checks\n\n> Delegate: ' + shared + '\n\n- **Perps invariant**: Preserve financial units.\n');
    for (const [client, delegation] of [['mobile', mobile], ['extension', extension], ['core', null], ['terminal', null]]) {
      // Pack family ids are unique across files, so families with a body get distinct titles.
      writeFileSync(path.join(library, `review/antipatterns.${client}.md`), `# Rules\n\n## ${delegation ? 'Client' : client} checks\n\n` + (delegation ? '> Delegate: ' + delegation + '\n' : 'Keep the client contract.\n'));
    }
    for (const name of ['parity', 'shared-packages']) writeFileSync(path.join(library, `review/${name}.md`), '# Reference\n');
    const report = '# Posted review template\n\nCopy the filled example; keep its order and marks.\n\nVERDICT: REQUEST_CHANGES\n\n<details>\n<summary>Details for agents</summary>\n\nFull ledger: artifacts/review-ledger.md\n\n</details>\n';
    writeFileSync(path.join(library, 'review/report-template.md'), report);
    writeFileSync(path.join(library, 'owned-paths.json'), JSON.stringify({ domain: 'perps', repos: OWNED }));
    const git = (...args) => execFileSync('git', ['-C', library, ...args], { stdio: 'pipe' });
    git('init'); git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'test: seed delegated review rules');
    execFileSync(process.execPath, [generator, '--library', library, '--out', skill], { stdio: 'pipe' });
    const target = path.join(temp, 'mobile'); mkdirSync(target);
    execFileSync('bash', [path.join(root, 'tools/install'), '--source', source, '--target', target, '--repo', 'metamask-mobile', '--domain', 'none', '--include', 'perps-review-pr'], { stdio: 'pipe' });
    const installed = path.join(target, '.agents/skills/mms-perps-review-pr');
    const body = readFileSync(path.join(installed, 'SKILL.md'), 'utf8');
    for (const delegation of [shared, mobile]) assert.ok(hasRow(body, delegation), delegation);
    assert.equal(body.includes('> Delegate:'), false);
    assert.equal(readFileSync(path.join(installed, 'references/report-template.md'), 'utf8'), report);
    assert.ok(body.includes('Write artifacts/review.md from references/report-template.md; full ledger to artifacts/review-ledger.md'));
    assert.ok(body.includes('Copy this template'));
    assert.ok(body.includes('keep its order and marks'));
    assert.equal(body.includes('COMMENT is only for a draft'), false);
    assert.equal(body.includes('Summary, Criteria outcomes, Findings, Evidence'), false);
    assert.equal(body.includes('Client checks:'), false, 'a delegation-only section is an action, not an empty criterion family');
    const inline = path.join(temp, 'inline.md');
    execFileSync(process.execPath, [generator, '--library', library, '--out', skill, '--analyzer-out', inline, '--client', 'mobile'], { stdio: 'pipe' });
    const analyzer = readFileSync(inline, 'utf8');
    for (const delegation of [shared, mobile]) assert.ok(hasRow(analyzer, delegation), delegation);
    assert.ok(analyzer.includes(report));
    assert.ok(analyzer.includes('the posted review template below'));
    assert.ok(analyzer.includes('a separate full-ledger section of the analyzer response'));
    assert.equal(analyzer.includes('from references/report-template.md'), false);
    const extensionBody = readFileSync(path.join(skill, 'repos/metamask-extension.md'), 'utf8');
    assert.ok(hasRow(extensionBody, extension), extension);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

// The machine-readable rule pack (ADR-0073 Amendment 1) lists every criterion family with
// the clients whose review carries it, so a hosted review can mark a family it does not
// select without inventing checklist rows: each family in a client's scope must already
// own exactly one step of that client's installed checklist.
test('the rule pack lists every family, scoped to the clients whose checklist carries it', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'perps-pack-'));
  try {
    const library = path.join(temp, 'library');
    const source = path.join(temp, 'source');
    const skill = path.join(source, 'domains/perps/skills/perps-review-pr');
    mkdirSync(path.join(library, 'review'), { recursive: true });
    writeFileSync(path.join(library, 'review/antipatterns.md'), '# Shared\n\n## Blocking review checks\n\nEvery confirmed violation blocks.\n\n## Shared state\n\nKeep shared state in Core.\n\n- **Client copy**: A client recomputes Core state.\n- **Stale read**: A client reads state before hydration.\n');
    for (const client of ['mobile', 'extension', 'core', 'terminal'])
      writeFileSync(path.join(library, `review/antipatterns.${client}.md`), `# Rules\n\n## ${client} boundary\n\nKeep the ${client} boundary.\n\n- **${client} leak**: The ${client} client crosses its boundary.\n`);
    for (const file of ['parity', 'shared-packages']) writeFileSync(path.join(library, `review/${file}.md`), '# Reference\n');
    writeFileSync(path.join(library, 'review/report-template.md'), '# Posted review template\n');
    writeFileSync(path.join(library, 'owned-paths.json'), JSON.stringify({ domain: 'perps', repos: OWNED }));
    const git = (...args) => execFileSync('git', ['-C', library, ...args], { stdio: 'pipe' });
    git('init'); git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'test: seed pack rules');
    const revision = git('rev-parse', 'HEAD').toString().trim();
    execFileSync(process.execPath, [generator, '--library', library, '--out', skill], { stdio: 'pipe' });
    execFileSync(process.execPath, [generator, '--library', library, '--out', skill, '--check'], { stdio: 'pipe' });

    const pack = JSON.parse(readFileSync(path.join(skill, 'references/pack.json'), 'utf8'));
    assert.equal(pack.schemaVersion, 1);
    assert.equal(pack.id, 'perps');
    assert.deepEqual(pack.source, { repository: 'MetaMask/experimental-metamask-recipe-perps', revision });
    const byId = Object.fromEntries(pack.families.map(family => [family.id, family]));
    assert.deepEqual(Object.keys(byId).sort(), ['blocking-review-checks', 'core-boundary', 'extension-boundary', 'mobile-boundary', 'shared-state', 'terminal-boundary']);
    assert.deepEqual(byId['shared-state'], {
      id: 'shared-state', title: 'Shared state', file: 'references/shared.md',
      areas: { paths: OWNED }, status: 'active', class: 'blocking',
      rules: [{ label: 'Client copy', why: 'pre-0073' }, { label: 'Stale read', why: 'pre-0073' }],
    });
    // A family written as prose is one rule named by its title. The blocking policy applies
    // to every diff, so no path gates it.
    assert.deepEqual(byId['blocking-review-checks'].rules, [{ label: 'Blocking review checks', why: 'pre-0073' }]);
    assert.deepEqual(byId['blocking-review-checks'].areas, { always: true });
    assert.equal(byId['blocking-review-checks'].clients, undefined);
    assert.deepEqual(byId['core-boundary'], {
      id: 'core-boundary', title: 'core boundary', file: 'references/core.md',
      areas: { paths: { core: OWNED.core } }, status: 'active', class: 'blocking', clients: ['core'],
      rules: [{ label: 'core leak', why: 'pre-0073' }],
    });

    for (const [client, repo] of Object.entries({ mobile: 'metamask-mobile', extension: 'metamask-extension', core: 'core', terminal: 'va-mmcx-terminal' })) {
      const target = path.join(temp, client); mkdirSync(target);
      execFileSync('bash', [path.join(root, 'tools/install'), '--source', source, '--target', target, '--repo', repo, '--domain', 'none', '--include', 'perps-review-pr'], { stdio: 'pipe' });
      const installed = path.join(target, '.agents/skills/mms-perps-review-pr');
      assert.deepEqual(JSON.parse(readFileSync(path.join(installed, 'references/pack.json'), 'utf8')), pack, `${repo}: the installed pack is the generated one`);
      const steps = readFileSync(path.join(installed, 'SKILL.md'), 'utf8').split(/\n(?=- \[ \] )/);
      for (const family of pack.families) {
        const owners = steps.filter(step => step.includes(`${family.file}#${family.id}`)).length;
        const inScope = !family.clients || family.clients.includes(client);
        assert.equal(owners, inScope ? 1 : 0, `${repo}: ${family.id} should own ${inScope ? 'one step' : 'no step'}`);
      }
    }
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test('a client the pack needs but owned-paths.json lacks is refused', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'perps-pack-owned-'));
  try {
    const library = path.join(temp, 'library');
    mkdirSync(path.join(library, 'review'), { recursive: true });
    writeFileSync(path.join(library, 'review/antipatterns.md'), '# Shared\n\n## Shared state\n\n- **Client copy**: A client recomputes Core state.\n');
    for (const client of ['mobile', 'extension', 'core', 'terminal'])
      writeFileSync(path.join(library, `review/antipatterns.${client}.md`), `# Rules\n\n## ${client} boundary\n\n- **${client} leak**: Crosses its boundary.\n`);
    for (const file of ['parity', 'shared-packages', 'report-template']) writeFileSync(path.join(library, `review/${file}.md`), '# Reference\n');
    const { terminal: _terminal, ...withoutTerminal } = OWNED;
    writeFileSync(path.join(library, 'owned-paths.json'), JSON.stringify({ domain: 'perps', repos: withoutTerminal }));
    const git = (...args) => execFileSync('git', ['-C', library, ...args], { stdio: 'pipe' });
    git('init'); git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'test: seed rules');
    assert.throws(
      () => execFileSync(process.execPath, [generator, '--library', library, '--out', path.join(temp, 'skill')], { stdio: 'pipe' }),
      error => /owned-paths\.json has no paths for terminal, which the pack needs/.test(String(error.stderr)),
    );
  } finally { rmSync(temp, { recursive: true, force: true }); }
});
