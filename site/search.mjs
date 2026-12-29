const SCORE_PHRASE_EXACT = 1200;
const SCORE_ID_EXACT = 1100;
const SCORE_NAME_EXACT = 1000;
const SCORE_PHRASE_EXACT_PERMUTATION = 850;
const SCORE_ID_PREFIX = 820;
const SCORE_NAME_LEADING_SEGMENT = 760;
const SCORE_NAME_PREFIX = 680;
const SCORE_AT_HANDLE_EXACT = 650;
const SCORE_NAME_SEGMENT_EXACT = 520;
const SCORE_PHRASE_LEADING_SEGMENT = 500;
const SCORE_ID_SUBSTRING = 450;
const SCORE_AT_HANDLE_PARTIAL = 420;
const SCORE_NAME_SEGMENT_PREFIX = 400;
const SCORE_PHRASE_PREFIX = 360;
const SCORE_NAME_SUBSTRING = 300;
const SCORE_DOMAIN_EXACT = 240;
const SCORE_DOMAIN_PREFIX = 180;
const SCORE_PERSON_EXACT = 180;
const SCORE_DOMAIN_SUBSTRING = 130;
const SCORE_PERSON_PARTIAL = 110;
const SCORE_META_MATCH = 90;
const SCORE_DESC_WORD_EXACT = 75;
const SCORE_DESC_WORD_PREFIX = 55;
const SCORE_DESC_SUBSTRING = 35;

const SECONDARY_DOMAIN_BONUS = 60;
const MAX_NAME_COMPACTNESS_BONUS = 28;
const BASE_TIE_BONUS = 6;
const NON_EMPTY_MATCH_FLOOR = 1;

const MATURITY_TIE_BONUS = {
  stable: 15,
  experimental: 8,
  deprecated: 0,
};

const TARGET_REPO_FULL_LABELS = {
  all: 'All consumer repos',
  'metamask-mobile': 'MetaMask Mobile',
  'metamask-extension': 'MetaMask Extension',
  core: 'MetaMask Core',
  'va-mmcx-terminal': 'MetaMask Terminal',
  standalone: 'Web3 / Standalone',
};

const TARGET_REPO_SHORT_LABELS = {
  'metamask-mobile': 'Mobile',
  'metamask-extension': 'Extension',
  core: 'Core',
  'va-mmcx-terminal': 'Terminal',
  standalone: 'Standalone',
};

const COMPATIBLE_RESULT = Object.freeze({
  compatible: true,
  label: null,
  reason: null,
});

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function parseQueryTokens(rawQuery) {
  if (!rawQuery) {
    return [];
  }
  const rawParts = String(rawQuery).trim().toLowerCase().split(/\s+/u).filter(Boolean);
  const tokens = [];
  for (const raw of rawParts) {
    const isHandle = raw.startsWith('@');
    const value = raw.replace(/^[/@]+/u, '');
    if (value) {
      tokens.push({ raw, value, isHandle });
    }
  }
  return tokens;
}

function scoreSkillIdentity(skill, tokenValue) {
  const id = (skill.id || '').toLowerCase();
  const name = (skill.name || '').toLowerCase();
  const installedName = (skill.installedName || '').toLowerCase();

  if (id === tokenValue) {
    return SCORE_ID_EXACT;
  }
  if (name === tokenValue || installedName === tokenValue) {
    return SCORE_NAME_EXACT;
  }
  if (tokenValue.includes('/')) {
    if (id.startsWith(tokenValue)) {
      return SCORE_ID_PREFIX;
    }
    if (id.includes(tokenValue)) {
      return SCORE_ID_SUBSTRING;
    }
  }

  if (name.startsWith(`${tokenValue}-`) || installedName.startsWith(`${tokenValue}-`)) {
    return SCORE_NAME_LEADING_SEGMENT;
  }
  if (name.startsWith(tokenValue) || installedName.startsWith(tokenValue)) {
    return SCORE_NAME_PREFIX;
  }

  const segments = name.split('-').filter(Boolean);
  if (segments.includes(tokenValue)) {
    return SCORE_NAME_SEGMENT_EXACT;
  }
  if (segments.some((segment) => segment.startsWith(tokenValue))) {
    return SCORE_NAME_SEGMENT_PREFIX;
  }
  if (name.includes(tokenValue) || installedName.includes(tokenValue)) {
    return SCORE_NAME_SUBSTRING;
  }
  return 0;
}

