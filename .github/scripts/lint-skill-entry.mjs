#!/usr/bin/env node
//
// Structural validator for skill contributions.
//
// Reuses the installer's own parser (bin/metamask-skills.mjs collectSkills /
// parseFrontmatter) so that it validates exactly what ships, rather than a
// parallel model. Errors block; warnings advise. Exits non-zero on any error.
//
// Run against the repo:        node .github/scripts/lint-skill-entry.mjs
// Run against another tree:     SKILLS_LINT_ROOT=/path node .github/scripts/lint-skill-entry.mjs

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { collectSkills, parseFrontmatter } from '../../bin/metamask-skills.mjs';
import {
  ALLOWED_SIBLING_DIRS,
  BASE_DESCRIPTION_MIN,
  DESCRIPTION_MAX,
  INSTALLED_PREFIX,
  KNOWN_FRONTMATTER,
  KNOWN_KNOWLEDGE_FRONTMATTER,
  KNOWN_REPOS,
  MATURITY_VALUES,
  NAME_PATTERN,
  SCOPE_VALUES,
  RECOMMENDED_SECTIONS,
} from '../../tools/skill-schema.mjs';

const ROOT = process.env.SKILLS_LINT_ROOT
  ? path.resolve(process.env.SKILLS_LINT_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const allowedSiblings = new Set(ALLOWED_SIBLING_DIRS);
// Must match the other three implementations exactly: tools/install `is_truthy`,
// tools/sync `domain_has_base`, and bin/metamask-skills.mjs `isTruthy` all accept
// only 1/true/yes. `on`/`off` were accepted here alone, so `base: on` linted clean
// as a base skill while the installer silently skipped it — the precise failure
// these rules exist to prevent.
const TRUTHY = new Set(['1', 'true', 'yes']);
const FALSY = new Set(['0', 'false', 'no']);

export function lintSkill(skill) {
  const errors = [];
  const warnings = [];
  const dirName = skill.id.slice(skill.domain.length + 1);

  let raw;
  let source = '';
  try {
    source = readFileSync(path.join(skill.path, 'skill.md'), 'utf8');
    raw = parseFrontmatter(source);
  } catch (error) {
    return { errors: [`could not read skill.md: ${error.message}`], warnings };
  }

  if (!raw.name) {
    errors.push('missing required `name` in frontmatter');
  } else {
    if (raw.name !== dirName) {
      errors.push(`\`name\` "${raw.name}" must match the directory "${dirName}"`);
    }
    if (!NAME_PATTERN.test(raw.name)) {
      errors.push(`\`name\` "${raw.name}" must be kebab-case`);
    }
    if (raw.name.startsWith(INSTALLED_PREFIX)) {
      errors.push(`source \`name\` must not carry the \`${INSTALLED_PREFIX}\` prefix; the installer adds it`);
    }
  }

  if (!raw.description) {
    errors.push('missing required `description` in frontmatter');
  } else if (raw.description.length > DESCRIPTION_MAX) {
    errors.push(`\`description\` is ${raw.description.length} chars, over the ${DESCRIPTION_MAX}-char budget`);
  }

  if (raw.maturity && !MATURITY_VALUES.includes(raw.maturity)) {
    errors.push(`\`maturity\` "${raw.maturity}" must be one of: ${MATURITY_VALUES.join(', ')}`);
  }

  // `scope` and `base` change installer behaviour, and a typo in either is a silent
  // no-op today: the key is accepted, no enum runs, and the skill installs in a way the
  // author did not intend. `scope: users` falls back to project scope; `base: ture`
  // is falsy. Warnings rather than errors — the blocking surface stays small.
  if (raw.scope !== undefined && !SCOPE_VALUES.includes(raw.scope)) {
    warnings.push(`\`scope\` "${raw.scope}" is not one of: ${SCOPE_VALUES.join(', ')} (installs as project scope)`);
  }
  if (raw.base !== undefined && !TRUTHY.has(String(raw.base).toLowerCase()) && !FALSY.has(String(raw.base).toLowerCase())) {
    warnings.push(`\`base\` "${raw.base}" is neither truthy nor falsy (treated as false)`);
  }

  // Accepted for the transition, but flag it: content still on `mandatory` installs
  // correctly today and would silently stop being a base skill the moment the alias
  // is removed from tools/install.
  if (raw.mandatory !== undefined) {
    warnings.push('`mandatory` is the pre-rename key for `base`; rename it to `base`');
  }

  const isBase =
    (raw.base !== undefined && TRUTHY.has(String(raw.base).toLowerCase())) ||
    (raw.base === undefined &&
      raw.mandatory !== undefined &&
      TRUTHY.has(String(raw.mandatory).toLowerCase()));

  // `base: true` installs for every engineer in every applicable repo, so it
  // cannot also be experimental — that would push unfinished guidance to
  // everyone. Promote the skill to stable first, or drop `base`.
  if (isBase && raw.maturity === 'experimental') {
    errors.push('`base: true` conflicts with `maturity: experimental` — a base skill installs for everyone, so promote it to stable or remove `base`');
  }

  // An error, not a warning. Only errors set a non-zero exit code, so as a warning
  // this never failed a job — a thin base description would sit invisibly inside a
  // green check, and "CI warns until it is rewritten" would not actually hold. A
  // base skill permanently occupies listing context for every engineer, so one that
  // cannot self-trigger is pure cost.
  if (isBase && raw.description && raw.description.length < BASE_DESCRIPTION_MIN) {
    errors.push(
      `\`description\` is only ${raw.description.length} chars; a base skill needs enough trigger cues to be selected (aim for ${BASE_DESCRIPTION_MIN}+, saying what it does and when to use it)`,
    );
  }

  // On-demand-only contract: a source skill must not force persistent loading.
  if (raw.alwaysApply !== undefined && TRUTHY.has(String(raw.alwaysApply).toLowerCase())) {
    errors.push('skills are on-demand only; remove `alwaysApply: true` (always-on guidance belongs in AGENTS.md)');
  }

  // Sibling directories: bundle dirs and repos/ only. knowledge/ is rejected.
  let entries = [];
  try {
    entries = readdirSync(skill.path, { withFileTypes: true });
  } catch {
    // skill dir vanished mid-run; nothing to check
  }
  for (const entry of entries) {
    if (entry.isDirectory() && !allowedSiblings.has(entry.name)) {
      errors.push(`unexpected directory "${entry.name}/" beside skill.md (allowed: ${[...allowedSiblings].join(', ')}); domain knowledge belongs in references/`);
    }
  }

  for (const repo of skill.repos) {
    if (!KNOWN_REPOS.includes(repo)) {
      warnings.push(`repos/${repo}.md targets an unknown consumer (known: ${KNOWN_REPOS.join(', ')})`);
    }
  }

  // README.md documents a repos/ that omits a repo as the way to skip the skill there, so
  // only the absence of repos/ altogether is unchosen. `scope: user` has no repo to target.
  if (raw.scope !== 'user' && skill.repos.length === 0) {
    warnings.push(
      `no repos/ overlay; installs into every repo (${KNOWN_REPOS.join(', ')}) with no ` +
        `repo-specific guidance. Add a repos/<repo>.md per consumer, or leave as-is if the ` +
        `skill is genuinely repo-agnostic.`,
    );
  }

  for (const key of Object.keys(raw)) {
    if (!KNOWN_FRONTMATTER.includes(key) && key !== 'alwaysApply') {
      warnings.push(`unknown frontmatter key "${key}"; operators silently ignore unrecognised keys (typo?)`);
    }
  }

  // Operators expose only the prefixed name, so a bare `/<name>` in a description is wrong.
  // The lookbehind must keep a scoped package or path (`@metamask/gator-cli`) from matching.
  if (raw.description && raw.name) {
    const bare = new RegExp(`(?<![\\w@/-])/${raw.name}\\b`, 'u');
    const prefixed = new RegExp(`(?<![\\w@/-])/${INSTALLED_PREFIX}${raw.name}\\b`, 'u');
    if (bare.test(raw.description) && !prefixed.test(raw.description)) {
      errors.push(
        `\`description\` advertises \`/${raw.name}\` but the installer emits \`${INSTALLED_PREFIX}${raw.name}\`; name the installed form`,
      );
    }
  }

  for (const section of RECOMMENDED_SECTIONS) {
    // A trailing `\b` let `## When To Use Cases` satisfy `When To Use` — a different
    // section. Anchoring to end-of-line fixes that but rejects `## Workflows` and
    // `## Workflow (interactive)`, both of which are the section, and both of which exist
    // in this corpus. So: optional plural, optional parenthetical qualifier, nothing else.
    if (!new RegExp(`^#{1,4}\\s+${section}s?(?:\\s*\\([^)]*\\))?\\s*$`, 'imu').test(skill.body)) {
      warnings.push(`missing recommended section "## ${section}"`);
    }
  }

  crossReferenceChecks(skill, raw, source, errors, warnings);

  return { errors, warnings };
}

// Lane IDs (`B7`, `C4`) are addresses into evidence-catalog.md, not names. They carry no
// meaning to a reader who has not opened the catalog, and a `description` cannot link out
// to it — frontmatter is plain text. So: never in a description, and in the body only on a
// line that also links the catalog. The catalog's own skill is exempt: it defines them.
const LANE_ID = /(?<![\w-])[A-G]\d(?![\w-])/u;
const CATALOG = 'evidence-catalog';

// `## Related` is by convention a list of sibling skills, so every backticked kebab-case
// token in it must name one. This is what catches a rename that swept the owning branch
// and left every branch that referenced it pointing at a name that no longer resolves.
// `$(?![\s\S])`, not `\z` — JS has no absolute-end anchor, and under `m` a bare `$` would
// stop the section at its own first line break.
const RELATED_SECTION = /^#{1,4}\s+Related\s*$([\s\S]*?)(?=^#{1,4}\s|$(?![\s\S]))/imu;
const BACKTICKED = /`([a-z][a-z0-9]*(?:-[a-z0-9]+)+)`/gu;

function crossReferenceChecks(skill, raw, source, errors, warnings) {
  const ownsCatalog = existsSync(path.join(skill.path, 'references', `${CATALOG}.md`));

  if (!ownsCatalog) {
    if (raw.description && LANE_ID.test(raw.description)) {
      errors.push(
        `\`description\` cites a bare lane id (${raw.description.match(LANE_ID)[0]}); frontmatter cannot link ${CATALOG}.md, so name the category instead of indexing it`,
      );
    }
    // `skill.body` is frontmatter-stripped, so its indices are not the line numbers a reader
    // sees when they open the file. Offset by the stripped prefix — a lint message that
    // points at the wrong line is the same unresolvable-reference defect this rule exists
    // to catch.
    const bodyLines = skill.body.split('\n');
    // Locate the body in the source rather than subtracting line counts: the two differ by
    // trailing-newline handling, which silently shifts every reported line by one.
    const start = source.indexOf(skill.body);
    const offset = start < 0 ? 0 : source.slice(0, start).split('\n').length - 1;
    for (const [index, line] of bodyLines.entries()) {
      const hit = line.match(LANE_ID);
      if (hit && !line.includes(CATALOG)) {
        warnings.push(
          `line ${index + 1 + offset} cites lane ${hit[0]} without linking ${CATALOG}.md; an unresolvable index reads as noise`,
        );
      }
    }
  }

  // `[[snake_case]]` renders as literal brackets on GitHub and resolves nowhere.
  // Underscores separate it from JS array literals (`[[signer1.address, …]]`), which are
  // common in workflow snippets and must not trip this.
  for (const [, link] of skill.body.matchAll(/\[\[([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\]\]/gu)) {
    errors.push(`\`[[${link}]]\` renders as literal brackets and resolves nowhere — use a path or URL`);
  }

  const related = skill.body.match(RELATED_SECTION);
  if (related) {
    const known = knownSkillNames();
    for (const [, name] of related[1].matchAll(BACKTICKED)) {
      if (!known.has(name) && name !== skill.name) {
        // Warning, not error: the gate runs on the PR's own branch, where a sibling skill
        // that ships in a concurrent PR does not exist yet. Blocking would fail a PR for a
        // forward reference that resolves on merge.
        warnings.push(`\`## Related\` links \`${name}\`, which is not a skill on this branch (renamed, removed, or still in an open PR?)`);
      }
    }
  }
}

let nameCache;
function knownSkillNames() {
  // `sources` is an array of roots; passing a bare string iterates its characters and
  // silently yields zero skills, which would make every check below vacuously pass.
  nameCache ??= new Set(collectSkills([ROOT]).map((skill) => skill.name));
  return nameCache;
}

// Restrict to skills touched by the given file paths (the CI gate passes the
// PR's changed files, so pre-existing drift in untouched skills never blocks an
// unrelated change). With no paths, every skill is linted (a full audit).
function skillsForPaths(skills, paths) {
  const resolved = paths.map((file) => path.resolve(ROOT, file));
  return skills.filter((skill) =>
    resolved.some((file) => file === skill.path || file.startsWith(`${skill.path}${path.sep}`)),
  );
}

// A changed path under domains/ must live at domains/<domain>/skills/<name>/… and that
// skill root must have a readable skill.md — or be domain knowledge at
// domains/<domain>/knowledge/<file>.md.
//
// This has to run BEFORE the collectSkills filter, not inside the per-skill loop.
// collectSkills only returns directories that already match the expected layout and parse,
// so anything malformed is invisible to it — a misplaced file, a SKILL.md casing error, or
// a skill.md deleted in the same PR all produced "0 skill(s) checked, 0 error(s)" and a
// green run. The shape has to be checked from the path side, where the malformed cases
// actually exist.
export const SKILL_PATH = /^domains\/([^/]+)\/skills\/([^/]+)\/(?:[^/]+\/)*[^/]+$/u;
export const KNOWLEDGE_PATH = /^domains\/([^/]+)\/knowledge\/([^/]+)$/u;

export function validatePathShape(file, root = ROOT) {
  const normalized = file.split(path.sep).join('/');
  if (!normalized.startsWith('domains/')) {
    return null;
  }
  if (KNOWLEDGE_PATH.test(normalized)) {
    return null;
  }
  const match = SKILL_PATH.exec(normalized);
  if (!match) {
    return `path "${normalized}" is not under domains/<domain>/skills/<name>/`;
  }
  const [, domain, name] = match;
  const skillRoot = path.join(root, 'domains', domain, 'skills', name);
  try {
    statSync(path.join(skillRoot, 'skill.md'));
  } catch {
    return `skill root "domains/${domain}/skills/${name}/" has no readable skill.md`;
  }
  return null;
}

export function lintKnowledgeFile(file, root = ROOT) {
  const errors = [];
  const warnings = [];
  const normalized = file.split(path.sep).join('/');
  const match = KNOWLEDGE_PATH.exec(normalized);
  if (!match) {
    return { errors, warnings };
  }
  const [, domain, basename] = match;
  if (!basename.endsWith('.md')) {
    errors.push(`knowledge file "${normalized}" must be a .md file`);
    return { errors, warnings };
  }
  const stem = basename.slice(0, -3);
  let raw;
  try {
    raw = parseFrontmatter(readFileSync(path.join(root, file), 'utf8'));
  } catch (error) {
    return { errors: [`could not read ${normalized}: ${error.message}`], warnings };
  }

  if (!raw.name) {
    errors.push('missing required `name` in frontmatter');
  } else {
    if (raw.name !== stem) {
      errors.push(`\`name\` "${raw.name}" must match the filename stem "${stem}"`);
    }
    if (!NAME_PATTERN.test(raw.name)) {
      errors.push(`\`name\` "${raw.name}" must be kebab-case`);
    }
  }

  if (!raw.domain) {
    errors.push('missing required `domain` in frontmatter');
  } else if (raw.domain !== domain) {
    errors.push(`\`domain\` "${raw.domain}" must match the parent domain "${domain}"`);
  }

  if (!raw.description) {
    errors.push('missing required `description` in frontmatter');
  } else if (raw.description.length > DESCRIPTION_MAX) {
    errors.push(`\`description\` is ${raw.description.length} chars, over the ${DESCRIPTION_MAX}-char budget`);
  }

  for (const key of Object.keys(raw)) {
    if (!KNOWN_KNOWLEDGE_FRONTMATTER.includes(key)) {
      warnings.push(`unknown knowledge frontmatter key "${key}" (allowed: ${KNOWN_KNOWLEDGE_FRONTMATTER.join(', ')})`);
    }
  }

  return { errors, warnings };
}

function main() {
  const paths = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
  let errorCount = 0;
  let warningCount = 0;
  let knowledgeChecked = 0;

  for (const file of paths) {
    const problem = validatePathShape(file);
    if (problem) {
      console.log(`\nerror:   ${problem}`);
      errorCount += 1;
      continue;
    }
    const normalized = file.split(path.sep).join('/');
    if (!KNOWLEDGE_PATH.test(normalized)) {
      continue;
    }
    knowledgeChecked += 1;
    const { errors, warnings } = lintKnowledgeFile(file);
    if (errors.length > 0 || warnings.length > 0) {
      console.log(`\n${normalized}`);
      for (const message of errors) {
        console.log(`  error:   ${message}`);
      }
      for (const message of warnings) {
        console.log(`  warning: ${message}`);
      }
    }
    errorCount += errors.length;
    warningCount += warnings.length;
  }

  // '*' rather than undefined: the linter never reads repoApplicable, but relying on that
  // would break silently if `repo` became required.
  const all = collectSkills([ROOT], '*');
  const skills = paths.length > 0 ? skillsForPaths(all, paths) : all;

  for (const skill of skills) {
    const { errors, warnings } = lintSkill(skill);
    if (errors.length > 0 || warnings.length > 0) {
      console.log(`\n${skill.id}`);
      for (const message of errors) {
        console.log(`  error:   ${message}`);
      }
      for (const message of warnings) {
        console.log(`  warning: ${message}`);
      }
    }
    errorCount += errors.length;
    warningCount += warnings.length;
  }

  const checkedBits = [`${skills.length} skill(s) checked`];
  if (paths.length > 0 || knowledgeChecked > 0) {
    checkedBits.push(`${knowledgeChecked} knowledge file(s) checked`);
  }
  console.log(`\n${checkedBits.join(', ')}, ${errorCount} error(s), ${warningCount} warning(s).`);
  // Set exitCode rather than process.exit() so buffered stdout flushes when it
  // is a pipe (e.g. under CI or execFileSync), instead of being truncated.
  process.exitCode = errorCount > 0 ? 1 : 0;
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main();
}
