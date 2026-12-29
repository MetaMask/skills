const OWNER_DOMAIN_WEIGHT = 2;
const MAINTAINER_DOMAIN_WEIGHT = 1;
const COMMIT_ACTIVITY_WEIGHT = 2;
const REVIEW_ACTIVITY_WEIGHT = 1;

function normalizeToken(rawValue) {
  if (!rawValue) {
    return '';
  }
  return String(rawValue).trim().replace(/^@+/u, '').toLowerCase();
}

function resolvePersonKey(person) {
  if (!person) {
    return '';
  }
  const primary = person.login || person.name || '';
  return normalizeToken(primary);
}

function mergePersonSnapshot(current, incoming) {
  if (!current) {
    return {
      login: incoming.login || null,
      name: incoming.name || incoming.login || 'Contributor',
      avatarUrl: incoming.avatarUrl || null,
      profileUrl: incoming.profileUrl || null,
    };
  }

  const nextLogin = current.login || incoming.login || null;
  const nextAvatar = current.avatarUrl || incoming.avatarUrl || null;
  const nextProfile = current.profileUrl || incoming.profileUrl || null;

  let nextName = current.name || incoming.name || nextLogin || 'Contributor';
  const currentMatchesLogin =
    Boolean(nextLogin) && normalizeToken(current.name) === normalizeToken(nextLogin);
  const incomingHasDistinctName =
    Boolean(incoming.name) && normalizeToken(incoming.name) !== normalizeToken(nextLogin);
  if (currentMatchesLogin && incomingHasDistinctName) {
    nextName = incoming.name;
  }

  return {
    login: nextLogin,
    name: nextName,
    avatarUrl: nextAvatar,
    profileUrl: nextProfile,
  };
}

function buildRoleDomainList(countsByDomain, totalForRole) {
  if (totalForRole <= 0) {
    return [];
  }
  const entries = Object.entries(countsByDomain).map(([domain, count]) => ({
    domain,
    count,
    share: Math.round((count / totalForRole) * 100),
  }));

  return entries.sort((a, b) => {
    const countDiff = b.count - a.count;
    if (countDiff !== 0) {
      return countDiff;
    }
    return a.domain.localeCompare(b.domain);
  });
}

function buildAllDomainList(ownedByDomain, maintainedByDomain, totalByDomain, totalSkills) {
  if (totalSkills <= 0) {
    return [];
  }
  const entries = Object.entries(totalByDomain).map(([domain, count]) => {
    const ownedCount = ownedByDomain[domain] || 0;
    const maintainedCount = maintainedByDomain[domain] || 0;
    const weight = ownedCount * OWNER_DOMAIN_WEIGHT + maintainedCount * MAINTAINER_DOMAIN_WEIGHT;
    return {
      domain,
      count,
      ownedCount,
      maintainedCount,
      weight,
      share: Math.round((count / totalSkills) * 100),
    };
  });

  return entries.sort((a, b) => {
    const countDiff = b.count - a.count;
    if (countDiff !== 0) {
      return countDiff;
    }
    const weightDiff = b.weight - a.weight;
    if (weightDiff !== 0) {
      return weightDiff;
    }
    return a.domain.localeCompare(b.domain);
  });
}

function ensureDraftContributor(draftsByKey, person) {
  const key = resolvePersonKey(person);
  if (!key) {
    return null;
  }
  const existing = draftsByKey[key];
  if (existing) {
    existing.person = mergePersonSnapshot(existing.person, person);
    return existing;
  }
  const created = {
    key,
    person: mergePersonSnapshot(null, person),
    ownedSkillIds: {},
    maintainedSkillIds: {},
    allSkillIds: {},
    ownedByDomain: {},
    maintainedByDomain: {},
    totalByDomain: {},
    rolesSeen: {},
    maintainerCommits: 0,
    maintainerReviews: 0,
  };
  draftsByKey[key] = created;
  return created;
}