function scoreDomain(skill, tokenValue) {
  const domain = (skill.domain || '').toLowerCase();
  if (!domain) {
    return 0;
  }
  if (domain === tokenValue) {
    return SCORE_DOMAIN_EXACT;
  }
  if (domain.startsWith(tokenValue)) {
    return SCORE_DOMAIN_PREFIX;
  }
  if (domain.includes(tokenValue)) {
    return SCORE_DOMAIN_SUBSTRING;
  }
  return 0;
}

function collectPeopleEntries(skill) {
  const entries = [];
  if (skill.owner) {
    if (skill.owner.login) {
      entries.push(skill.owner.login.toLowerCase());
    }
    if (skill.owner.name) {
      entries.push(skill.owner.name.toLowerCase());
    }
  }
  for (const maintainer of skill.maintainers || []) {
    if (maintainer.login) {
      entries.push(maintainer.login.toLowerCase());
    }
    if (maintainer.name) {
      entries.push(maintainer.name.toLowerCase());
    }
  }
  for (const team of skill.codeowners || []) {
    entries.push(team.toLowerCase().replace(/^@/u, ''));
  }
  return entries;
}

function scorePeopleAndTeams(skill, tokenValue, isHandle) {
  const entries = collectPeopleEntries(skill);
  const hasExact = entries.some((entry) => entry === tokenValue);
  if (hasExact) {
    if (isHandle) {
      return SCORE_AT_HANDLE_EXACT;
    }
    return SCORE_PERSON_EXACT;
  }
  const hasPartial = entries.some((entry) => entry.includes(tokenValue));
  if (hasPartial) {
    if (isHandle) {
      return SCORE_AT_HANDLE_PARTIAL;
    }
    return SCORE_PERSON_PARTIAL;
  }
  return 0;
}

function scoreMetadata(skill, tokenValue) {
  const maturity = (skill.maturity || '').toLowerCase();
  if (maturity.includes(tokenValue)) {
    return SCORE_META_MATCH;
  }
  const repos = skill.repos || [];
  const matchesRepo = repos.some((repo) => repo.toLowerCase().includes(tokenValue));
  if (matchesRepo) {
    return SCORE_META_MATCH;
  }
  return 0;
}

function scoreDescription(skill, tokenValue) {
  const description = (skill.description || '').toLowerCase();
  if (!description || !description.includes(tokenValue)) {
    return 0;
  }
  const escaped = escapeRegExp(tokenValue);
  const exactWordPattern = new RegExp(`(?<![a-z0-9-])${escaped}(?![a-z0-9-])`, 'u');
  if (exactWordPattern.test(description)) {
    return SCORE_DESC_WORD_EXACT;
  }
  const prefixWordPattern = new RegExp(`(?<![a-z0-9-])${escaped}`, 'u');
  if (prefixWordPattern.test(description)) {
    return SCORE_DESC_WORD_PREFIX;
  }
  return SCORE_DESC_SUBSTRING;
}

function scoreSingleToken(skill, token) {
  const identityScore = scoreSkillIdentity(skill, token.value);
  const domainScore = scoreDomain(skill, token.value);
  const peopleScore = scorePeopleAndTeams(skill, token.value, token.isHandle);
  const metaScore = scoreMetadata(skill, token.value);
  const descScore = scoreDescription(skill, token.value);

  const bestScore = Math.max(identityScore, domainScore, peopleScore, metaScore, descScore);
  if (bestScore === 0) {
    return { score: 0, matchedIdentity: false };
  }

  let total = bestScore;
  if (identityScore > 0 && domainScore > 0) {
    total += SECONDARY_DOMAIN_BONUS;
  }
  return {
    score: total,
    matchedIdentity: identityScore > 0,
  };
}

