import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import {
  buildCatalog,
  parseCodeowners,
  resolveCodeowners,
  sanitizeCommitSubject,
  writeCatalogDist,
} from '../site/build-catalog.mjs';
import { buildLeaderboard } from '../site/leaderboard.mjs';
import { createCatalogServer } from '../site/serve-catalog.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/u;

function createFixtureRepo(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mms-catalog-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const baseEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: '1',
  };

  const git = (args, authorName = 'Alice', authorEmail = '101+alice@users.noreply.github.com', date = '2026-01-10T10:00:00Z') =>
    execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        ...baseEnv,
        GIT_AUTHOR_NAME: authorName,
        GIT_AUTHOR_EMAIL: authorEmail,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: authorName,
        GIT_COMMITTER_EMAIL: authorEmail,
        GIT_COMMITTER_DATE: date,
      },
    }).trim();

  git(['init', '-b', 'main']);
  mkdirSync(path.join(dir, 'tools'), { recursive: true });
  mkdirSync(path.join(dir, '.github'), { recursive: true });
  writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: '@metamask/skills', version: '0.7.0' }, null, 2),
  );
  writeFileSync(
    path.join(dir, '.github', 'CODEOWNERS'),
    [
      '* @MetaMask/extension-platform @MetaMask/mobile-platform',
      '/domains/**/*.md',
      '/domains/testing/ @MetaMask/qa',
      '/domains/platform/ @MetaMask/extension-platform @MetaMask/mobile-platform @MetaMask/core-platform',
      '/domains/platform/skills/analytics/ @MetaMask/data-council @MetaMask/mobile-platform',
    ].join('\n'),
  );

  return { dir, git };
}

describe('CODEOWNERS resolution', () => {
  test('applies last non-empty matching pattern and ignores empty markdown review exemptions', () => {
    const rules = parseCodeowners(
      [
        '* @MetaMask/extension-platform @MetaMask/mobile-platform',
        '/domains/**/*.md',
        '/domains/testing/ @MetaMask/qa',
        '/domains/platform/ @MetaMask/extension-platform @MetaMask/mobile-platform',
        '/domains/platform/skills/analytics/ @MetaMask/data-council @MetaMask/mobile-platform',
      ].join('\n'),
    );

    assert.deepEqual(resolveCodeowners(rules, 'domains/testing/skills/mobile-testing/skill.md'), [
      '@MetaMask/qa',
    ]);
    assert.deepEqual(resolveCodeowners(rules, 'domains/platform/skills/analytics/skill.md'), [
      '@MetaMask/data-council',
      '@MetaMask/mobile-platform',
    ]);
    assert.deepEqual(resolveCodeowners(rules, 'domains/ci/skills/ci-run-triage/skill.md'), [
      '@MetaMask/extension-platform',
      '@MetaMask/mobile-platform',
    ]);
  });
});

describe('sanitizeCommitSubject', () => {
  test('redacts email addresses without reintroducing unsafe multi-character HTML sequences', () => {
    assert.equal(
      sanitizeCommitSubject('chore: global typo sweep for ops@consensys.net (#40)'),
      'chore: global typo sweep for [redacted] (#40)',
    );
    const nested = sanitizeCommitSubject('fix: <scrip<ops@consensys.net>t>alert(1)</script>');
    assert.equal(nested.includes('@'), false);
    assert.equal(nested.includes('<script'), false);
    assert.equal(nested, 'fix: <scrip<[redacted]>t>alert(1)</script>');
    assert.equal(sanitizeCommitSubject('   '), 'Update skill');
  });
});

