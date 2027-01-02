#!/usr/bin/env node
// Says whether the task's diff needs its domain review. Prints `N/A: <reason>` or `REVIEW: <reason>`.
// Anything uncertain is REVIEW: only a diff shown to touch nothing of the domain may skip it.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const [taskDir, flag, baseArgument] = process.argv.slice(2);
const handoff = taskDir && path.join(taskDir, 'inputs', 'handoff.json');
if (!handoff || !existsSync(handoff) || (flag !== undefined && (flag !== '--base' || !baseArgument))) {
  console.error('usage: domain-diff.mjs <task-dir containing inputs/handoff.json> [--base <ref-or-sha>]');
  process.exit(2);
}

const finish = (line) => {
  console.log(line);
  process.exit(0);
};

const git = (...args) => {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 2 ** 28 });
  return result.status === 0 ? result.stdout : undefined;
};

// `**` spans directories, `*` stays within one, and `[Pp]` is a character class.
const globPattern = (glob) =>
  new RegExp(
    `^${glob.replace(/\*\*\/|\*\*|\*|[.+?^${}()|\\]/gu, (token) => {
      if (token === '**/') return '(?:.*/)?';
      if (token === '**') return '.*';
      return token === '*' ? '[^/]*' : `\\${token}`;
    })}$`,
    'u',
  );

const { domain } = JSON.parse(readFileSync(handoff, 'utf8'));
const root = git('rev-parse', '--show-toplevel')?.trim();
if (!domain) {
  const skills = root ? path.join(root, '.agents/skills') : '';
  const installed = existsSync(skills)
    ? readdirSync(skills).flatMap((name) => {
        const match = /^mms-(.+)-review-pr$/u.exec(name);
        return match && existsSync(path.join(skills, name, 'SKILL.md')) ? [match[1]] : [];
      })
    : [];
  finish(
    installed.length === 0
      ? 'N/A: no domain'
      : `N/A: no domain\nNOTICE: no --domain was given, so these installed domain reviews did not run: ${installed.sort().join(', ')}. Repeat this line in the final report.`,
  );
}
if (!root) finish('REVIEW: this is not a Git checkout, so the diff is unknown');
const skill = `.agents/skills/mms-${domain}-review-pr`;
if (!existsSync(path.join(root, skill, 'SKILL.md'))) {
  const antipatterns = 'temp/recipe/runtime/extension-review-antipatterns.md';
  if (existsSync(path.join(root, antipatterns))) {
    finish(
      `N/A: no review skill for domain ${domain} (${skill}/SKILL.md absent); skip domain sub-checklist and review against ${antipatterns} instead.\nANTIPATTERNS: ${antipatterns}`,
    );
  }
  finish(
    `N/A: no review skill for domain ${domain} (${skill}/SKILL.md absent); skip domain sub-checklist (--skip "no installed review skill for domain ${domain}") and record this skip reason in artifacts/review.md.`,
  );
}

const ownedFile = path.join(root, skill, 'references', 'owned-paths.json');
if (!existsSync(ownedFile)) finish(`REVIEW: ${domain} lists no owned paths`);
const owned = Object.values(JSON.parse(readFileSync(ownedFile, 'utf8'))).flat().map(globPattern);

const candidates = baseArgument ? [baseArgument] : [process.env.FARMSLOT_CI_BASE_REF, 'origin/main', 'main'];
const base = candidates.filter((ref) => ref && !ref.startsWith('-')).map((ref) => git('merge-base', 'HEAD', ref)?.trim()).find(Boolean);
if (!base) finish('REVIEW: no base commit found; pass --base <ref-or-sha>');

// Committed, staged and unstaged changes are read apart: an uncommitted edit that restores the base
// content would hide a committed change from one combined diff. --no-renames lists both names of a move.
const at = ['-C', root];
const ranges = [[base, 'HEAD'], ['--cached'], []];
const tracked = ranges.map((range) => git(...at, 'diff', '--no-renames', '--name-only', '-z', ...range, '--'));
const patches = ranges.map((range) =>
  git(...at, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--text', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', '-U3', ...range, '--'),
);
const others = git(...at, 'ls-files', '--others', '--exclude-standard', '-z');
if ([...tracked, ...patches, others].includes(undefined)) finish('REVIEW: the diff could not be read');

