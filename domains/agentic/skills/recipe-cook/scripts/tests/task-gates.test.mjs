import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

function scratch(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'recipe-cook-gates-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function write(root, file, content) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

function recordAcs(task) {
  const result = spawnSync(process.execPath, [script('record-acs.mjs'), task], { encoding: 'utf8' });
  return { ...result, proof: existsSync(path.join(task, 'artifacts/recipe-acs.md')) };
}

test('record-acs refuses a TASK.md whose ACs were never written', (t) => {
  const generated = '# dev: x\n\n## Acceptance Criteria\n\n- registered\n';
  for (const [body, reason] of [
    [generated, /no `## Recipe ACs` section/u],
    [`${generated}\n## Recipe ACs\n\n`, /lists no criteria/u],
    [`${generated}\n## Recipe ACs\n\n## Notes\n- not a criterion\n`, /lists no criteria/u],
    [`${generated}\n\`\`\`text\n## Recipe ACs\n- quoted from the ticket\n\`\`\`\n`, /no `## Recipe ACs` section/u],
    [`${generated}\n## Recipe ACs\n\`\`\`text\n- an example\n\`\`\`\n`, /lists no criteria/u],
    [`${generated}\n## Recipe ACs\n- [ ] a checkbox\n`, /plain list items/u],
  ]) {
    const task = scratch(t);
    write(task, 'TASK.md', body);
    const result = recordAcs(task);
    assert.equal(result.status, 1, body);
    assert.match(result.stderr, reason);
    assert.equal(result.proof, false, 'a refusal must leave step 2 without its proof');
  }
});

test('record-acs keeps the section as the proof of step 2 and prints every AC', (t) => {
  const task = scratch(t);
  write(task, 'TASK.md', '# x\n\n## Recipe ACs\nSummary: y\n- AC-1: first\n  - detail\n2. AC-2: second\n\n## Notes\nlater\n');
  const result = recordAcs(task);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '2 recorded:\n- AC-1: first\n- AC-2: second\n');
  assert.equal(
    readFileSync(path.join(task, 'artifacts/recipe-acs.md'), 'utf8'),
    '## Recipe ACs\nSummary: y\n- AC-1: first\n  - detail\n2. AC-2: second\n',
  );
  write(task, 'TASK.md', '# x\n');
  assert.equal(recordAcs(task).proof, false, 'a failed rerun must not keep the earlier proof');
  write(task, 'artifacts/recipe-acs.md', 'earlier\n');
  rmSync(path.join(task, 'TASK.md'));
  assert.equal(recordAcs(task).proof, false, 'neither must a missing TASK.md');
});