describe('buildCatalog', () => {
  test('extracts skill metadata, tracks renames, merges PR reviewers, filters bulk sweeps, and strips all emails', async (t) => {
    const { dir, git } = createFixtureRepo(t);

    // Commit 1: Alice introduces skill under old domain `coding/legacy-testing`
    const legacyDir = path.join(dir, 'domains', 'coding', 'skills', 'legacy-testing');
    mkdirSync(path.join(legacyDir, 'references'), { recursive: true });
    writeFileSync(
      path.join(legacyDir, 'skill.md'),
      [
        '---',
        'name: legacy-testing',
        'description: Run mobile test suites reliably.',
        'maturity: experimental',
        '---',
        '# Legacy Testing',
        '',
        'Initial body.',
      ].join('\n'),
    );
    writeFileSync(path.join(legacyDir, 'references', 'guide.md'), '# Guide\n');
    git(['add', '.']);
    git(['commit', '-m', 'feat: add legacy-testing skill (#10)'], 'Alice Dev', 'alice@consensys.net', '2026-01-05T12:00:00Z');
    const sha1 = git(['rev-parse', 'HEAD']);

    // Commit 2: Bob renames skill to `testing/mobile-testing`, promotes to stable + base, adds repo overlay
    const newDir = path.join(dir, 'domains', 'testing', 'skills', 'mobile-testing');
    mkdirSync(path.join(dir, 'domains', 'testing', 'skills'), { recursive: true });
    mkdirSync(path.join(dir, 'domains', 'testing', 'knowledge'), { recursive: true });
    writeFileSync(path.join(dir, 'domains', 'testing', 'knowledge', 'layers.md'), '# Layers\n');
    git(['mv', 'domains/coding/skills/legacy-testing', 'domains/testing/skills/mobile-testing']);
    mkdirSync(path.join(newDir, 'repos'), { recursive: true });
    writeFileSync(
      path.join(newDir, 'skill.md'),
      [
        '---',
        'name: mobile-testing',
        'description: Single MetaMask Mobile testing entrypoint for unit, component-view, integration, and Appium E2E.',
        'maturity: stable',
        'base: true',
        'disable-model-invocation: true',
        '---',
        '# Mobile Testing',
        '',
        'Updated body.',
      ].join('\n'),
    );
    writeFileSync(
      path.join(newDir, 'repos', 'metamask-mobile.md'),
      ['---', 'repo: metamask-mobile', 'parent: mobile-testing', '---', 'Mobile overlay guidance.'].join('\n'),
    );
    git(['add', '.']);
    git(
      ['commit', '-m', 'feat(testing): promote mobile-testing (#22)'],
      'Bob Maintainer',
      '202+bobm@users.noreply.github.com',
      '2026-02-10T15:30:00Z',
    );
    const sha2 = git(['rev-parse', 'HEAD']);

    // Commit 3: Bot commit on the skill (must be ignored)
    writeFileSync(path.join(newDir, 'references', 'guide.md'), '# Guide v2\n');
    git(['add', '.']);
    git(
      ['commit', '-m', 'chore: bot formatting'],
      'github-actions[bot]',
      '41898282+github-actions[bot]@users.noreply.github.com',
      '2026-02-12T00:00:00Z',
    );

    // Commit 4: Initial bulk import of 12 skills by Dana (must STILL set Dana as owner of those 12!)
    for (let i = 1; i <= 12; i += 1) {
      const bulkDir = path.join(dir, 'domains', 'platform', 'skills', `skill-${i}`);
      mkdirSync(bulkDir, { recursive: true });
      writeFileSync(
        path.join(bulkDir, 'skill.md'),
        `---\nname: skill-${i}\ndescription: Platform skill ${i}\n---\nBody ${i}\n`,
      );
    }
    git(['add', '.']);
    git(
      ['commit', '-m', 'feat: seed platform skills (#30)'],
      'Dana Seed',
      '303+danaseed@users.noreply.github.com',
      '2026-02-15T09:00:00Z',
    );

    // Commit 5: Repo-wide chore sweep touching >10 existing skills by Sweeper (must NOT add Sweeper as maintainer)
    for (let i = 1; i <= 11; i += 1) {
      const bulkFile = path.join(dir, 'domains', 'platform', 'skills', `skill-${i}`, 'skill.md');
      writeFileSync(
        bulkFile,
        `---\nname: skill-${i}\ndescription: Platform skill ${i} updated\n---\nBody ${i} swept\n`,
      );
    }
    writeFileSync(path.join(newDir, 'references', 'guide.md'), '# Guide v3 swept\n');
    git(['add', '.']);
    git(
      ['commit', '-m', 'chore: global typo sweep for ops@consensys.net (#40)'],
      'Global Sweeper',
      'sweeper@consensys.net',
      '2026-03-01T09:00:00Z',
    );
    const sha5 = git(['rev-parse', 'HEAD']);

    // Commit 6: Bot-authored commit with human Co-authored-by trailer must attribute human owner without leaking email
    const coAuthoredDir = path.join(dir, 'domains', 'assets', 'skills', 'epic-decomposer');
    mkdirSync(coAuthoredDir, { recursive: true });
    writeFileSync(
      path.join(coAuthoredDir, 'skill.md'),
      '---\nname: epic-decomposer\ndescription: Decompose epics.\n---\nBody.\n',
    );
    git(['add', '.']);
    git(
      [
        'commit',
        '-m',
        'feat: add epic-decomposer\n\nCo-authored-by: Prithpal Sooriya <prithpal@consensys.net>',
      ],
      'Cursor Agent',
      'agent@cursor.com',
      '2026-03-02T10:00:00Z',
    );

    const prMetadata = new Map([
      [
        10,
        {
          number: 10,
          oid: sha1,
          authorLogin: 'alicedev',
          reviewers: ['carolrev'],
        },
      ],
      [
        22,
        {
          number: 22,
          oid: sha2,
          authorLogin: 'bobm',
          reviewers: ['evarev', 'alicedev'],
        },
      ],
    ]);

    const { catalog, details } = await buildCatalog({
      repoRoot: dir,
      prMetadata,
      fetchGitHub: false,
    });

    assert.equal(catalog.skills.length, 14);

    const coAuthored = catalog.skills.find((s) => s.id === 'assets/epic-decomposer');
    assert.ok(coAuthored?.owner, 'expected human Co-authored-by fallback on bot-authored skill');
    assert.equal(coAuthored.owner.name, 'Prithpal Sooriya');

    const mobileTesting = catalog.skills.find((s) => s.id === 'testing/mobile-testing');
    assert.ok(mobileTesting, 'expected testing/mobile-testing in catalog');
    assert.equal(mobileTesting.installedName, 'mms-mobile-testing');
    assert.equal(mobileTesting.maturity, 'stable');
    assert.equal(mobileTesting.base, true);
    assert.equal(mobileTesting.scope, 'project');
    assert.equal(mobileTesting.explicitOnly, true);
    assert.deepEqual(mobileTesting.repos, ['metamask-mobile']);
    assert.deepEqual(mobileTesting.codeowners, ['@MetaMask/qa']);
    assert.equal(mobileTesting.bundles.references, 1);
    assert.equal(mobileTesting.bundles.knowledge, 1);

    // Owner tracked across git mv + mapped via PR metadata without exposing email
    assert.equal(mobileTesting.owner?.login, 'alicedev');
    assert.equal(mobileTesting.createdAt, '2026-01-05T12:00:00Z');

    // Maintainers include Bob (committer), Carol (PR #10 reviewer), Eva (PR #22 reviewer),
    // and exclude github-actions[bot], Global Sweeper (>10 skills sweep), and duplicate owner entry.
    const maintainerLogins = mobileTesting.maintainers.map((m) => m.login);
    assert.ok(maintainerLogins.includes('bobm'), 'expected committer bobm');
    assert.ok(maintainerLogins.includes('carolrev'), 'expected reviewer carolrev');
    assert.ok(maintainerLogins.includes('evarev'), 'expected reviewer evarev');
    assert.ok(!maintainerLogins.includes('alicedev'), 'owner should not be duplicated in maintainers');
    assert.equal(
      mobileTesting.maintainers.some((m) => m.name.includes('Sweeper') || m.name.includes('bot')),
      false,
      'bulk sweepers and bots must be excluded from maintainers',
    );

    // Bulk seed commit still assigns Dana as owner
    const seeded = catalog.skills.find((s) => s.id === 'platform/skill-1');
    assert.equal(seeded?.owner?.login, 'danaseed');
    assert.deepEqual(seeded?.maintainers, []);

    // Detail payload holds markdown body, repo overlay, and newest-first commit links across renames
    const detail = details.get('testing/mobile-testing');
    assert.ok(detail);
    assert.match(detail.body, /Updated body\./u);
    assert.equal(detail.overlays['metamask-mobile'], 'Mobile overlay guidance.');
    assert.equal(mobileTesting.commitCount, 3);
    assert.equal(detail.commits.length, mobileTesting.commitCount);
    assert.equal(detail.commits[0].sha, sha5);
    assert.equal(detail.commits[0].shortSha, sha5.slice(0, 7));
    assert.equal(detail.commits[0].url, `https://github.com/MetaMask/skills/commit/${sha5}`);
    assert.equal(detail.commits[0].subject.includes('@'), false);
    assert.equal(detail.commits[1].sha, sha2);
    assert.equal(detail.commits[1].author?.login, 'bobm');
    assert.equal(detail.commits[1].subject, 'feat(testing): promote mobile-testing (#22)');
    assert.equal(detail.commits[2].sha, sha1);
    assert.equal(detail.commits[2].author?.login, 'alicedev');
    assert.equal(detail.commits[2].date, '2026-01-05T12:00:00Z');
    assert.equal(detail.commits[2].url, `https://github.com/MetaMask/skills/commit/${sha1}`);

    // Zero email addresses anywhere in serialized output
    const serialized = JSON.stringify({ catalog, details: Object.fromEntries(details) });
    assert.equal(
      EMAIL_PATTERN.test(serialized),
      false,
      `expected zero email addresses in catalog payload, got match: ${serialized.match(EMAIL_PATTERN)?.[0]}`,
    );
  });

  test('builds the real MetaMask/skills repository cleanly with zero leaked emails and writes dist files', async (t) => {
    const outDir = mkdtempSync(path.join(os.tmpdir(), 'mms-catalog-dist-'));
    t.after(() => rmSync(outDir, { recursive: true, force: true }));

    const isShallowRepo =
      execFileSync('git', ['-C', REPO_ROOT, 'rev-parse', '--is-shallow-repository'], {
        encoding: 'utf8',
      }).trim() === 'true';

    const { catalog, details } = await writeCatalogDist({
      repoRoot: REPO_ROOT,
      outDir,
      fetchGitHub: false,
    });

    assert.ok(catalog.skills.length >= 100, `expected 100+ skills, got ${catalog.skills.length}`);
    assert.ok(catalog.domains.length >= 15, `expected 15+ domains, got ${catalog.domains.length}`);

    const epicDecomposer = catalog.skills.find((s) => s.id === 'assets/epic-decomposer');
    if (!isShallowRepo) {
      assert.ok(epicDecomposer?.owner, 'expected human Co-authored-by fallback on bot-authored skill');
      assert.equal(epicDecomposer.owner.name, 'Prithpal Sooriya');
    }

    const planning = catalog.skills.find((s) => s.id === 'planning/planning');
    assert.ok(planning?.relationships, 'expected relationships on catalog skill');
    const planningCallIds = planning.relationships.calls.map((edge) => edge.id);
    assert.deepEqual(
      planningCallIds,
      ['general/catalogue', 'performance/performance', 'planning/jira-brief', 'planning/planning-spec'],
    );
    const perfEdge = planning.relationships.calls.find((edge) => edge.id === 'performance/performance');
    assert.deepEqual(perfEdge?.repos, ['metamask-mobile']);

    const jiraBrief = catalog.skills.find((s) => s.id === 'planning/jira-brief');
    assert.deepEqual(jiraBrief?.relationships.calls, []);
    assert.ok(
      jiraBrief?.relationships.calledBy.some((edge) => edge.id === 'planning/planning'),
      'expected planning/jira-brief calledBy to include planning/planning',
    );

    const rawCatalog = readFileSync(path.join(outDir, 'catalog.json'), 'utf8');
    assert.equal(
      EMAIL_PATTERN.test(rawCatalog),
      false,
      `real catalog.json must never leak an email address, matched: ${rawCatalog.match(EMAIL_PATTERN)?.[0]}`,
    );
    assert.ok(existsSync(path.join(outDir, 'index.html')), 'expected index.html in dist');
    assert.ok(existsSync(path.join(outDir, 'styles.css')), 'expected styles.css in dist');
    assert.ok(existsSync(path.join(outDir, 'app.mjs')), 'expected app.mjs in dist');
    assert.ok(existsSync(path.join(outDir, 'search.mjs')), 'expected search.mjs in dist');
    assert.ok(existsSync(path.join(outDir, 'leaderboard.mjs')), 'expected leaderboard.mjs in dist');
    assert.ok(
      existsSync(path.join(outDir, 'skills', 'testing', 'mobile-testing.json')),
      'expected per-skill detail JSON in dist',
    );
    const mobileTestingCatalog = catalog.skills.find((s) => s.id === 'testing/mobile-testing');
    const mobileTestingDetail = JSON.parse(
      readFileSync(path.join(outDir, 'skills', 'testing', 'mobile-testing.json'), 'utf8'),
    );
    assert.equal(mobileTestingDetail.commits.length, mobileTestingCatalog?.commitCount);
    if (!isShallowRepo) {
      assert.ok(mobileTestingDetail.commits.length > 0, 'expected commits in full checkout');
    }
    if (mobileTestingDetail.commits.length > 0) {
      assert.match(
        mobileTestingDetail.commits[0].url,
        /^https:\/\/github\.com\/[^/]+\/[^/]+\/commit\/[0-9a-f]{40}$/u,
      );
    }

    for (const [id, detail] of details.entries()) {
      const commitsJson = JSON.stringify(detail.commits);
      assert.equal(
        EMAIL_PATTERN.test(commitsJson),
        false,
        `expected zero email addresses in commits for ${id}, matched: ${commitsJson.match(EMAIL_PATTERN)?.[0]}`,
      );
    }

    const board = buildLeaderboard(catalog.skills);
    if (!isShallowRepo) {
      assert.ok(board.totals.contributors > 10);
      assert.ok(board.owners.length > 5);
      assert.ok(board.maintainers.length > 5);
    }
    for (const ownerEntry of board.owners) {
      const domainSum = ownerEntry.ownedDomains.reduce((sum, item) => sum + item.count, 0);
      assert.equal(domainSum, ownerEntry.ownedCount);
    }
    for (const maintEntry of board.maintainers) {
      const domainSum = maintEntry.maintainedDomains.reduce((sum, item) => sum + item.count, 0);
      assert.equal(domainSum, maintEntry.maintainedCount);
    }
  });

  test('merges CONSENSYS_SKILLS_DIR private overlay when includeEnvOverlays is enabled', async (t) => {
    const { dir: publicDir, git: pubGit } = createFixtureRepo(t);
    const pubSkill = path.join(publicDir, 'domains', 'coding', 'skills', 'coding-guidelines');
    mkdirSync(pubSkill, { recursive: true });
    writeFileSync(
      path.join(pubSkill, 'skill.md'),
      '---\nname: coding-guidelines\ndescription: Public guidelines.\n---\nPublic body.\n',
    );
    pubGit(['add', '.']);
    pubGit(['commit', '-m', 'feat: public skill'], 'Public Author', 'pub@consensys.net');

    const { dir: privateDir, git: privGit } = createFixtureRepo(t);
    writeFileSync(path.join(privateDir, 'tools', 'install'), '#!/usr/bin/env bash\n');
    const privSkill = path.join(privateDir, 'domains', 'security', 'skills', 'internal-audit');
    mkdirSync(privSkill, { recursive: true });
    writeFileSync(
      path.join(privSkill, 'skill.md'),
      '---\nname: internal-audit\ndescription: Private internal security audit.\n---\nPrivate body.\n',
    );
    privGit(['add', '.']);
    privGit(['commit', '-m', 'feat: private skill'], 'Sec Author', 'sec@consensys.net');

    const prevOverlay = process.env.CONSENSYS_SKILLS_DIR;
    process.env.CONSENSYS_SKILLS_DIR = privateDir;
    t.after(() => {
      if (prevOverlay === undefined) {
        delete process.env.CONSENSYS_SKILLS_DIR;
      } else {
        process.env.CONSENSYS_SKILLS_DIR = prevOverlay;
      }
    });

    const { catalog } = await buildCatalog({
      repoRoot: publicDir,
      includeEnvOverlays: true,
      fetchGitHub: false,
    });

    assert.equal(catalog.hasPrivateOverlay, true);
    assert.equal(catalog.skills.length, 2);
    const overlaySkill = catalog.skills.find((s) => s.id === 'security/internal-audit');
    assert.ok(overlaySkill);
    assert.equal(overlaySkill.sourceKind, 'overlay');
    assert.equal(overlaySkill.owner?.login, null);
    assert.equal(overlaySkill.owner?.name, 'Sec Author');
    assert.equal(EMAIL_PATTERN.test(JSON.stringify(catalog)), false);
  });

  test('extracts outgoing calls, repo-scoped calls, deprecated redirects, reverse calledBy, related peers, and rejects false positives', async (t) => {
    const { dir, git } = createFixtureRepo(t);

    const writeSkill = (domain, name, skillMd, extras = {}) => {
      const skillDir = path.join(dir, 'domains', domain, 'skills', name);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(path.join(skillDir, 'skill.md'), skillMd);
      for (const [relPath, content] of Object.entries(extras)) {
        const fullPath = path.join(skillDir, relPath);
        mkdirSync(path.dirname(fullPath), { recursive: true });
        writeFileSync(fullPath, content);
      }
    };

    writeSkill(
      'planning',
      'planning',
      [
        '---',
        'name: planning',
        'description: Plan work and route to specialists.',
        '---',
        '# Planning',
        '',
        '1. Invoke `mms-jira-brief` when a ticket URL is present.',
        '2. Recommend `planning-spec` when large, and check `analytics` skill when tracking changes.',
        '3. Check `navigation` span latency in traces (not a skill call).',
        '',
        '## Related',
        '',
        '- `ui/accessibility` — for accessibility floor rules.',
      ].join('\n'),
      {
        'repos/metamask-mobile.md': [
          '---',
          'repo: metamask-mobile',
          'parent: planning',
          '---',
          'On Mobile, also run `performance/performance` before editing.',
        ].join('\n'),
      },
    );

    writeSkill(
      'planning',
      'jira-brief',
      [
        '---',
        'name: jira-brief',
        'description: Write a local ticket brief.',
        '---',
        '# Jira Brief',
        '',
        '`mms-planning` calls this skill when a browse URL is present. `mms-planning` then continues.',
      ].join('\n'),
    );

    writeSkill(
      'planning',
      'planning-spec',
      [
        '---',
        'name: planning-spec',
        'description: >-',
        '  Use after',
        '  mms-planning recommends a spec and the engineer confirms.',
        '---',
        '# Planning Spec',
        '',
        'Use it only after `mms-planning` recommends a spec.',
      ].join('\n'),
    );

    writeSkill(
      'platform',
      'analytics',
      '---\nname: analytics\ndescription: Segment event tracking.\n---\n# Analytics\n',
    );

    writeSkill(
      'platform',
      'navigation',
      '---\nname: navigation\ndescription: Named route navigation.\n---\n# Navigation\n',
    );

    writeSkill(
      'performance',
      'performance',
      '---\nname: performance\ndescription: React Native performance.\n---\n# Performance\n',
    );

    writeSkill(
      'performance',
      'old-perf',
      [
        '---',
        'name: old-perf',
        'description: Deprecated. Use `performance/performance` instead.',
        'maturity: deprecated',
        '---',
        '# Deprecated stub',
        '',
        'Moved to `mms-performance`.',
      ].join('\n'),
    );

    writeSkill(
      'ui',
      'accessibility',
      '---\nname: accessibility\ndescription: WCAG rules.\n---\n# Accessibility\n',
    );

    git(['add', '.']);
    git(['commit', '-m', 'feat: fixture graph skills']);

    const { catalog, details } = await buildCatalog({
      repoRoot: dir,
      fetchGitHub: false,
    });

    const byId = new Map(catalog.skills.map((s) => [s.id, s]));

    assert.deepEqual(byId.get('planning/planning').relationships, {
      calls: [
        { id: 'performance/performance', kind: 'calls', repos: ['metamask-mobile'] },
        { id: 'planning/jira-brief', kind: 'calls', repos: [] },
        { id: 'planning/planning-spec', kind: 'calls', repos: [] },
        { id: 'platform/analytics', kind: 'calls', repos: [] },
      ],
      calledBy: [],
      related: ['ui/accessibility'],
    });

    // False positive single-word `navigation` ("check `navigation` span") must NOT be linked
    assert.deepEqual(byId.get('platform/navigation').relationships, {
      calls: [],
      calledBy: [],
      related: [],
    });

    // Caller acknowledgements in jira-brief & multi-line YAML description of planning-spec must NOT invert direction
    assert.deepEqual(byId.get('planning/jira-brief').relationships, {
      calls: [],
      calledBy: [{ id: 'planning/planning', kind: 'calls', repos: [] }],
      related: [],
    });
    assert.deepEqual(byId.get('planning/planning-spec').relationships, {
      calls: [],
      calledBy: [{ id: 'planning/planning', kind: 'calls', repos: [] }],
      related: [],
    });

    // Deprecated stub emits kind: 'redirects' and target receives it in calledBy
    assert.deepEqual(byId.get('performance/old-perf').relationships.calls, [
      { id: 'performance/performance', kind: 'redirects', repos: [] },
    ]);
    assert.deepEqual(byId.get('performance/performance').relationships.calledBy, [
      { id: 'performance/old-perf', kind: 'redirects', repos: [] },
      { id: 'planning/planning', kind: 'calls', repos: ['metamask-mobile'] },
    ]);

    // Symmetric related peers appear on both sides and on detail payload
    assert.deepEqual(byId.get('ui/accessibility').relationships.related, ['planning/planning']);
    assert.deepEqual(
      details.get('planning/planning').relationships,
      byId.get('planning/planning').relationships,
    );
  });

  test('serves index, catalog.json, per-skill detail JSON, and rejects unknown paths', async (t) => {
    const { catalog, details } = await buildCatalog({
      repoRoot: REPO_ROOT,
      includeGitHistory: false,
      fetchGitHub: false,
    });
    const server = createCatalogServer({ catalog, details });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());

    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const indexRes = await fetch(`${base}/`);
    assert.equal(indexRes.status, 200);
    assert.match(await indexRes.text(), /MetaMask Skills/u);

    const catalogRes = await fetch(`${base}/catalog.json`);
    assert.equal(catalogRes.status, 200);
    const servedCatalog = await catalogRes.json();
    assert.equal(servedCatalog.skills.length, catalog.skills.length);

    const detailRes = await fetch(`${base}/skills/testing/mobile-testing.json`);
    assert.equal(detailRes.status, 200);
    const servedDetail = await detailRes.json();
    assert.equal(servedDetail.id, 'testing/mobile-testing');

    const leaderboardRes = await fetch(`${base}/leaderboard.mjs`);
    assert.equal(leaderboardRes.status, 200);
    assert.match(await leaderboardRes.text(), /buildLeaderboard/u);

    const missingRes = await fetch(`${base}/../package.json`);
    assert.equal(missingRes.status, 404);
  });
});
