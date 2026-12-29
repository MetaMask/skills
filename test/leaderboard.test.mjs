import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  buildLeaderboard,
  filterLeaderboardEntries,
  findContributor,
  matchesPersonFilter,
  normalizeContributorKey,
} from '../site/leaderboard.mjs';

function makeSkill(overrides) {
  return {
    id: 'general/sample',
    domain: 'general',
    name: 'sample',
    installedName: 'mms-sample',
    description: 'Sample skill.',
    maturity: 'stable',
    base: false,
    repos: [],
    owner: null,
    maintainers: [],
    codeowners: [],
    ...overrides,
  };
}

describe('Contributors leaderboard and role-aware person filtering', () => {
  test('aggregates top owners, top maintainers, activity totals, and per-role domain expertise', () => {
    const skills = [
      makeSkill({
        id: 'performance/perf-a',
        domain: 'performance',
        owner: { login: 'Alice', name: 'Alice Chen', avatarUrl: 'https://avatars/alice' },
        maintainers: [
          { login: 'bob', name: 'Bob Diaz', roles: ['committer', 'reviewer'], commits: 3, reviews: 2 },
        ],
      }),
      makeSkill({
        id: 'performance/perf-b',
        domain: 'performance',
        owner: { login: 'alice', name: 'Alice Chen' },
        maintainers: [
          { login: 'bob', name: 'Bob Diaz', roles: ['reviewer'], commits: 0, reviews: 4 },
          { login: 'carol', name: 'Carol Wu', roles: ['committer'], commits: 2, reviews: 0 },
        ],
      }),
      makeSkill({
        id: 'testing/test-a',
        domain: 'testing',
        owner: { login: 'carol', name: 'Carol Wu' },
        maintainers: [
          { login: 'alice', name: 'Alice Chen', roles: ['reviewer'], commits: 0, reviews: 1 },
          { login: 'carol-peer', name: 'Dave', roles: ['reviewer'], commits: 0, reviews: 1 },
        ],
      }),
      makeSkill({
        id: 'ui/ui-a',
        domain: 'ui',
        owner: { login: 'bob', name: 'Bob Diaz' },
        maintainers: [
          { login: 'carol', name: 'Carol Wu', roles: ['committer'], commits: 4, reviews: 1 },
        ],
      }),
    ];

    const board = buildLeaderboard(skills);

    assert.equal(board.totals.contributors, 4);
    assert.equal(board.totals.owners, 3);
    assert.equal(board.totals.maintainers, 4);
    assert.equal(board.totals.domainsCovered, 3);

    assert.deepEqual(
      board.owners.map((entry) => ({
        key: entry.key,
        rank: entry.ownerRank,
        owned: entry.ownedCount,
        maintained: entry.maintainedCount,
      })),
      [
        { key: 'alice', rank: 1, owned: 2, maintained: 1 },
        { key: 'bob', rank: 2, owned: 1, maintained: 2 },
        { key: 'carol', rank: 3, owned: 1, maintained: 2 },
      ],
    );

    const alice = findContributor(board, '@Alice');
    assert.ok(alice);
    assert.equal(alice.person.avatarUrl, 'https://avatars/alice');
    assert.deepEqual(alice.ownedDomains, [{ domain: 'performance', count: 2, share: 100 }]);
    assert.deepEqual(alice.maintainedDomains, [{ domain: 'testing', count: 1, share: 100 }]);
    assert.equal(alice.allDomains[0].domain, 'performance');
    assert.equal(alice.allDomains[0].count, 2);

    // Carol and Bob both maintain 2 skills; Carol has 6 commits + 1 review (score 13) vs Bob's 3 commits + 6 reviews (score 12)
    assert.equal(board.maintainers[0].key, 'carol');
    assert.equal(board.maintainers[0].maintainerCommits, 6);
    assert.equal(board.maintainers[0].maintainerReviews, 1);
    assert.equal(board.maintainers[1].key, 'bob');
    assert.equal(board.maintainers[1].maintainerCommits, 3);
    assert.equal(board.maintainers[1].maintainerReviews, 6);
  });

  test('resolves contributors by handle or display name and supports role-scoped skill matching', () => {
    const skill = makeSkill({
      id: 'platform/deeplink',
      domain: 'platform',
      owner: { login: 'MajorLift', name: 'Jongsun' },
      maintainers: [{ login: 'andrepimenta', name: 'Andre Pimenta', roles: ['reviewer'], commits: 0, reviews: 2 }],
      codeowners: ['@MetaMask/mobile-platform'],
    });

    assert.equal(normalizeContributorKey('@MajorLift'), 'majorlift');

    assert.equal(matchesPersonFilter(skill, 'MajorLift', 'all'), true);
    assert.equal(matchesPersonFilter(skill, '@MajorLift', 'owner'), true);
    assert.equal(matchesPersonFilter(skill, 'Jongsun', 'owner'), true);
    assert.equal(matchesPersonFilter(skill, 'MajorLift', 'maintainer'), false);

    assert.equal(matchesPersonFilter(skill, 'andrepimenta', 'all'), true);
    assert.equal(matchesPersonFilter(skill, 'Andre Pimenta', 'maintainer'), true);
    assert.equal(matchesPersonFilter(skill, 'andrepimenta', 'owner'), false);

    assert.equal(matchesPersonFilter(skill, '@MetaMask/mobile-platform', 'all'), true);
    assert.equal(matchesPersonFilter(skill, '@MetaMask/mobile-platform', 'owner'), false);

    const board = buildLeaderboard([skill]);
    assert.equal(findContributor(board, 'Jongsun')?.filterValue, 'MajorLift');
    assert.equal(findContributor(board, '@andrepimenta')?.filterValue, 'andrepimenta');
  });

  test('filters leaderboard rows by handle, display name, role-specific domain focus, and maintainer role', () => {
    const skills = [
      makeSkill({
        id: 'assets/nft',
        domain: 'assets',
        owner: { login: 'Prithpal-Sooriya', name: 'Prithpal Sooriya' },
        maintainers: [
          { login: 'rvelaz', name: 'R Velaz', roles: ['reviewer'], commits: 0, reviews: 2 },
        ],
      }),
      makeSkill({
        id: 'testing/mobile-testing',
        domain: 'testing',
        owner: { login: 'racitores', name: 'Ramon AC' },
        maintainers: [
          { login: 'Prithpal-Sooriya', name: 'Prithpal Sooriya', roles: ['committer'], commits: 1, reviews: 0 },
        ],
      }),
    ];

    const board = buildLeaderboard(skills);

    // Prithpal owns assets (not testing), and maintains testing (not assets)
    const ownersInTesting = filterLeaderboardEntries(board.owners, 'testing', 'owner');
    assert.deepEqual(
      ownersInTesting.map((e) => e.key),
      ['racitores'],
    );

    const maintainersInTesting = filterLeaderboardEntries(board.maintainers, 'testing', 'maintainer');
    assert.deepEqual(
      maintainersInTesting.map((e) => e.key),
      ['prithpal-sooriya'],
    );

    const byFullName = filterLeaderboardEntries(board.owners, 'ramon', 'owner');
    assert.deepEqual(
      byFullName.map((e) => e.key),
      ['racitores'],
    );

    const reviewersInAssets = filterLeaderboardEntries(board.maintainers, 'assets reviewer', 'maintainer');
    assert.deepEqual(
      reviewersInAssets.map((e) => e.key),
      ['rvelaz'],
    );
  });
});