function scoreFullPhrase(skill, tokens) {
  if (tokens.length === 0) {
    return 0;
  }
  if (tokens.some((token) => token.isHandle)) {
    return 0;
  }

  const querySegments = tokens.map((token) => token.value.replace(/^mms-/u, ''));
  const phraseSlug = querySegments.join('-');
  const name = (skill.name || '').toLowerCase();
  if (name === phraseSlug) {
    return SCORE_PHRASE_EXACT;
  }

  if (querySegments.length >= 2) {
    const nameSegments = name.split('-').filter(Boolean);
    if (nameSegments.length === querySegments.length) {
      const sortedName = [...nameSegments].sort().join('\0');
      const sortedQuery = [...querySegments].sort().join('\0');
      if (sortedName === sortedQuery) {
        return SCORE_PHRASE_EXACT_PERMUTATION;
      }
    }
  }

  if (name.startsWith(`${phraseSlug}-`)) {
    return SCORE_PHRASE_LEADING_SEGMENT;
  }
  if (name.startsWith(phraseSlug)) {
    return SCORE_PHRASE_PREFIX;
  }
  return 0;
}

function formatSupportedReposList(repos) {
  const names = repos.map((repo) => TARGET_REPO_SHORT_LABELS[repo] || repo);
  if (names.length <= 1) {
    return names[0] || 'specific repos';
  }
  if (names.length === 2) {
    return `${names[0]} & ${names[1]}`;
  }
  const head = names.slice(0, -1).join(', ');
  const tail = names[names.length - 1];
  return `${head} & ${tail}`;
}

export function scoreSkillQuery(skill, rawQuery) {
  if (!skill) {
    return 0;
  }
  const tokens = parseQueryTokens(rawQuery);
  if (tokens.length === 0) {
    return NON_EMPTY_MATCH_FLOOR;
  }

  let totalScore = 0;
  let hasIdentityMatch = false;

  for (const token of tokens) {
    const tokenResult = scoreSingleToken(skill, token);
    if (tokenResult.score === 0) {
      return 0;
    }
    totalScore += tokenResult.score;
    if (tokenResult.matchedIdentity) {
      hasIdentityMatch = true;
    }
  }

  const phraseBonus = scoreFullPhrase(skill, tokens);
  totalScore += phraseBonus;
  if (phraseBonus > 0) {
    hasIdentityMatch = true;
  }

  if (hasIdentityMatch) {
    const nameLen = (skill.name || '').length;
    const compactnessBonus = Math.max(0, MAX_NAME_COMPACTNESS_BONUS - nameLen);
    totalScore += compactnessBonus;
  }

  const maturityBonus = MATURITY_TIE_BONUS[skill.maturity] ?? 0;
  totalScore += maturityBonus;
  if (skill.base) {
    totalScore += BASE_TIE_BONUS;
  }

  return totalScore;
}

export function matchesSkillQuery(skill, rawQuery) {
  return scoreSkillQuery(skill, rawQuery) > 0;
}

export function rankSkillsByQuery(skills, rawQuery) {
  if (!Array.isArray(skills)) {
    return [];
  }
  const tokens = parseQueryTokens(rawQuery);
  if (tokens.length === 0) {
    return [...skills];
  }

  const scored = [];
  for (const skill of skills) {
    const score = scoreSkillQuery(skill, rawQuery);
    if (score > 0) {
      scored.push({ skill, score });
    }
  }

  scored.sort((a, b) => {
    const scoreDiff = b.score - a.score;
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    const nameDiff = (a.skill.name || '').localeCompare(b.skill.name || '');
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return (a.skill.domain || '').localeCompare(b.skill.domain || '');
  });

  return scored.map((entry) => entry.skill);
}

export function isSkillCompatibleWithRepo(skill, targetRepo) {
  if (!skill || !targetRepo || targetRepo === 'all') {
    return true;
  }
  const repos = Array.isArray(skill.repos) ? skill.repos : [];
  if (targetRepo === 'standalone') {
    return repos.length === 0;
  }
  if (repos.length === 0) {
    return true;
  }
  return repos.includes(targetRepo);
}

export function describeRepoCompatibility(skill, targetRepo) {
  if (isSkillCompatibleWithRepo(skill, targetRepo)) {
    return COMPATIBLE_RESULT;
  }
  const repos = Array.isArray(skill?.repos) ? skill.repos : [];
  const shortTarget = TARGET_REPO_SHORT_LABELS[targetRepo] || targetRepo;
  const fullTarget = TARGET_REPO_FULL_LABELS[targetRepo] || targetRepo;
  const supported = formatSupportedReposList(repos);
  return {
    compatible: false,
    label: `Not for ${shortTarget}`,
    reason: `Targets ${supported} only — selected install target is ${fullTarget}`,
  };
}