function finalizeContributor(draft) {
  const ownedCount = Object.keys(draft.ownedSkillIds).length;
  const maintainedCount = Object.keys(draft.maintainedSkillIds).length;
  const totalSkills = Object.keys(draft.allSkillIds).length;
  const filterValue = draft.person.login || draft.person.name || draft.key;
  const maintenanceScore =
    draft.maintainerCommits * COMMIT_ACTIVITY_WEIGHT +
    draft.maintainerReviews * REVIEW_ACTIVITY_WEIGHT;

  const roles = [];
  if (draft.rolesSeen.committer) {
    roles.push('committer');
  }
  if (draft.rolesSeen.reviewer) {
    roles.push('reviewer');
  }

  return {
    key: draft.key,
    filterValue,
    person: draft.person,
    ownedCount,
    maintainedCount,
    totalSkills,
    ownerRank: null,
    maintainerRank: null,
    maintainerCommits: draft.maintainerCommits,
    maintainerReviews: draft.maintainerReviews,
    maintenanceScore,
    roles,
    ownedDomains: buildRoleDomainList(draft.ownedByDomain, ownedCount),
    maintainedDomains: buildRoleDomainList(draft.maintainedByDomain, maintainedCount),
    allDomains: buildAllDomainList(
      draft.ownedByDomain,
      draft.maintainedByDomain,
      draft.totalByDomain,
      totalSkills,
    ),
  };
}

function compareOwners(a, b) {
  const ownedDiff = b.ownedCount - a.ownedCount;
  if (ownedDiff !== 0) {
    return ownedDiff;
  }
  const maintainedDiff = b.maintainedCount - a.maintainedCount;
  if (maintainedDiff !== 0) {
    return maintainedDiff;
  }
  return a.key.localeCompare(b.key);
}

function compareMaintainers(a, b) {
  const maintainedDiff = b.maintainedCount - a.maintainedCount;
  if (maintainedDiff !== 0) {
    return maintainedDiff;
  }
  const scoreDiff = b.maintenanceScore - a.maintenanceScore;
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  const ownedDiff = b.ownedCount - a.ownedCount;
  if (ownedDiff !== 0) {
    return ownedDiff;
  }
  return a.key.localeCompare(b.key);
}

function compareOverallContributors(a, b) {
  const totalDiff = b.totalSkills - a.totalSkills;
  if (totalDiff !== 0) {
    return totalDiff;
  }
  const ownedDiff = b.ownedCount - a.ownedCount;
  if (ownedDiff !== 0) {
    return ownedDiff;
  }
  const scoreDiff = b.maintenanceScore - a.maintenanceScore;
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  return a.key.localeCompare(b.key);
}

function getDomainsForRole(entry, role) {
  if (role === 'owner') {
    return entry.ownedDomains;
  }
  if (role === 'maintainer') {
    return entry.maintainedDomains;
  }
  return entry.allDomains;
}

function entryMatchesSingleToken(entry, token, role) {
  const loginLower = normalizeToken(entry.person.login);
  const nameLower = normalizeToken(entry.person.name);

  if (loginLower.includes(token) || nameLower.includes(token)) {
    return true;
  }

  const domains = getDomainsForRole(entry, role);
  const matchesDomain = domains.some((item) => item.domain.toLowerCase().includes(token));
  if (matchesDomain) {
    return true;
  }

  if (role !== 'owner') {
    const matchesMaintRole = entry.roles.some((r) => r.toLowerCase().includes(token));
    if (matchesMaintRole) {
      return true;
    }
  }

  return false;
}

export function normalizeContributorKey(rawValue) {
  return normalizeToken(rawValue);
}

export function matchesPersonFilter(skill, filterValue, role = 'all') {
  if (!skill || !filterValue) {
    return false;
  }
  const needle = normalizeToken(filterValue);
  if (!needle) {
    return false;
  }

  const ownerLogin = normalizeToken(skill.owner?.login);
  const ownerName = normalizeToken(skill.owner?.name);
  const isOwner = ownerLogin === needle || ownerName === needle;

  if (role === 'owner') {
    return isOwner;
  }

  const maintainers = skill.maintainers || [];
  const isMaintainer = maintainers.some((m) => {
    const mLogin = normalizeToken(m?.login);
    const mName = normalizeToken(m?.name);
    return mLogin === needle || mName === needle;
  });

  if (role === 'maintainer') {
    return isMaintainer;
  }

  if (isOwner || isMaintainer) {
    return true;
  }

  const codeowners = skill.codeowners || [];
  return codeowners.some((team) => normalizeToken(team) === needle);
}

