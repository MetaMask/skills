#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  bodyAfterFrontmatter,
  expandHome,
  hasSkillsSource,
  isTruthy,
  parseFrontmatter,
  repoNameFromGitHubUrl,
  repoOverlays,
} from '../bin/metamask-skills.mjs';
import { BUNDLE_DIRS, INSTALLED_PREFIX, KNOWN_REPOS } from '../tools/skill-schema.mjs';

const SITE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(SITE_DIR, '..');
const DEFAULT_OUT_DIR = path.join(SITE_DIR, 'dist');
export const STATIC_ASSET_FILES = [
  'index.html',
  'styles.css',
  'app.mjs',
  'search.mjs',
  'leaderboard.mjs',
  'favicon.svg',
];
const BULK_SWEEP_THRESHOLD = 10;
const MAX_PR_PAGES = 12;

const NOREPLY_EMAIL_RE = /^(?:(\d+)\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/iu;
const HANDLE_LIKE_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/u;
const PR_NUMBER_RE = /\(#(\d+)\)/u;
const SKILL_PATH_RE = /^domains\/([^/]+)\/skills\/([^/]+)\//u;
const BOT_NAME_RE =
  /(?:\[bot\]$|^dependabot$|^github-actions$|^renovate$|^metamaskbot$|^cursor agent$|^claude$|^copilot$)/iu;
const BOT_EMAIL_RE = /(?:@cursor\.com$|@anthropic\.com$|noreply@github\.com$|\[bot\]@)/iu;
const CO_AUTHOR_ENTRY_RE = /^([^<]+)<([^>]+)>$/u;
const EMAIL_IN_TEXT_RE =
  /\s*<[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}>|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu;

const RELATED_HEADING_RE =
  /^(?:related(?:\s+skills)?|do\s+not\s+use(?:\s+when)?|when\s+not\s+to\s+use|out\s+of\s+scope|non-goals|scope:\s+what\s+this\s+skill\s+is\s+not|behaviors\s+that\s+mislead|problem\s*(?:→|->)\s*reference\s+map)$/iu;
const ROUTING_HEADING_RE =
  /^(?:module\s+routing|repository\s+preferences|domain\s+capabilities|8\.\s+skill\s+taxonomy)/iu;
const ROUTING_ROW_RE = /\|\s*(?:preference|capability)\s*\|/iu;
const DEPRECATED_NOTE_HEADING_RE = /deprecated\s+skill\s+still\s+selected/iu;
const NEGATED_CALL_RE =
  /\b(?:does\s+not|do\s+not|don't|never)\s+(?:describe|call|invoke|run|apply|select|embed)\b/iu;
const RELATED_SENTENCE_RE =
  /\b(?:pairs\s+with|consolidated\s+from|defers\s+here|counterpart\s+to|other\s+half\s+of|not\s+for:|instead\s+of\s+this|lives?\s+in\s+`|(?:effects|rendering|selectors|memoization|deeplink\s+\*?parsing\*?|watching\s+a\s+run)\s+(?:is|goes?\s+to|lives?\s+in))\b/iu;
const MMS_TOKEN_RE = /\bmms-([a-z0-9-]+)\b/gu;
const DOMAIN_SKILL_TOKEN_RE = /(?<![A-Za-z0-9_./-])([a-z0-9-]+)\/([a-z0-9-]+)(?![A-Za-z0-9_.-])/gu;
const BACKTICK_HYPHEN_TOKEN_RE = /`([a-z0-9]+-[a-z0-9-]+)`/gu;
const NAMED_SKILL_PHRASE_RE = /`?([a-z0-9]+-[a-z0-9-]+)`?\s+skill\b/giu;
const PAIRS_WITH_PHRASE_RE = /\bpairs\s+with\s+`?([a-z0-9-]+)`?/giu;

const EDGE_KIND_RANK = {
  redirects: 3,
  calls: 2,
  related: 1,
};

const DOMAIN_DESCRIPTIONS = {
  agentic: 'Autonomous recipe workflows, runtime harnesses, and live verification tools.',
  assets: 'Token, balance, epic decomposition, and migration workflows for Assets.',
  ci: 'GitHub Actions triage, PR comment workflows, and isolated fork testing.',
  coding: 'Core architecture, controller integration, selectors, and React structure.',
  general: 'Cross-cutting routing catalogue and multi-model CLI integrations.',
  observability: 'Sentry spans, Grafana Tempo trace correlation, and local Spotlight.',
  performance: 'React rendering, selector memoization, profiling, and benchmark design.',
  perps: 'Perpetuals feature workflows, ticket breakdown, and multi-project validation.',
  planning: 'Scope assessment, technical specs, and Jira brief distillation.',
  platform: 'App lifecycle, deep links, permissions, feature flags, analytics, and navigation.',
  'pr-workflow': 'PR creation, codeowners, changelogs, readiness checks, and static review.',
  security: 'LavaMoat policy generation and npm supply-chain auditing.',
  stability: 'Concurrency race-condition and memory-leak investigation guides.',
  swaps: 'EVM and non-EVM network onboarding for unified Swaps and Bridge.',
  testing: 'Unit, component-view, integration, visual QA, and E2E testing entrypoints.',
  typescript: 'Strict type derivation, widening prevention, and large-file decomposition.',
  ui: 'Design-system hierarchy, component scaffolding, accessibility, and UX copy.',
  'web3-tools': 'Developer SDK skills for Gator CLI, Smart Accounts Kit, and x402 payments.',
};

function safeReadDir(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function readTextIfExists(filePath) {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function listRelativeFiles(baseDir, maxDepth = 3, prefix = '') {
  const results = [];
  if (maxDepth < 0) {
    return results;
  }
  for (const entry of safeReadDir(baseDir)) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isFile()) {
      results.push(rel);
    } else if (entry.isDirectory() && maxDepth > 0) {
      results.push(...listRelativeFiles(path.join(baseDir, entry.name), maxDepth - 1, rel));
    }
  }
  return results.sort();
}

function isBotIdentity(name = '', login = '', email = '') {
  const safeName = (name ?? '').trim();
  const safeLogin = (login ?? '').trim();
  const safeEmail = (email ?? '').trim();
  return (
    BOT_NAME_RE.test(safeName) ||
    BOT_NAME_RE.test(safeLogin) ||
    BOT_EMAIL_RE.test(safeEmail)
  );
}

function sanitizeDisplayName(rawName, fallbackLogin) {
  const trimmed = (rawName ?? '').trim();
  if (!trimmed) {
    return fallbackLogin || 'Contributor';
  }
  if (trimmed.includes('@')) {
    const beforeAt = trimmed.split('@')[0].trim();
    return beforeAt || fallbackLogin || 'Contributor';
  }
  return trimmed;
}

function sanitizeCommitSubject(rawSubject) {
  const cleaned = (rawSubject ?? '').replace(EMAIL_IN_TEXT_RE, '').replace(/\s{2,}/gu, ' ').trim();
  return cleaned || 'Update skill';
}

function avatarUrlFor(login, userId) {
  if (userId) {
    return `https://avatars.githubusercontent.com/u/${userId}?s=64&v=4`;
  }
  if (login) {
    return `https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=64`;
  }
  return null;
}

function profileUrlFor(login) {
  if (!login) {
    return null;
  }
  return `https://github.com/${encodeURIComponent(login)}`;
}

function buildPerson({ login = null, name = '', userId = null }) {
  const normalizedLogin = login ? login.trim() : null;
  const cleanName = sanitizeDisplayName(name, normalizedLogin);
  return {
    key: (normalizedLogin || cleanName).toLowerCase(),
    login: normalizedLogin,
    name: cleanName,
    avatarUrl: avatarUrlFor(normalizedLogin, userId),
    profileUrl: profileUrlFor(normalizedLogin),
  };
}

function resolveCommitAuthor({ authorName, authorEmail, prInfo, learnedLogins, learnedLoginsByName }) {
  const emailTrimmed = (authorEmail ?? '').trim();
  const nameTrimmed = (authorName ?? '').trim();
  const noreplyMatch = NOREPLY_EMAIL_RE.exec(emailTrimmed);
  const noreplyUserId = noreplyMatch?.[1] ?? null;
  const noreplyLogin = noreplyMatch?.[2] ?? null;

  let learnedLogin = null;
  if (emailTrimmed) {
    learnedLogin = learnedLogins?.get(emailTrimmed.toLowerCase()) ?? null;
  }
  if (!learnedLogin && nameTrimmed) {
    learnedLogin = learnedLoginsByName?.get(nameTrimmed.toLowerCase()) ?? null;
  }

  let prAuthorLogin = null;
  if (prInfo?.authorLogin && !isBotIdentity(prInfo.authorLogin, prInfo.authorLogin)) {
    prAuthorLogin = prInfo.authorLogin;
  }

  let login = prAuthorLogin ?? noreplyLogin ?? learnedLogin ?? null;
  if (!login && HANDLE_LIKE_NAME_RE.test(nameTrimmed)) {
    login = nameTrimmed;
  }

  return buildPerson({
    login,
    name: authorName,
    userId: noreplyUserId,
  });
}

function parseHumanCoAuthors(rawCoAuthors) {
  if (!rawCoAuthors) {
    return [];
  }
  const humans = [];
  for (const part of rawCoAuthors.split('\x1f')) {
    const match = CO_AUTHOR_ENTRY_RE.exec(part.trim());
    if (!match) {
      continue;
    }
    const name = match[1].trim();
    const email = match[2].trim();
    if (!isBotIdentity(name, '', email)) {
      humans.push({ name, email });
    }
  }
  return humans;
}

function codeownersPatternToRegExp(pattern) {
  let raw = pattern.trim();
  if (!raw) {
    return null;
  }

  const anchoredToRoot = raw.startsWith('/');
  if (anchoredToRoot) {
    raw = raw.slice(1);
  }

  const directoryPrefix = raw.endsWith('/');
  if (directoryPrefix) {
    raw = raw.slice(0, -1);
  }

  const hasSlash = anchoredToRoot || directoryPrefix || raw.includes('/');

  let regexBody = '';
  for (let i = 0; i < raw.length; i += 1) {
    const twoChars = raw.slice(i, i + 2);
    const threeChars = raw.slice(i, i + 3);
    if (threeChars === '**/') {
      regexBody += '(?:.+/)?';
      i += 2;
    } else if (twoChars === '**') {
      regexBody += '.*';
      i += 1;
    } else if (raw[i] === '*') {
      regexBody += '[^/]*';
    } else if (raw[i] === '?') {
      regexBody += '[^/]';
    } else {
      regexBody += raw[i].replace(/[.+^${}()|[\]\\]/gu, '\\$&');
    }
  }

  if (directoryPrefix) {
    const prefixAnchor = hasSlash ? '^' : '(?:^|.*/)';
    return new RegExp(`${prefixAnchor}${regexBody}/.*$`, 'u');
  }

  if (hasSlash) {
    return new RegExp(`^${regexBody}(?:/.*)?$`, 'u');
  }

  return new RegExp(`(?:^|.*/)${regexBody}(?:/.*)?$`, 'u');
}

function parseCodeownersInternal(contents) {
  if (!contents) {
    return [];
  }
  const rules = [];
  for (const rawLine of contents.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const parts = trimmed.split(/\s+/u);
    const [pattern, ...owners] = parts;
    const matcher = codeownersPatternToRegExp(pattern);
    if (!matcher) {
      continue;
    }
    const cleanOwners = owners.filter((owner) => owner.startsWith('@') && !owner.includes('.'));
    rules.push({ pattern, matcher, owners: cleanOwners });
  }
  return rules;
}

function resolveCodeownersInternal(rules, relativePath) {
  const normalized = relativePath.replace(/^\/+/u, '');
  let matchedOwners = [];
  for (const rule of rules) {
    if (rule.matcher.test(normalized) && rule.owners.length > 0) {
      matchedOwners = rule.owners;
    }
  }
  return matchedOwners;
}

function inferGitHubSlug(repoRoot) {
  const remoteResult = spawnSync('git', ['-C', repoRoot, 'remote', 'get-url', 'origin'], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
  const remoteUrl = remoteResult.status === 0 ? remoteResult.stdout.trim() : '';
  const match = /(?:github\.com(?:-[^/:]+)?[:/])([^/]+)\/([^/#]+?)(?:\.git)?$/u.exec(remoteUrl);
  if (match) {
    return { owner: match[1], repo: match[2] };
  }

  const pkgText = readTextIfExists(path.join(repoRoot, 'package.json'));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText);
      const rawRepo = pkg.repository;
      const url = typeof rawRepo === 'string' ? rawRepo : rawRepo?.url ?? '';
      const pkgMatch = /github\.com[:/]([^/]+)\/([^/#]+?)(?:\.git)?$/u.exec(url);
      if (pkgMatch) {
        return { owner: pkgMatch[1], repo: pkgMatch[2] };
      }
      const fallbackRepo = repoNameFromGitHubUrl(url);
      if (fallbackRepo) {
        return { owner: 'MetaMask', repo: fallbackRepo };
      }
    } catch {
      // Ignore malformed package.json
    }
  }
  return { owner: 'MetaMask', repo: 'skills' };
}

function resolveGitHubToken(explicitToken, allowGhCli = false) {
  if (explicitToken) {
    return explicitToken;
  }
  if (process.env.GITHUB_TOKEN) {
    return process.env.GITHUB_TOKEN;
  }
  if (process.env.GH_TOKEN) {
    return process.env.GH_TOKEN;
  }
  if (allowGhCli) {
    const ghResult = spawnSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 2500,
    });
    if (ghResult.status === 0 && ghResult.stdout.trim()) {
      return ghResult.stdout.trim();
    }
  }
  return null;
}

async function fetchMergedPullRequestsInternal({ owner, repo, token }) {
  const prMap = new Map();
  if (!token) {
    return prMap;
  }

  const query = `
    query MergedSkillPullRequests($owner: String!, $repo: String!, $cursor: String) {
      repository(owner: $owner, name: $repo) {
        pullRequests(states: MERGED, first: 100, orderBy: { field: UPDATED_AT, direction: DESC }, after: $cursor) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            number
            mergeCommit {
              oid
            }
            author {
              login
            }
            mergedBy {
              login
            }
            reviews(states: APPROVED, first: 20) {
              nodes {
                author {
                  login
                }
              }
            }
          }
        }
      }
    }
  `;

  let cursor = null;
  for (let page = 0; page < MAX_PR_PAGES; page += 1) {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'metamask-skills-catalog-builder',
      },
      body: JSON.stringify({
        query,
        variables: { owner, repo, cursor },
      }),
    });

    if (!response.ok) {
      throw new Error(`GitHub GraphQL responded HTTP ${response.status}`);
    }

    const payload = await response.json();
    const connection = payload?.data?.repository?.pullRequests;
    if (!connection?.nodes) {
      break;
    }

    for (const pr of connection.nodes) {
      const reviewers = [];
      for (const rev of pr.reviews?.nodes ?? []) {
        const login = rev?.author?.login;
        if (login && !isBotIdentity(login, login) && !reviewers.includes(login)) {
          reviewers.push(login);
        }
      }
      prMap.set(pr.number, {
        number: pr.number,
        oid: pr.mergeCommit?.oid ?? null,
        authorLogin: pr.author?.login ?? null,
        mergedByLogin: pr.mergedBy?.login ?? null,
        reviewers,
      });
    }

    if (!connection.pageInfo?.hasNextPage) {
      break;
    }
    cursor = connection.pageInfo.endCursor;
  }

  return prMap;
}