// A checkout on a task branch, with the installed Perps review skill and no remote.
function checkout(t, { domain = 'perps', skill = true } = {}) {
  const root = scratch(t);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };
  delete env.FARMSLOT_CI_BASE_REF;
  const git = (...args) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
      env,
      encoding: 'utf8',
      stdio: 'pipe',
    });
  git('init', '-q', '-b', 'main');
  write(root, '.gitignore', 'temp/\n.agents/\n');
  write(root, 'ui/send/amount.ts', 'one\n');
  write(root, 'src/app/order/form.ts', 'one\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('checkout', '-qb', 'task');
  write(root, 'temp/task/inputs/handoff.json', JSON.stringify(domain ? { domain } : {}));
  if (skill) {
    write(root, '.agents/skills/mms-perps-review-pr/SKILL.md', 'x\n');
    const owned = new URL('../../../../../perps/skills/perps-review-pr/references/owned-paths.json', import.meta.url);
    write(root, '.agents/skills/mms-perps-review-pr/references/owned-paths.json', readFileSync(owned, 'utf8'));
  }
  const run = (args = [], extra = {}) => {
    const result = spawnSync(process.execPath, [script('domain-diff.mjs'), path.join(root, 'temp/task'), ...args], {
      cwd: root,
      env: { ...env, ...extra },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  return { root, git, run, write: (file, content) => write(root, file, content) };
}

test('domain-diff skips the domain checklist only when nothing of the domain changed', (t) => {
  const f = checkout(t);
  f.write('ui/send/amount.ts', 'two\n');
  f.write('ui/send/amount.test.ts', 'new\n');
  assert.match(f.run(), /^N\/A: diff touches no perps files \(2 changed since [0-9a-f]{12}\)$/u);
  f.git('add', '.');
  assert.match(f.run(), /^N\/A: /u);
  f.git('commit', '-qm', 'send');
  assert.match(f.run(), /^N\/A: /u);
});

test('domain-diff requires the checklist for any domain change, committed or not', (t) => {
  const changes = {
    'an owned file that does not name the domain': (f) => f.write('src/app/order/form.ts', 'two\n'),
    'an untracked domain file': (f) => f.write('ui/pages/perps/index.ts', 'x\n'),
    'a file moved out of the domain': (f) => f.git('mv', 'src/app/order/form.ts', 'ui/send/form.ts'),
    'a shared file whose changed line names the domain': (f) => f.write('ui/send/amount.ts', 'usePerpsPrice()\n'),
    'a removed line that starts with two dashes': (f) => {
      f.write('ui/send/q.sql', '-- perps\n');
      f.git('add', '.');
      f.git('commit', '-qm', 'sql');
      f.git('branch', '-qf', 'main');
      f.write('ui/send/q.sql', '\n');
    },
    'a value inside a shared declaration that names the domain': (f) => {
      const limits = (value) => `export const perpsLimits = {\n${'  other: 1,\n'.repeat(8)}  maxLeverage: ${value},\n};\n`;
      f.write('ui/send/settings.ts', limits(20));
      f.git('add', '.');
      f.git('commit', '-qm', 'settings');
      f.git('branch', '-qf', 'main');
      f.write('ui/send/settings.ts', limits(40));
    },
    'a shared file whose diff Git suppresses': (f) => {
      f.write('.gitattributes', '*.ts -diff\n');
      f.write('ui/send/amount.ts', 'usePerpsPrice()\n');
    },
    'an untracked shared file that names the domain': (f) => f.write('ui/send/new.ts', 'usePerpsPrice()\n'),
  };
  for (const [name, change] of Object.entries(changes)) {
    const f = checkout(t);
    change(f);
    assert.match(f.run(), /^REVIEW: /u, name);
    f.git('add', '.');
    f.git('commit', '-qm', 'change');
    assert.match(f.run(), /^REVIEW: /u, `${name}, committed`);
  }
});

// The words come from metamask-extension #48422 and #48456, which are Pay changes.
const PAY = 'ui/pages/confirmations/hooks/pay/useMetrics.ts';
const PAY_LINES = [
  '  TransactionType.perpsLighterDeposit,',
  "  [TransactionType.perpsLighterDepositAndOrder]: 'perps',",
  "  presented: 'perps',",
  "  [T.perpsDeposit, 'crypto', 'perps'],",
  "  const p = run(T.perpsWithdraw, 'crypto');",
  "  [PaymentOverride.PerpsLighter]: 'perps',",
  "import { useIsMoneyAccountPerpsNavigation } from './useIsMoneyAccountPerpsNavigation';",
  "import { isPerpsWithdrawTransaction } from '../../shared/lib/transactions.utils';",
  '    isMoneyAccountPerpsDeposit,',
  '  // Same-token deposits and Perps withdrawals require a quote',
  '      confirmation: genPerpsDeposit(perpsDepositMeta.id),',
];

test('domain-diff skips Pay and Confirmations files that only name Perps transaction types', (t) => {
  for (const file of [PAY, 'app/scripts/lib/transaction/metrics-builders/pay.ts', 'app/components/Views/confirmations/constants/pay.ts']) {
    const f = checkout(t);
    f.write(file, `${PAY_LINES.join('\n')}\n`);
    assert.match(f.run(), /^N\/A: diff touches no perps files/u, `${file}, untracked`);
    f.git('add', '.');
    assert.match(f.run(), /^N\/A: /u, `${file}, staged`);
    f.git('commit', '-qm', 'pay');
    assert.match(f.run(), /^N\/A: /u, `${file}, committed`);
  }
});

test('domain-diff skips a Pay change next to an unchanged Perps condition, not a change to it', (t) => {
  const source = (ready, cap) => `const notReady =\n  isPerpsWithdrawTransaction(tx) &&\n  ${ready};\nif (type === TransactionType.perpsDeposit) {\n  open();\n}\nconst cap = isPerpsWithdrawTransaction(tx) ? ${cap} : 1;\n`;
  for (const [change, expected] of [[source('quoted', 2), /^N\/A: /u], [source('loaded', 3), /^REVIEW: /u]]) {
    const f = checkout(t);
    f.write(PAY, source('loaded', 2));
    f.git('add', '.');
    f.git('commit', '-qm', 'pay');
    f.git('branch', '-qf', 'main');
    f.write(PAY, change);
    assert.match(f.run(), expected);
  }
});

test('domain-diff still requires the checklist when a Pay change reaches Perps code', (t) => {
  const reaches = {
    'a Perps limit': [PAY, 'const perpsWithdrawalLimit = 5000;'],
    'a Perps deposit rule': [PAY, 'const isPerpsDepositLimitReached = amount > 5000;'],
    'a changed limit behind a predicate': [PAY, 'const max = isPerpsWithdrawTransaction(tx) ? 5000 : 10000;'],
    'a changed condition on the type': [PAY, 'if (type === TransactionType.perpsDeposit) return null;'],
    'the same condition reversed': [PAY, 'if (T.perpsDeposit !== type) return null;'],
    'a predicate that ends a condition': [PAY, '      || isMoneyAccountPerpsDeposit)'],
    'a case for the type': [PAY, '    case TransactionType.perpsDeposit:'],
    'a lookup in a list of types': [PAY, 'if ([TransactionType.perpsDeposit].includes(type)) return null;'],
    'a lookup of the type': [PAY, 'if (types.has(T.perpsDeposit)) return null;'],
    'a number for the type': [PAY, '  [TransactionType.perpsDeposit]: 5000,'],
    'a new product in an eligibility list': [PAY, "if (['swap', 'perps'].includes(product)) return null;"],
    'a condition on the product': [PAY, "if (product === 'perps') return null;"],
    'a call with the product': [PAY, "navigate(ROUTE, 'perps');"],
    'user-facing copy': [PAY, "const title = 'Perps deposit failed';"],
    'a Perps hook': [PAY, 'const status = usePerpsDepositStatus();'],
    'a Perps selector': [PAY, 'useSelector(selectPerpsWithdrawal);'],
    'the Perps controller': [PAY, 'Engine.context.PerpsController.deposit();'],
    'a Perps import path': [PAY, "import { x } from '../../../perps/utils';"],
    'a Perps package': [PAY, "import { x } from '@metamask/perps-controller';"],
    'a Perps-owned confirmations file': ['ui/pages/confirmations/components/perps-confirmations/a.ts', 'x'],
    'the same words outside Pay': ['ui/send/amount.ts', PAY_LINES[0]],
  };
  for (const [name, [file, line]] of Object.entries(reaches)) {
    const f = checkout(t);
    f.write(PAY, `${PAY_LINES.join('\n')}\n`);
    f.write(file, `${PAY_LINES[0]}\n${line}\n`);
    assert.match(f.run(), /^REVIEW: /u, name);
    f.git('add', '.');
    f.git('commit', '-qm', 'change');
    assert.match(f.run(), /^REVIEW: /u, `${name}, committed`);
  }
});

test('domain-diff keeps the strict rule for every other domain', (t) => {
  const f = checkout(t, { domain: 'money-movement' });
  f.write('.agents/skills/mms-money-movement-review-pr/SKILL.md', 'x\n');
  f.write('.agents/skills/mms-money-movement-review-pr/references/owned-paths.json', '{"all":["ui/money/**"]}');
  f.write(PAY, 'one\n');
  assert.match(f.run(), /^N\/A: diff touches no money-movement files/u);
  f.write(PAY, "presented: 'money-movement',\n");
  assert.match(f.run(), /^REVIEW: /u);
});

test('domain-diff counts another domain named inside a Perps word in a Pay file', (t) => {
  const f = checkout(t, { domain: 'relay' });
  f.write('.agents/skills/mms-relay-review-pr/SKILL.md', 'x\n');
  f.write('.agents/skills/mms-relay-review-pr/references/owned-paths.json', '{"all":["ui/relay/**"]}');
  f.write(PAY, '  TransactionType.perpsRelayDeposit,\n');
  assert.match(f.run(), /^REVIEW: /u);
  f.git('add', '.');
  f.git('commit', '-qm', 'pay');
  assert.match(f.run(), /^REVIEW: /u);
});

test('domain-diff sees a committed change that an uncommitted edit restores', (t) => {
  for (const staged of [false, true]) {
    const f = checkout(t);
    f.write('src/app/order/form.ts', 'two\n');
    f.git('commit', '-qam', 'order');
    f.write('src/app/order/form.ts', 'one\n');
    f.write('ui/send/amount.ts', 'two\n');
    if (staged) f.git('add', '.');
    assert.match(f.run(), /^REVIEW: 1 perps file/u);
  }
  const stagedOnly = checkout(t);
  stagedOnly.write('src/app/order/form.ts', 'two\n');
  stagedOnly.git('add', '.');
  stagedOnly.write('src/app/order/form.ts', 'one\n');
  assert.match(stagedOnly.run(), /^REVIEW: 1 perps file/u);
});

test('domain-diff ignores the task directory when the checkout does not', (t) => {
  const f = checkout(t);
  f.write('.gitignore', '.agents/\n');
  assert.match(f.git('status', '--short', '-uall'), /temp\/task\/inputs\/handoff\.json/u);
  assert.match(f.run(), /^N\/A: diff touches no perps files \(1 changed/u);
});

test('domain-diff never skips on uncertainty', (t) => {
  assert.match(checkout(t).run(), /^REVIEW: the diff is empty/u);
  const linked = checkout(t);
  symlinkSync('..', path.join(linked.root, 'ui/link'));
  assert.match(linked.run(), /^REVIEW: .* cannot be read$/u);
  const f = checkout(t);
  f.write('ui/send/amount.ts', 'two\n');
  f.git('branch', '-qD', 'main');
  assert.match(f.run(), /^REVIEW: no base commit found/u);
  const base = f.git('rev-parse', 'HEAD').trim();
  assert.match(f.run(['--base', base]), /^N\/A: diff/u);
  assert.match(f.run([], { FARMSLOT_CI_BASE_REF: base }), /^N\/A: diff/u);
  rmSync(path.join(f.root, '.agents/skills/mms-perps-review-pr/references'), { recursive: true });
  assert.match(f.run(['--base', base]), /^REVIEW: perps lists no owned paths/u);
});

test('domain-diff prints the N/A line for a missing domain or review skill', (t) => {
  assert.equal(checkout(t, { domain: '', skill: false }).run(), 'N/A: no domain');
  assert.equal(
    checkout(t, { domain: '' }).run(),
    'N/A: no domain\nNOTICE: no --domain was given, so these installed domain reviews did not run: perps. Repeat this line in the final report.',
  );
  assert.equal(
    checkout(t, { skill: false }).run(),
    'N/A: no review skill for domain perps (.agents/skills/mms-perps-review-pr/SKILL.md absent); skip domain sub-checklist (--skip "no installed review skill for domain perps") and record this skip reason in artifacts/review.md.',
  );
  const ext = checkout(t, { domain: 'confirmations', skill: false });
  ext.write('temp/recipe/runtime/extension-review-antipatterns.md', '# Antipatterns\n');
  assert.equal(
    ext.run(),
    'N/A: no review skill for domain confirmations (.agents/skills/mms-confirmations-review-pr/SKILL.md absent); skip domain sub-checklist and review against temp/recipe/runtime/extension-review-antipatterns.md instead.\nANTIPATTERNS: temp/recipe/runtime/extension-review-antipatterns.md',
  );
});