export function buildLeaderboard(skills) {
  const safeSkills = Array.isArray(skills) ? skills : [];
  const draftsByKey = {};
  const coveredDomains = {};

  for (const skill of safeSkills) {
    if (!skill || !skill.id) {
      continue;
    }
    const domain = skill.domain || 'general';

    if (skill.owner) {
      const ownerDraft = ensureDraftContributor(draftsByKey, skill.owner);
      if (ownerDraft && !ownerDraft.ownedSkillIds[skill.id]) {
        ownerDraft.ownedSkillIds[skill.id] = true;
        ownerDraft.ownedByDomain[domain] = (ownerDraft.ownedByDomain[domain] || 0) + 1;
        if (!ownerDraft.allSkillIds[skill.id]) {
          ownerDraft.allSkillIds[skill.id] = true;
          ownerDraft.totalByDomain[domain] = (ownerDraft.totalByDomain[domain] || 0) + 1;
        }
        coveredDomains[domain] = true;
      }
    }

    for (const maintainer of skill.maintainers || []) {
      const maintDraft = ensureDraftContributor(draftsByKey, maintainer);
      if (!maintDraft) {
        continue;
      }
      if (!maintDraft.maintainedSkillIds[skill.id]) {
        maintDraft.maintainedSkillIds[skill.id] = true;
        maintDraft.maintainedByDomain[domain] = (maintDraft.maintainedByDomain[domain] || 0) + 1;
        if (!maintDraft.allSkillIds[skill.id]) {
          maintDraft.allSkillIds[skill.id] = true;
          maintDraft.totalByDomain[domain] = (maintDraft.totalByDomain[domain] || 0) + 1;
        }
        coveredDomains[domain] = true;
      }
      maintDraft.maintainerCommits += maintainer.commits || 0;
      maintDraft.maintainerReviews += maintainer.reviews || 0;
      for (const roleName of maintainer.roles || []) {
        maintDraft.rolesSeen[roleName] = true;
      }
    }
  }

  const contributors = Object.values(draftsByKey)
    .map((draft) => finalizeContributor(draft))
    .sort(compareOverallContributors);

  const byKey = {};
  for (const entry of contributors) {
    byKey[entry.key] = entry;
  }
  for (const entry of contributors) {
    const nameKey = normalizeToken(entry.person.name);
    if (nameKey && !byKey[nameKey]) {
      byKey[nameKey] = entry;
    }
  }

  const owners = contributors.filter((entry) => entry.ownedCount > 0).sort(compareOwners);
  owners.forEach((entry, index) => {
    entry.ownerRank = index + 1;
  });

  const maintainers = contributors
    .filter((entry) => entry.maintainedCount > 0)
    .sort(compareMaintainers);
  maintainers.forEach((entry, index) => {
    entry.maintainerRank = index + 1;
  });

  return {
    contributors,
    byKey,
    owners,
    maintainers,
    totals: {
      contributors: contributors.length,
      owners: owners.length,
      maintainers: maintainers.length,
      domainsCovered: Object.keys(coveredDomains).length,
    },
  };
}

export function findContributor(leaderboard, filterValue) {
  if (!leaderboard || !filterValue) {
    return null;
  }
  const needle = normalizeToken(filterValue);
  if (!needle) {
    return null;
  }
  return leaderboard.byKey?.[needle] || null;
}

export function filterLeaderboardEntries(entries, rawQuery, role = 'all') {
  const safeEntries = Array.isArray(entries) ? entries : [];
  if (!rawQuery) {
    return safeEntries;
  }
  const tokens = String(rawQuery)
    .trim()
    .split(/\s+/u)
    .map((part) => normalizeToken(part))
    .filter(Boolean);

  if (tokens.length === 0) {
    return safeEntries;
  }

  return safeEntries.filter((entry) =>
    tokens.every((token) => entryMatchesSingleToken(entry, token, role)),
  );
}