function indexPrMetadata(prMetadata) {
  const byNumber = new Map();
  const byOid = new Map();
  if (!prMetadata) {
    return { byNumber, byOid };
  }
  for (const entry of prMetadata.values()) {
    if (entry.number) {
      byNumber.set(Number(entry.number), entry);
    }
    if (entry.oid) {
      byOid.set(entry.oid, entry);
    }
  }
  return { byNumber, byOid };
}

function skillIdFromPath(relPath) {
  const match = SKILL_PATH_RE.exec(relPath);
  if (!match) {
    return null;
  }
  return `${match[1]}/${match[2]}`;
}

function upsertMaintainer(history, person, role) {
  if (!person || isBotIdentity(person.name, person.login)) {
    return;
  }
  if (history.owner && history.owner.key === person.key) {
    return;
  }
  const existing = history.maintainers.get(person.key);
  if (!existing) {
    const initialCommits = role === 'committer' ? 1 : 0;
    const initialReviews = role === 'reviewer' ? 1 : 0;
    history.maintainers.set(person.key, {
      ...person,
      roles: [role],
      commits: initialCommits,
      reviews: initialReviews,
    });
    return;
  }
  if (!existing.login && person.login) {
    existing.login = person.login;
    existing.avatarUrl = person.avatarUrl;
    existing.profileUrl = person.profileUrl;
  }
  if (!existing.roles.includes(role)) {
    existing.roles.push(role);
  }
  if (role === 'committer') {
    existing.commits += 1;
  } else if (role === 'reviewer') {
    existing.reviews += 1;
  }
}

