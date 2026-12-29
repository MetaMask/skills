import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildCatalog } from '../site/build-catalog.mjs';
import {
  describeRepoCompatibility,
  isSkillCompatibleWithRepo,
  matchesSkillQuery,
  rankSkillsByQuery,
  scoreSkillQuery,
} from '../site/search.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeSkill(overrides) {
  return {
    id: 'general/sample',
    domain: 'general',
    name: 'sample',
    installedName: 'mms-sample',
    description: 'Sample description.',
    maturity: 'stable',
    base: false,
    repos: [],
    owner: { login: 'alice', name: 'Alice Smith' },
    maintainers: [],
    codeowners: ['@MetaMask/client-platform'],
    ...overrides,
  };
}

describe('Marketplace search relevance ranking', () => {
  let realSkills = [];

  before(async () => {
    const { catalog } = await buildCatalog({
      repoRoot: REPO_ROOT,
      includeGitHistory: false,
      fetchGitHub: false,
    });
    realSkills = catalog.skills;
  });

  test('ranks exact and prefix skill names ahead of domain-only and description-only matches for "planning"', () => {
    const ranked = rankSkillsByQuery(realSkills, 'planning');
    const rankedIds = ranked.map((skill) => skill.id);

    assert.equal(rankedIds[0], 'planning/planning');
    assert.equal(rankedIds[1], 'planning/planning-spec');
    assert.equal(rankedIds[2], 'planning/jira-brief');
    assert.ok(
      rankedIds.indexOf('performance/performance') > 2,
      'description-only match performance/performance must rank after planning domain skills',
    );
  });

  test('narrows explicit mms- and /mms- slug queries to matching installed names', () => {
    const mmsRanked = rankSkillsByQuery(realSkills, 'mms-planning').map((skill) => skill.id);
    assert.deepEqual(mmsRanked, ['planning/planning', 'planning/planning-spec']);

    const slashRanked = rankSkillsByQuery(realSkills, '/mms-planning').map((skill) => skill.id);
    assert.deepEqual(slashRanked, ['planning/planning', 'planning/planning-spec']);
  });

  test('ranks name prefix ahead of hyphen segment match ahead of domain and description for "plan"', () => {
    const rankedIds = rankSkillsByQuery(realSkills, 'plan').map((skill) => skill.id);
    assert.equal(rankedIds[0], 'planning/planning');
    assert.equal(rankedIds[1], 'planning/planning-spec');
    assert.equal(rankedIds[2], 'agentic/recipe-plan-and-dispatch');
    assert.equal(rankedIds[3], 'planning/jira-brief');
  });

  test('ranks multi-word queries by phrase and segment identity', () => {
    const specRanked = rankSkillsByQuery(realSkills, 'planning spec');
    assert.equal(specRanked[0]?.id, 'planning/planning-spec');

    const reviewRanked = rankSkillsByQuery(realSkills, 'pr review');
    assert.equal(reviewRanked[0]?.id, 'pr-workflow/review-pr');
  });

  test('prioritizes active skills over deprecated stubs on broad queries while keeping exact deprecated name lookups #1', () => {
    const skills = [
      makeSkill({
        id: 'testing/unit-testing',
        domain: 'testing',
        name: 'unit-testing',
        installedName: 'mms-unit-testing',
        description: 'Deprecated. Redirects to mobile-testing.',
        maturity: 'deprecated',
      }),
      makeSkill({
        id: 'testing/mobile-testing',
        domain: 'testing',
        name: 'mobile-testing',
        installedName: 'mms-mobile-testing',
        description: 'MetaMask Mobile testing entrypoint.',
        maturity: 'stable',
        base: true,
      }),
    ];

    const broadRanked = rankSkillsByQuery(skills, 'testing');
    assert.equal(broadRanked[0]?.id, 'testing/mobile-testing');

    const exactDeprecated = rankSkillsByQuery(skills, 'unit-testing');
    assert.equal(exactDeprecated[0]?.id, 'testing/unit-testing');
  });

  test('supports @handle and @team queries and gracefully handles empty or bare-@ input', () => {
    const ownedSkill = makeSkill({
      id: 'ui/tokens',
      domain: 'ui',
      name: 'tokens',
      installedName: 'mms-tokens',
      owner: { login: 'mganchas', name: 'Michael Ganchas' },
      codeowners: ['@MetaMask/design-system'],
    });
    const mentionOnlySkill = makeSkill({
      id: 'general/notes',
      domain: 'general',
      name: 'notes',
      installedName: 'mms-notes',
      description: 'Authored after reviewing notes with mganchas.',
      owner: { login: 'bob', name: 'Bob' },
    });

    const byHandle = rankSkillsByQuery([mentionOnlySkill, ownedSkill], '@mganchas');
    assert.equal(byHandle[0]?.id, 'ui/tokens');

    const byTeam = rankSkillsByQuery([mentionOnlySkill, ownedSkill], '@MetaMask/design-system');
    assert.deepEqual(
      byTeam.map((s) => s.id),
      ['ui/tokens'],
    );

    assert.equal(matchesSkillQuery(ownedSkill, ''), true);
    assert.equal(matchesSkillQuery(ownedSkill, '   '), true);
    assert.equal(matchesSkillQuery(ownedSkill, '@'), true);
    assert.ok(scoreSkillQuery(ownedSkill, '@mganchas') > scoreSkillQuery(mentionOnlySkill, '@mganchas'));
  });

  test('describes target-repo compatibility and labels dimmed inapplicable skills explicitly', () => {
    const coreOnly = makeSkill({
      id: 'swaps/add-evm-network-bridge-controller',
      domain: 'swaps',
      name: 'add-evm-network-bridge-controller',
      installedName: 'mms-add-evm-network-bridge-controller',
      repos: ['core'],
    });
    const extOnly = makeSkill({
      id: 'swaps/add-non-evm-network',
      domain: 'swaps',
      name: 'add-non-evm-network',
      installedName: 'mms-add-non-evm-network',
      repos: ['metamask-extension'],
    });
    const multiRepo = makeSkill({
      id: 'swaps/add-evm-network',
      domain: 'swaps',
      name: 'add-evm-network',
      installedName: 'mms-add-evm-network',
      repos: ['metamask-extension', 'metamask-mobile'],
    });
    const universal = makeSkill({
      id: 'web3-tools/gator-cli',
      domain: 'web3-tools',
      name: 'gator-cli',
      installedName: 'mms-gator-cli',
      repos: [],
    });

    assert.equal(isSkillCompatibleWithRepo(coreOnly, 'all'), true);
    assert.equal(isSkillCompatibleWithRepo(coreOnly, 'core'), true);
    assert.equal(isSkillCompatibleWithRepo(coreOnly, 'metamask-mobile'), false);
    assert.equal(isSkillCompatibleWithRepo(extOnly, 'metamask-mobile'), false);
    assert.equal(isSkillCompatibleWithRepo(multiRepo, 'metamask-mobile'), true);
    assert.equal(isSkillCompatibleWithRepo(universal, 'metamask-mobile'), true);
    assert.equal(isSkillCompatibleWithRepo(universal, 'standalone'), true);
    assert.equal(isSkillCompatibleWithRepo(multiRepo, 'standalone'), false);

    assert.deepEqual(describeRepoCompatibility(coreOnly, 'all'), {
      compatible: true,
      label: null,
      reason: null,
    });
    assert.deepEqual(describeRepoCompatibility(coreOnly, 'metamask-mobile'), {
      compatible: false,
      label: 'Not for Mobile',
      reason: 'Targets Core only — selected install target is MetaMask Mobile',
    });
    assert.deepEqual(describeRepoCompatibility(extOnly, 'metamask-mobile'), {
      compatible: false,
      label: 'Not for Mobile',
      reason: 'Targets Extension only — selected install target is MetaMask Mobile',
    });
    assert.deepEqual(describeRepoCompatibility(multiRepo, 'core'), {
      compatible: false,
      label: 'Not for Core',
      reason: 'Targets Extension & Mobile only — selected install target is MetaMask Core',
    });
    assert.deepEqual(describeRepoCompatibility(multiRepo, 'standalone'), {
      compatible: false,
      label: 'Not for Standalone',
      reason: 'Targets Extension & Mobile only — selected install target is Web3 / Standalone',
    });
  });
});