// The task's own files name the domain, and a checkout may not ignore them.
const names = (output) => output.split('\0').filter(Boolean);
const taskPath = path.relative(realpathSync(root), realpathSync(taskDir)).split(path.sep).join('/');
const untracked = names(others).filter((file) => !taskPath || !file.startsWith(`${taskPath}/`));
const files = [...new Set([...tracked.flatMap(names), ...untracked])];
if (files.length === 0) finish('REVIEW: the diff is empty; check the base');

const mentions = (text) => text.toLowerCase().includes(domain.toLowerCase());
// MetaMask Pay and Confirmations handle every product's transactions, so their own files name Perps
// transaction types without touching Perps. Only the exact forms below are left out there; any other
// mention, such as a limit, hook, selector, controller or import path of Perps, still counts.
const PAY_FILE = /(?:^|\/)(?:confirmations|transaction-pay-controller|metrics_properties)\/|^app\/scripts\/lib\/transaction\//u;
const TYPE = 'erps(?:Lighter|Relay|Across)?(?:Deposit|Withdraw)(?:AndOrder)?';
const REFERENCE = `(?:\\bTransactionType\\.)?\\bp${TYPE}(?:Meta)?\\b`; // Also T.perpsDeposit.
const PREDICATE = `\\bis(?:MoneyAccount)?P${TYPE}(?:Transaction|NotReady)?\\b`;
const NAMES = [
  '\\bPaymentOverride\\.Perps(?:Lighter)?\\b',
  `\\bgenP${TYPE}\\b`,
  '\\buseIsMoneyAccountPerpsNavigation\\b',
  // The product name as an analytics value or the last cell of a table row.
  `(?<=(?:presented|selected|\\]): )'perps'|(?<=, )'perps'(?=\\](?!\\.))`,
];
// Unchanged lines around a Pay change may branch on a Perps type. A changed line that compares one, gives
// it a number, or uses a predicate other than to import or pass it on, changes what Perps users get.
const CONTEXT_WORDS = new RegExp([...NAMES, REFERENCE, PREDICATE].join('|'), 'gu');
// So does a `case` for one, or a list lookup on the same line.
const LOOKUP = '\\.(?:includes|indexOf|has|some|every|find)\\(';
const CHANGED_WORDS = new RegExp(
  [...NAMES, `(?<!(?:[=!]==?|\\bcase) *(?:\\w+\\.)?)(?<!${LOOKUP}.*)${REFERENCE}(?! *[=!]==?|\\]?: *-?[.\\d]|.*${LOOKUP})`, `${PREDICATE}(?= *(?:,|\\}|$))`].join('|'),
  'gu',
);
const COMMENT = /^[ +-]?\s*(?:\/\/|\/?\*)/u;
const withoutPayWords = (text, isPatch) =>
  text
    .split('\n')
    .map((line) => {
      if (COMMENT.test(line)) line = line.replace(/\bPerps (?:deposit|withdraw)(?:s|al|als)?\b/gu, '');
      return line.replace(isPatch && !/^[+-]/u.test(line) ? CONTEXT_WORDS : CHANGED_WORDS, '');
    })
    .join('\n');
const namesDomain = (file, text, isPatch) => mentions(domain.toLowerCase() === 'perps' && PAY_FILE.test(file) ? withoutPayWords(text, isPatch) : text);
const touched = files.filter((file) => mentions(file) || owned.some((pattern) => pattern.test(file)));
if (touched.length > 0) finish(`REVIEW: ${touched.length} ${domain} file(s) changed, such as ${touched[0]}`);

// A shared file can still change the domain. The context lines and the enclosing declaration in each
// hunk header count too: a changed value inside `perpsLimits` does not name the domain itself.
const untrackedMentions = (file) => {
  try {
    return namesDomain(file, readFileSync(path.join(root, file), 'latin1'), false);
  } catch {
    return true; // Unreadable, such as a link to a directory.
  }
};
// Only a header starts a line with `diff --git`. A path Git quotes is judged by the strict rule.
const patchMentions = (patch) =>
  patch.split(/^(?=diff --git )/mu).some((section) => namesDomain(/^diff --git a\/(.+) b\/\1\n/u.exec(section)?.[1] ?? '', section, true));
if (patches.some(patchMentions) || untracked.some(untrackedMentions)) {
  finish(`REVIEW: a change outside the ${domain} paths names ${domain} or cannot be read`);
}

finish(`N/A: diff touches no ${domain} files (${files.length} changed since ${base.slice(0, 12)})`);