function collectGitSkillHistory(sourceRoot, prMetadata, repoWebBase) {
  const historyBySkill = new Map();
  const gitDir = path.join(sourceRoot, '.git');
  if (!existsSync(gitDir)) {
    return historyBySkill;
  }

  const logResult = spawnSync(
    'git',
    [
      '-C',
      sourceRoot,
      'log',
      '-M',
      '--reverse',
      '--format=__COMMIT__|%H|%an|%ae|%aI|%(trailers:key=Co-authored-by,valueonly,separator=%x1f)|%s',
      '--name-status',
      '--',
      'domains/',
    ],
    {
      encoding: 'utf8',
      stdio: 'pipe',
      maxBuffer: 32 * 1024 * 1024,
    },
  );

  if (logResult.status !== 0 || !logResult.stdout) {
    return historyBySkill;
  }

  const { byNumber, byOid } = indexPrMetadata(prMetadata);
  const commits = [];
  let current = null;

  for (const line of logResult.stdout.split(/\r?\n/u)) {
    if (!line) {
      continue;
    }
    if (line.startsWith('__COMMIT__|')) {
      const [, sha, authorName, authorEmail, authorDate, coAuthorsRaw, ...subjectParts] =
        line.split('|');
      current = {
        sha,
        authorName,
        authorEmail,
        authorDate,
        coAuthors: parseHumanCoAuthors(coAuthorsRaw),
        subject: subjectParts.join('|'),
        changes: [],
      };
      commits.push(current);
      continue;
    }
    if (!current) {
      continue;
    }
    const parts = line.split('\t');
    const status = parts[0];
    if (status.startsWith('R') && parts[1] && parts[2]) {
      current.changes.push({ status: 'R', oldPath: parts[1], newPath: parts[2] });
    } else if (parts[1]) {
      current.changes.push({ status: status[0], path: parts[1] });
    }
  }

  const learnedLogins = new Map();
  const learnedLoginsByName = new Map();
  for (const commit of commits) {
    const emailLower = (commit.authorEmail ?? '').trim().toLowerCase();
    const nameLower = (commit.authorName ?? '').trim().toLowerCase();
    if (!emailLower) {
      continue;
    }
    const prNumberMatch = PR_NUMBER_RE.exec(commit.subject);
    const prNumber = prNumberMatch ? Number(prNumberMatch[1]) : null;
    const prByNumber = prNumber ? byNumber.get(prNumber) : null;
    const prInfo = byOid.get(commit.sha) ?? prByNumber ?? null;
    const noreplyMatch = NOREPLY_EMAIL_RE.exec(emailLower);
    const knownLogin = prInfo?.authorLogin ?? noreplyMatch?.[2] ?? null;
    if (knownLogin && !isBotIdentity(commit.authorName, knownLogin, emailLower)) {
      learnedLogins.set(emailLower, knownLogin);
      if (nameLower) {
        learnedLoginsByName.set(nameLower, knownLogin);
      }
    }
  }

  for (const commit of commits) {
    const touchedSkills = new Set();
    for (const change of commit.changes) {
      if (change.status === 'R') {
        const oldId = skillIdFromPath(change.oldPath);
        const newId = skillIdFromPath(change.newPath);
        if (oldId && newId && oldId !== newId && historyBySkill.has(oldId)) {
          if (!historyBySkill.has(newId)) {
            historyBySkill.set(newId, historyBySkill.get(oldId));
          }
          historyBySkill.delete(oldId);
        }
        if (newId) {
          touchedSkills.add(newId);
        }
      } else {
        const skillId = skillIdFromPath(change.path);
        if (skillId) {
          touchedSkills.add(skillId);
        }
      }
    }

    if (touchedSkills.size === 0) {
      continue;
    }

    const prNumberMatch = PR_NUMBER_RE.exec(commit.subject);
    const prNumber = prNumberMatch ? Number(prNumberMatch[1]) : null;
    const prByNumber = prNumber ? byNumber.get(prNumber) : null;
    const prInfo = byOid.get(commit.sha) ?? prByNumber ?? null;

    let author = null;
    if (isBotIdentity(commit.authorName, prInfo?.authorLogin ?? '', commit.authorEmail)) {
      const humanCoAuthor = commit.coAuthors[0];
      if (humanCoAuthor) {
        author = resolveCommitAuthor({
          authorName: humanCoAuthor.name,
          authorEmail: humanCoAuthor.email,
          prInfo: null,
          learnedLogins,
          learnedLoginsByName,
        });
      } else if (
        prInfo?.mergedByLogin &&
        !isBotIdentity(prInfo.mergedByLogin, prInfo.mergedByLogin)
      ) {
        author = buildPerson({ login: prInfo.mergedByLogin, name: prInfo.mergedByLogin });
      } else {
        continue;
      }
    } else {
      author = resolveCommitAuthor({
        authorName: commit.authorName,
        authorEmail: commit.authorEmail,
        prInfo,
        learnedLogins,
        learnedLoginsByName,
      });
    }
    const isBulkSweep = touchedSkills.size > BULK_SWEEP_THRESHOLD;
    const commitEntry = {
      sha: commit.sha,
      shortSha: commit.sha.slice(0, 7),
      subject: sanitizeCommitSubject(commit.subject),
      date: commit.authorDate,
      author: serializePerson(author),
      url: `${repoWebBase}/commit/${commit.sha}`,
    };

    for (const skillId of touchedSkills) {
      let record = historyBySkill.get(skillId);
      if (!record) {
        record = {
          owner: author,
          createdAt: commit.authorDate,
          updatedAt: commit.authorDate,
          commitCount: 1,
          commits: [commitEntry],
          maintainers: new Map(),
        };
        historyBySkill.set(skillId, record);

        if (!isBulkSweep && prInfo?.reviewers) {
          for (const reviewerLogin of prInfo.reviewers) {
            upsertMaintainer(record, buildPerson({ login: reviewerLogin, name: reviewerLogin }), 'reviewer');
          }
        }
        continue;
      }

      record.updatedAt = commit.authorDate;
      record.commitCount += 1;
      record.commits.push(commitEntry);

      if (isBulkSweep) {
        continue;
      }

      upsertMaintainer(record, author, 'committer');
      if (prInfo?.reviewers) {
        for (const reviewerLogin of prInfo.reviewers) {
          upsertMaintainer(record, buildPerson({ login: reviewerLogin, name: reviewerLogin }), 'reviewer');
        }
      }
    }
  }

  return historyBySkill;
}

function serializePerson(person) {
  if (!person) {
    return null;
  }
  return {
    login: person.login,
    name: person.name,
    avatarUrl: person.avatarUrl,
    profileUrl: person.profileUrl,
  };
}

function serializeMaintainers(maintainersMap) {
  return [...maintainersMap.values()]
    .sort((a, b) => {
      const scoreDiff = b.commits * 2 + b.reviews - (a.commits * 2 + a.reviews);
      if (scoreDiff !== 0) {
        return scoreDiff;
      }
      return a.name.localeCompare(b.name);
    })
    .map((m) => ({
      login: m.login,
      name: m.name,
      avatarUrl: m.avatarUrl,
      profileUrl: m.profileUrl,
      roles: m.roles,
      commits: m.commits,
      reviews: m.reviews,
    }));
}

function resolveSources(repoRoot, includeEnvOverlays) {
  const sources = [{ dir: path.resolve(repoRoot), kind: 'public' }];
  if (!includeEnvOverlays) {
    return sources;
  }
  const overlayEnv = process.env.CONSENSYS_SKILLS_DIR;
  if (!overlayEnv) {
    return sources;
  }
  const resolvedOverlay = path.resolve(expandHome(overlayEnv));
  if (hasSkillsSource(resolvedOverlay) && resolvedOverlay !== sources[0].dir) {
    sources.push({ dir: resolvedOverlay, kind: 'overlay' });
  }
  return sources;
}

function readPackageVersion(repoRoot) {
  const pkgText = readTextIfExists(path.join(repoRoot, 'package.json'));
  if (!pkgText) {
    return '0.0.0';
  }
  try {
    return JSON.parse(pkgText).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function listMarkdownFilesRecursive(baseDir) {
  const files = [];
  for (const entry of safeReadDir(baseDir)) {
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === '__tests__') {
        continue;
      }
      files.push(...listMarkdownFilesRecursive(path.join(baseDir, entry.name)));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(path.join(baseDir, entry.name));
    }
  }
  return files.sort();
}

function resolveSkillByBareName(byName, rawName, sourceDomain) {
  const normalized = rawName.toLowerCase().replace(/^mms-/u, '');
  const matches = byName.get(normalized);
  if (!matches || matches.length === 0) {
    return null;
  }
  if (matches.length === 1) {
    return matches[0];
  }
  const sameDomain = matches.find((candidate) => candidate.domain === sourceDomain);
  return sameDomain ?? matches[0];
}

function hasSingleWordSkillContext(sentence, line, heading, skillName) {
  const escaped = escapeRegExp(skillName);
  const backtickPattern = new RegExp(`\`${escaped}\``, 'u');
  if (!backtickPattern.test(sentence)) {
    return false;
  }
  if (RELATED_HEADING_RE.test(heading)) {
    return true;
  }
  if (ROUTING_ROW_RE.test(line) || ROUTING_HEADING_RE.test(heading)) {
    return true;
  }
  const contextPattern = new RegExp(
    `\`${escaped}\`\\s+skill|skill\\s+\`${escaped}\`|installed\\s+(?:\`[a-z0-9-]+\`,\\s*)*\`${escaped}\`|\`${escaped}\`\\s+when\\s+installed|(?:→|->|use|follow|see|with|to)\\s+\\*{0,2}\`${escaped}\`|\\(\`${escaped}\`\\s*\\/`,
    'iu',
  );
  return contextPattern.test(sentence);
}

function isCallerAcknowledgement(sentence, heading, target) {
  const escapedName = escapeRegExp(target.name);
  const escapedDomain = escapeRegExp(target.domain);
  const token = `(?:mms-)?${escapedName}|${escapedDomain}\\/${escapedName}`;
  const ackPattern = new RegExp(
    `(?:\`?(?:${token})\`?\\s+(?:then\\s+)?(?:calls|delegates|recommends|routes|freezes|owns|continues))|(?:use(?:\\s+it)?(?:\\s+only)?\\s+after\\s+\`?(?:${token})\`?)|(?:recommendation\\s+from\\s+\`?(?:${token})\`?)|(?:brief\\s+from\\s+\`?(?:${token})\`?)|(?:called\\s+by\\s+\`?(?:${token})\`?)|(?:engine\\s+behind\\s+\`?(?:${token})\`?)|(?:runs\\s+(?:as\\s+a\\s+capability\\s+)?under\\s+\`?(?:${token})\`?)`,
    'iu',
  );
  return ackPattern.test(sentence) || ackPattern.test(heading);
}

function classifyRelationshipKind(sourceSkill, targetSkill, heading, line, sentence) {
  if (DEPRECATED_NOTE_HEADING_RE.test(heading) && targetSkill.maturity === 'deprecated') {
    return null;
  }
  if (isCallerAcknowledgement(sentence, heading, targetSkill)) {
    return null;
  }
  if (NEGATED_CALL_RE.test(sentence)) {
    return null;
  }
  if (sourceSkill.maturity === 'deprecated') {
    return 'redirects';
  }
  const isWhenToUseTable = /^when\s+to\s+use$/iu.test(heading) && line.trimStart().startsWith('|');
  if (RELATED_HEADING_RE.test(heading) || isWhenToUseTable || RELATED_SENTENCE_RE.test(sentence)) {
    return 'related';
  }
  return 'calls';
}

function collectSkillRelationshipDocs(skillSource, skill, detail) {
  const docs = [];
  if (skill.description) {
    docs.push({ text: skill.description, repoScope: null, initialHeading: '(description)' });
  }
  if (detail.body) {
    docs.push({ text: detail.body, repoScope: null, initialHeading: '(top)' });
  }
  for (const [repoName, overlayBody] of Object.entries(detail.overlays || {})) {
    if (overlayBody) {
      docs.push({ text: overlayBody, repoScope: repoName, initialHeading: '(overlay)' });
    }
  }
  const referencesDir = path.join(skillSource.skillDir, 'references');
  for (const refFile of listMarkdownFilesRecursive(referencesDir)) {
    const refText = readTextIfExists(refFile);
    if (refText) {
      docs.push({ text: refText, repoScope: null, initialHeading: '(reference)' });
    }
  }
  return docs;
}

function extractSkillRelationships(skillsById, detailsById, skillSourcesById) {
  const allSkills = [...skillsById.values()];
  const singleWordSkills = allSkills.filter((skill) => !skill.name.includes('-'));
  const byName = new Map();
  for (const skill of allSkills) {
    const lower = skill.name.toLowerCase();
    const bucket = byName.get(lower);
    if (bucket) {
      bucket.push(skill);
    } else {
      byName.set(lower, [skill]);
    }
  }

  const outgoingBySkill = new Map();
  for (const skill of allSkills) {
    outgoingBySkill.set(skill.id, new Map());
  }

  for (const sourceSkill of allSkills) {
    const skillSource = skillSourcesById.get(sourceSkill.id);
    const detail = detailsById.get(sourceSkill.id);
    if (!skillSource || !detail) {
      continue;
    }

    const edgeMap = outgoingBySkill.get(sourceSkill.id);
    const docs = collectSkillRelationshipDocs(skillSource, sourceSkill, detail);

    for (const doc of docs) {
      let heading = doc.initialHeading;
      let inFence = false;

      for (const line of doc.text.split(/\r?\n/u)) {
        if (line.trim().startsWith('```')) {
          inFence = !inFence;
        }
        const headingMatch = /^#{1,4}\s+(.+)$/u.exec(line);
        if (headingMatch && !inFence) {
          heading = headingMatch[1].trim();
        }
        if (/^reject$/iu.test(heading)) {
          continue;
        }

        for (const sentence of line.split(/(?<=[.!?])\s+/u)) {
          const candidates = new Set();

          for (const match of sentence.matchAll(MMS_TOKEN_RE)) {
            const target = resolveSkillByBareName(byName, match[1], sourceSkill.domain);
            if (target) {
              candidates.add(target);
            }
          }
          for (const match of sentence.matchAll(DOMAIN_SKILL_TOKEN_RE)) {
            const target = skillsById.get(`${match[1]}/${match[2]}`);
            if (target) {
              candidates.add(target);
            }
          }
          for (const match of sentence.matchAll(BACKTICK_HYPHEN_TOKEN_RE)) {
            const target = resolveSkillByBareName(byName, match[1], sourceSkill.domain);
            if (target) {
              candidates.add(target);
            }
          }
          for (const match of sentence.matchAll(NAMED_SKILL_PHRASE_RE)) {
            const target = resolveSkillByBareName(byName, match[1], sourceSkill.domain);
            if (target) {
              candidates.add(target);
            }
          }
          for (const match of sentence.matchAll(PAIRS_WITH_PHRASE_RE)) {
            const target = resolveSkillByBareName(byName, match[1], sourceSkill.domain);
            if (target) {
              candidates.add(target);
            }
          }
          for (const singleSkill of singleWordSkills) {
            if (singleSkill.id === sourceSkill.id) {
              continue;
            }
            if (hasSingleWordSkillContext(sentence, line, heading, singleSkill.name)) {
              candidates.add(singleSkill);
            }
          }

          for (const targetSkill of candidates) {
            if (targetSkill.id === sourceSkill.id) {
              continue;
            }
            const kind = classifyRelationshipKind(sourceSkill, targetSkill, heading, line, sentence);
            if (!kind) {
              continue;
            }

            const existing = edgeMap.get(targetSkill.id);
            if (!existing) {
              const initialRepos = doc.repoScope ? [doc.repoScope] : [];
              edgeMap.set(targetSkill.id, {
                kind,
                repos: initialRepos,
                hasShared: !doc.repoScope,
              });
              continue;
            }

            if (EDGE_KIND_RANK[kind] > EDGE_KIND_RANK[existing.kind]) {
              existing.kind = kind;
            }
            if (!doc.repoScope) {
              existing.hasShared = true;
            } else if (!existing.repos.includes(doc.repoScope)) {
              existing.repos.push(doc.repoScope);
            }
          }
        }
      }
    }
  }

  const incomingCallsBySkill = new Map();
  const peerRelatedBySkill = new Map();
  for (const skill of allSkills) {
    incomingCallsBySkill.set(skill.id, []);
    peerRelatedBySkill.set(skill.id, new Set());
  }

  for (const [fromId, edgeMap] of outgoingBySkill.entries()) {
    for (const [toId, edge] of edgeMap.entries()) {
      const scopedRepos = edge.hasShared ? [] : [...edge.repos].sort();
      if (edge.kind === 'calls' || edge.kind === 'redirects') {
        incomingCallsBySkill.get(toId).push({
          id: fromId,
          kind: edge.kind,
          repos: scopedRepos,
        });
      } else {
        peerRelatedBySkill.get(fromId).add(toId);
        peerRelatedBySkill.get(toId).add(fromId);
      }
    }
  }

  const relationshipsBySkill = new Map();
  for (const skill of allSkills) {
    const outgoingEdges = outgoingBySkill.get(skill.id);
    const calls = [];
    for (const [toId, edge] of outgoingEdges.entries()) {
      if (edge.kind === 'calls' || edge.kind === 'redirects') {
        const scopedRepos = edge.hasShared ? [] : [...edge.repos].sort();
        calls.push({
          id: toId,
          kind: edge.kind,
          repos: scopedRepos,
        });
      }
    }
    calls.sort((a, b) => a.id.localeCompare(b.id));

    const calledBy = incomingCallsBySkill
      .get(skill.id)
      .sort((a, b) => a.id.localeCompare(b.id));

    const directNeighborIds = new Set([
      ...calls.map((edge) => edge.id),
      ...calledBy.map((edge) => edge.id),
    ]);
    const related = [...peerRelatedBySkill.get(skill.id)]
      .filter((peerId) => !directNeighborIds.has(peerId))
      .sort((a, b) => a.localeCompare(b));

    relationshipsBySkill.set(skill.id, {
      calls,
      calledBy,
      related,
    });
  }

  return relationshipsBySkill;
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return statSync(entry).ino === statSync(fileURLToPath(import.meta.url)).ino;
  } catch {
    return false;
  }
}

export function parseCodeowners(contents) {
  return parseCodeownersInternal(contents);
}

export function resolveCodeowners(rules, relativePath) {
  return resolveCodeownersInternal(rules, relativePath);
}

export async function fetchMergedPullRequests(options) {
  return fetchMergedPullRequestsInternal(options);
}

export async function buildCatalog({
  repoRoot = DEFAULT_REPO_ROOT,
  includeEnvOverlays = false,
  includeGitHistory = true,
  prMetadata = null,
  fetchGitHub = true,
  githubToken = undefined,
  allowGhCli = false,
} = {}) {
  const sources = resolveSources(repoRoot, includeEnvOverlays);
  const primarySlug = inferGitHubSlug(repoRoot);
  let resolvedPrMetadata = prMetadata;

  if (!resolvedPrMetadata && fetchGitHub) {
    const token = resolveGitHubToken(githubToken, allowGhCli);
    if (token) {
      try {
        resolvedPrMetadata = await fetchMergedPullRequestsInternal({
          owner: primarySlug.owner,
          repo: primarySlug.repo,
          token,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        process.stderr.write(`build-catalog: GitHub PR enrichment skipped (${reason})\n`);
      }
    }
  }

  const skillsById = new Map();
  const detailsById = new Map();
  const skillSourcesById = new Map();

  for (const source of sources) {
    const slug = inferGitHubSlug(source.dir);
    const repoWebBase = `https://github.com/${slug.owner}/${slug.repo}`;
    const codeownersRules = parseCodeownersInternal(
      readTextIfExists(path.join(source.dir, '.github', 'CODEOWNERS')),
    );
    const sourcePrMetadata = source.kind === 'public' ? resolvedPrMetadata : null;
    const gitHistory = includeGitHistory
      ? collectGitSkillHistory(source.dir, sourcePrMetadata, repoWebBase)
      : new Map();

    const domainsDir = path.join(source.dir, 'domains');
    for (const domainEntry of safeReadDir(domainsDir)) {
      if (!domainEntry.isDirectory()) {
        continue;
      }
      const domain = domainEntry.name;
      const domainKnowledgeDir = path.join(domainsDir, domain, 'knowledge');
      const knowledgeFiles = listRelativeFiles(domainKnowledgeDir, 2);

      const skillsDir = path.join(domainsDir, domain, 'skills');
      for (const skillEntry of safeReadDir(skillsDir)) {
        if (!skillEntry.isDirectory()) {
          continue;
        }
        const dirName = skillEntry.name;
        const skillDir = path.join(skillsDir, dirName);
        const skillFile = path.join(skillDir, 'skill.md');
        const rawContents = readTextIfExists(skillFile);
        if (!rawContents) {
          continue;
        }

        const fm = parseFrontmatter(rawContents);
        const id = `${domain}/${dirName}`;
        const name = fm.name || dirName;
        const maturity = fm.maturity || 'stable';
        const isBase =
          isTruthy(fm.base) || (fm.base === undefined && isTruthy(fm.mandatory));
        const scope = fm.scope || 'project';
        const explicitOnly = isTruthy(fm['disable-model-invocation']);
        const repos = repoOverlays(skillDir);

        const overlays = {};
        for (const repoName of repos) {
          const overlayText = readTextIfExists(path.join(skillDir, 'repos', `${repoName}.md`));
          if (overlayText) {
            overlays[repoName] = bodyAfterFrontmatter(overlayText);
          }
        }

        const bundledFiles = {};
        const bundleCounts = {};
        for (const bundleName of BUNDLE_DIRS) {
          const files = listRelativeFiles(path.join(skillDir, bundleName), 3);
          if (files.length > 0) {
            bundledFiles[bundleName] = files;
            bundleCounts[bundleName] = files.length;
          }
        }
        if (knowledgeFiles.length > 0) {
          bundleCounts.knowledge = knowledgeFiles.length;
        }

        const relSkillMd = `domains/${domain}/skills/${dirName}/skill.md`;
        const codeowners = resolveCodeownersInternal(codeownersRules, relSkillMd);
        const history = gitHistory.get(id);
        const maintainers = history ? serializeMaintainers(history.maintainers) : [];

        skillsById.set(id, {
          id,
          domain,
          name,
          installedName: `${INSTALLED_PREFIX}${name}`,
          description: fm.description || '',
          maturity,
          base: isBase,
          scope,
          explicitOnly,
          repos,
          bundles: bundleCounts,
          codeowners,
          owner: serializePerson(history?.owner ?? null),
          maintainers,
          createdAt: history?.createdAt ?? null,
          updatedAt: history?.updatedAt ?? null,
          commitCount: history?.commitCount ?? 0,
          sourceKind: source.kind,
          sourceRepo: `${slug.owner}/${slug.repo}`,
          githubUrl: `${repoWebBase}/tree/main/domains/${domain}/skills/${dirName}`,
        });

        detailsById.set(id, {
          id,
          name,
          installedName: `${INSTALLED_PREFIX}${name}`,
          domain,
          githubUrl: `${repoWebBase}/tree/main/domains/${domain}/skills/${dirName}`,
          domainGithubUrl: `${repoWebBase}/tree/main/domains/${domain}`,
          commits: history ? [...history.commits].reverse() : [],
          body: bodyAfterFrontmatter(rawContents),
          overlays,
          bundledFiles,
          knowledgeFiles,
        });
        skillSourcesById.set(id, { skillDir });
      }
    }
  }

  const relationshipsBySkill = extractSkillRelationships(skillsById, detailsById, skillSourcesById);
  for (const [id, relationships] of relationshipsBySkill.entries()) {
    const skillEntry = skillsById.get(id);
    if (skillEntry) {
      skillEntry.relationships = relationships;
    }
    const detailEntry = detailsById.get(id);
    if (detailEntry) {
      detailEntry.relationships = relationships;
    }
  }

  const skills = [...skillsById.values()].sort((a, b) => {
    const domainDiff = a.domain.localeCompare(b.domain);
    if (domainDiff !== 0) {
      return domainDiff;
    }
    return a.name.localeCompare(b.name);
  });

  const domainMap = new Map();
  for (const skill of skills) {
    let entry = domainMap.get(skill.domain);
    if (!entry) {
      entry = {
        id: skill.domain,
        description: DOMAIN_DESCRIPTIONS[skill.domain] || `${skill.domain} domain skills.`,
        total: 0,
        stable: 0,
        experimental: 0,
        deprecated: 0,
        base: 0,
        codeowners: skill.codeowners,
      };
      domainMap.set(skill.domain, entry);
    }
    entry.total += 1;
    if (skill.maturity === 'experimental') {
      entry.experimental += 1;
    } else if (skill.maturity === 'deprecated') {
      entry.deprecated += 1;
    } else {
      entry.stable += 1;
    }
    if (skill.base) {
      entry.base += 1;
    }
  }

  const domains = [...domainMap.values()].sort((a, b) => a.id.localeCompare(b.id));
  const stats = {
    totalSkills: skills.length,
    totalDomains: domains.length,
    baseSkills: skills.filter((s) => s.base).length,
    stableSkills: skills.filter((s) => s.maturity === 'stable').length,
    experimentalSkills: skills.filter((s) => s.maturity === 'experimental').length,
    deprecatedSkills: skills.filter((s) => s.maturity === 'deprecated').length,
    explicitWorkflows: skills.filter((s) => s.explicitOnly).length,
  };

  const catalog = {
    schemaVersion: 1,
    packageVersion: readPackageVersion(repoRoot),
    repository: `${primarySlug.owner}/${primarySlug.repo}`,
    repositoryUrl: `https://github.com/${primarySlug.owner}/${primarySlug.repo}`,
    knownRepos: KNOWN_REPOS,
    hasPrivateOverlay: sources.some((s) => s.kind === 'overlay'),
    stats,
    domains,
    skills,
  };

  return { catalog, details: detailsById };
}

export async function writeCatalogDist({
  repoRoot = DEFAULT_REPO_ROOT,
  outDir = DEFAULT_OUT_DIR,
  includeEnvOverlays = false,
  fetchGitHub = true,
  githubToken = undefined,
  allowGhCli = false,
} = {}) {
  const { catalog, details } = await buildCatalog({
    repoRoot,
    includeEnvOverlays,
    fetchGitHub,
    githubToken,
    allowGhCli,
  });

  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, '.nojekyll'), '');
  writeFileSync(path.join(outDir, 'catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`);

  for (const [id, detail] of details.entries()) {
    const [domain, skillDir] = id.split('/');
    const targetDir = path.join(outDir, 'skills', domain);
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(path.join(targetDir, `${skillDir}.json`), `${JSON.stringify(detail, null, 2)}\n`);
  }

  for (const assetName of STATIC_ASSET_FILES) {
    const src = path.join(SITE_DIR, assetName);
    if (existsSync(src)) {
      copyFileSync(src, path.join(outDir, assetName));
    }
  }

  return { catalog, details, outDir };
}

if (invokedDirectly()) {
  const args = process.argv.slice(2);
  let outDir = DEFAULT_OUT_DIR;
  let includeEnvOverlays = false;
  let fetchGitHub = true;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i += 1;
    } else if (args[i] === '--include-overlays') {
      includeEnvOverlays = true;
    } else if (args[i] === '--no-github') {
      fetchGitHub = false;
    }
  }

  const { catalog } = await writeCatalogDist({
    repoRoot: DEFAULT_REPO_ROOT,
    outDir,
    includeEnvOverlays,
    fetchGitHub,
    allowGhCli: true,
  });
  process.stdout.write(
    `Built catalog: ${catalog.stats.totalSkills} skills across ${catalog.stats.totalDomains} domains → ${outDir}\n`,
  );
}
