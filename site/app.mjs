import {
  buildLeaderboard,
  filterLeaderboardEntries,
  findContributor,
  matchesPersonFilter,
  normalizeContributorKey,
} from './leaderboard.mjs';
import {
  describeRepoCompatibility,
  isSkillCompatibleWithRepo,
  matchesSkillQuery,
  rankSkillsByQuery,
} from './search.mjs';

const STORAGE_KEYS = {
  theme: 'mms-theme',
  targetRepo: 'mms-target-repo',
  copyMode: 'mms-copy-mode',
  viewMode: 'mms-view-mode',
  searchScope: 'mms-search-scope',
  drawerWidth: 'mms-drawer-width',
};

const SEARCH_DEBOUNCE_MS = 150;
const GRAPH_CALLS_PREVIEW_LIMIT = 6;
const GRAPH_CALLERS_PREVIEW_LIMIT = 4;
const HISTORY_COMMITS_PREVIEW_LIMIT = 8;
const LEADERBOARD_PREVIEW_LIMIT = 12;
const LEADERBOARD_SPLIT_PILL_LIMIT = 3;
const LEADERBOARD_SINGLE_PILL_LIMIT = 5;
const PERSON_BANNER_PILL_LIMIT = 4;
const DRAWER_WIDTH_DEFAULT = 560;
const DRAWER_WIDTH_MIN = 400;
const DRAWER_WIDTH_MAX = 2400;
const DRAWER_VIEWPORT_GUTTER = 56;
const DRAWER_MOBILE_BREAKPOINT = 640;
const DRAWER_KEY_STEP = 24;
const DRAWER_KEY_LARGE_STEP = 64;

const WASD_DIRECTIONS = {
  w: 'up',
  a: 'left',
  s: 'down',
  d: 'right',
};

const REPO_LABELS = {
  all: 'All consumer repos',
  'metamask-mobile': 'MetaMask Mobile',
  'metamask-extension': 'MetaMask Extension',
  core: 'MetaMask Core',
  standalone: 'Web3 / Standalone',
};

const REPO_SHORT_LABELS = {
  'metamask-mobile': 'Mobile',
  'metamask-extension': 'Extension',
  core: 'Core',
  'va-mmcx-terminal': 'Terminal',
};

const MATURITY_LABELS = {
  stable: 'Stable',
  experimental: 'Experimental',
  deprecated: 'Deprecated',
};

const DOMAIN_COLORS = {
  agentic: '#a78bfa',
  assets: '#38bdf8',
  ci: '#fb923c',
  coding: '#818cf8',
  general: '#94a3b8',
  observability: '#2dd4bf',
  performance: '#f472b6',
  perps: '#c084fc',
  planning: '#60a5fa',
  platform: '#34d399',
  'pr-workflow': '#fbbf24',
  security: '#f87171',
  stability: '#fb7185',
  swaps: '#22d3ee',
  testing: '#4ade80',
  typescript: '#3b82f6',
  ui: '#e879f9',
  'web3-tools': '#f5841f',
};

const INSTALL_TAB_HINTS = {
  cli: 'Runs the consumer repo skills CLI and saves your opt-in to .skills.local.',
  prompt: 'Paste directly into Cursor, Claude Code, OpenCode, or Codex.',
  bootstrap: 'Zero-config curl installer for cloud agents and fresh environments.',
  standalone: 'Installs directly into any standalone dApp or project directory.',
};

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const CHECKBOX_TICK_SVG =
  '<svg width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.2 8.4L6.5 11.6L12.8 4.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

let searchDebounceTimer = null;

function normalizeSearchScope(raw) {
  if (raw === 'view') {
    return 'view';
  }
  return 'all';
}

const state = {
  catalog: null,
  leaderboard: null,
  skillById: Object.create(null),
  filteredSkills: [],
  detailCache: new Map(),
  preset: 'all',
  domain: null,
  maturity: 'all',
  baseOnly: false,
  compatibleOnly: false,
  personFilter: null,
  personRole: 'all',
  lbLens: 'both',
  expandedLbOwners: false,
  expandedLbMaintainers: false,
  query: '',
  searchScope: normalizeSearchScope(readStorage(STORAGE_KEYS.searchScope, 'all')),
  browseSortBy: 'domain',
  searchSortBy: 'relevance',
  viewMode: readStorage(STORAGE_KEYS.viewMode, 'grid'),
  copyMode: readStorage(STORAGE_KEYS.copyMode, 'cli'),
  targetRepo: readStorage(STORAGE_KEYS.targetRepo, 'all'),
  themePref: readStorage(STORAGE_KEYS.theme, 'dark'),
  drawerWidth: parseStoredDrawerWidth(readStorage(STORAGE_KEYS.drawerWidth, String(DRAWER_WIDTH_DEFAULT))),
  selectedIds: new Set(),
  collapsedGroups: new Set(),
  expandedGraphLanes: new Set(),
  expandedHistorySkills: new Set(),
  expandedFullHistorySkills: new Set(),
  focusedIndex: -1,
  activeSkillId: null,
  activeInstallTab: 'cli',
  activeDocTab: 'skill',
  cmdkOpen: false,
  cmdkQuery: '',
  cmdkIndex: 0,
  cmdkItems: [],
};

function readStorage(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    return val || fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore private-browsing storage quota errors
  }
}

function getDrawerMaxWidth(viewportWidth) {
  const available = viewportWidth - DRAWER_VIEWPORT_GUTTER;
  const capped = Math.min(DRAWER_WIDTH_MAX, available);
  return Math.max(DRAWER_WIDTH_MIN, Math.round(capped));
}

function clampDrawerWidth(widthPx, viewportWidth) {
  const maxWidth = getDrawerMaxWidth(viewportWidth);
  const rounded = Math.round(widthPx);
  if (rounded < DRAWER_WIDTH_MIN) {
    return DRAWER_WIDTH_MIN;
  }
  if (rounded > maxWidth) {
    return maxWidth;
  }
  return rounded;
}

function parseStoredDrawerWidth(rawValue) {
  const parsed = Number.parseInt(String(rawValue ?? ''), 10);
  if (!Number.isFinite(parsed)) {
    return DRAWER_WIDTH_DEFAULT;
  }
  if (parsed < DRAWER_WIDTH_MIN) {
    return DRAWER_WIDTH_MIN;
  }
  if (parsed > DRAWER_WIDTH_MAX) {
    return DRAWER_WIDTH_MAX;
  }
  return parsed;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/gu, (ch) => HTML_ESCAPES[ch]);
}

function safeHref(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return '#';
  }
  if (trimmed.startsWith('#') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, window.location.href);
    const allowed = parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
    if (allowed) {
      return parsed.href;
    }
  } catch {
    return '#';
  }
  return '#';
}

function domainColorFor(domain) {
  if (DOMAIN_COLORS[domain]) {
    return DOMAIN_COLORS[domain];
  }
  let hash = 0;
  for (let i = 0; i < domain.length; i += 1) {
    hash = (hash * 31 + domain.charCodeAt(i)) % 360;
  }
  return `hsl(${hash} 68% 62%)`;
}

function initialsFor(name) {
  const cleaned = String(name ?? '').replace(/^@/u, '').trim();
  if (!cleaned) {
    return '?';
  }
  const parts = cleaned.split(/[\s._-]+/u).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function formatShortDate(isoDate) {
  if (!isoDate) {
    return '—';
  }
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function personDisplayHandle(person) {
  if (!person) {
    return 'MetaMask';
  }
  if (person.login) {
    return `@${person.login}`;
  }
  return person.name || 'Contributor';
}

function isConsumerRepo(targetRepo) {
  return (
    targetRepo === 'metamask-mobile' ||
    targetRepo === 'metamask-extension' ||
    targetRepo === 'core'
  );
}

function buildCliCommand(skills, targetRepo) {
  const list = Array.isArray(skills) ? skills : [skills];
  const ids = list.map((s) => s.id).join(',');
  const needsUserFlag = list.some((s) => s.scope === 'user');
  const userSuffix = needsUserFlag ? ' --include-user' : '';

  if (targetRepo === 'standalone') {
    return `yarn metamask-skills install --target . --domain none --include ${ids}${userSuffix}`;
  }
  if (isConsumerRepo(targetRepo)) {
    return `yarn skills --include ${ids} --save${userSuffix}`;
  }
  return `yarn metamask-skills sync --include ${ids} --save${userSuffix}`;
}

function buildAgentPrompt(skills, targetRepo) {
  const list = Array.isArray(skills) ? skills : [skills];
  const cliCmd = buildCliCommand(list, targetRepo);

  if (list.length === 1) {
    const skill = list[0];
    if (skill.explicitOnly) {
      return `Run the ${skill.installedName} skill workflow (${skill.id}). If it is not installed in this workspace yet, install it first with \`${cliCmd}\`.`;
    }
    return `Load and follow the ${skill.installedName} skill (${skill.id}) for this task. If it is not installed in this workspace yet, install it first with \`${cliCmd}\`.`;
  }

  const names = list.map((s) => s.installedName).join(', ');
  return `Install these MetaMask skills with \`${cliCmd}\`, then load and follow ${names} for this task.`;
}

function buildBootstrapCommand(skill, targetRepo) {
  const repoArg = isConsumerRepo(targetRepo) ? `--repo ${targetRepo} ` : '';
  const userSuffix = skill.scope === 'user' ? ' --include-user' : '';
  return `curl -fsSL https://raw.githubusercontent.com/MetaMask/skills/main/tools/bootstrap | bash -s -- ${repoArg}--domain none --include ${skill.id}${userSuffix}`;
}

function buildStandaloneCommand(skill) {
  const userSuffix = skill.scope === 'user' ? ' --include-user' : '';
  return `yarn metamask-skills install --target . --domain none --include ${skill.id}${userSuffix}`;
}

function buildDomainCommand(domainEntry) {
  const needsExperimental =
    state.maturity === 'experimental' || (domainEntry.stable === 0 && domainEntry.experimental > 0);
  const maturityFlag = needsExperimental ? ' --maturity experimental' : '';
  if (isConsumerRepo(state.targetRepo)) {
    return `yarn skills --domain ${domainEntry.id}${maturityFlag} --save`;
  }
  if (state.targetRepo === 'standalone') {
    return `yarn metamask-skills install --target . --domain ${domainEntry.id}${maturityFlag}`;
  }
  return `yarn metamask-skills sync --domain ${domainEntry.id}${maturityFlag} --save`;
}

function buildCopyPayload(skills, mode) {
  if (mode === 'prompt') {
    return buildAgentPrompt(skills, state.targetRepo);
  }
  return buildCliCommand(skills, state.targetRepo);
}

async function copyTextToClipboard(text, label = 'Copied to clipboard', triggerBtn = null) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const fallback = document.createElement('textarea');
    fallback.value = text;
    fallback.setAttribute('readonly', '');
    fallback.style.position = 'fixed';
    fallback.style.opacity = '0';
    document.body.appendChild(fallback);
    fallback.select();
    document.execCommand('copy');
    fallback.remove();
  }

  if (triggerBtn) {
    markButtonCopied(triggerBtn);
  }
  showToast(label, text);
}

function markButtonCopied(button) {
  const originalHtml = button.dataset.origHtml || button.innerHTML;
  button.dataset.origHtml = originalHtml;
  button.classList.add('is-copied');

  const isIconOnly = button.classList.contains('copy-alt-btn') || button.classList.contains('icon-btn');
  if (isIconOnly) {
    button.innerHTML = checkSvg();
  } else {
    button.innerHTML = `${checkSvg()}<span>Copied</span>`;
  }

  if (button._copyTimer) {
    clearTimeout(button._copyTimer);
  }
  button._copyTimer = setTimeout(() => {
    button.classList.remove('is-copied');
    button.innerHTML = originalHtml;
  }, 1600);
}

function showToast(title, snippet) {
  const region = document.getElementById('toast-region');
  if (!region) {
    return;
  }
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `
    <div class="toast-title">${checkSvg()}<span>${escapeHtml(title)}</span></div>
    <div class="toast-code">${escapeHtml(snippet)}</div>
  `;
  region.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    setTimeout(() => toast.remove(), 220);
  }, 2400);
}

function checkSvg() {
  return '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.2 8.4L6.4 11.6L12.8 4.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function copySvg() {
  return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M3.5 10.8H3A1.5 1.5 0 0 1 1.5 9.3V3A1.5 1.5 0 0 1 3 1.5H9.3A1.5 1.5 0 0 1 10.8 3V3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
}

function promptSvg() {
  return '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 4.5L6.5 8L3 11.5M8 11.5H13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function chevronDownSvg() {
  return '<svg class="history-pill-chevron" width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.25 6.25L8 10L11.75 6.25" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function externalArrowSvg() {
  return '<svg class="history-commit-ext" width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.25 4.25H11.75V10.75M11.4 4.6L4.25 11.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function renderInlineMarkdown(rawText) {
  const codeSpans = [];
  const withTokens = escapeHtml(rawText).replace(/`([^`]+)`/gu, (_m, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  const formatted = withTokens
    .replace(/\[([^\]]+)\]\(([^)]+)\)/gu, (_m, label, url) => {
      const unescapedUrl = url.replace(/&amp;/gu, '&');
      const href = escapeHtml(safeHref(unescapedUrl));
      const external = href.startsWith('http://') || href.startsWith('https://');
      const targetAttr = external ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${href}"${targetAttr}>${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/gu, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,!?:;]|$)/gu, '$1<em>$2</em>');

  return formatted.replace(/\u0000CODE(\d+)\u0000/gu, (_m, idx) => codeSpans[Number(idx)] || '');
}

function parseTableRow(line) {
  const trimmed = line.trim().replace(/^\|/u, '').replace(/\|$/u, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableDivider(line) {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/u.test(line.trim());
}

function renderMarkdown(markdown) {
  if (!markdown) {
    return '<p>No documentation body available.</p>';
  }

  const lines = String(markdown).replace(/\r\n/gu, '\n').split('\n');
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const fenceMatch = /^(`{3,}|~{3,})([\w.-]*)\s*$/u.exec(trimmed);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const lang = fenceMatch[2] || 'text';
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      const rawCode = codeLines.join('\n');
      const encoded = encodeURIComponent(rawCode);
      html.push(`
        <div class="md-codeblock">
          <div class="md-codeblock-bar">
            <span>${escapeHtml(lang)}</span>
            <button type="button" class="text-action" data-copy-encoded="${encoded}">Copy</button>
          </div>
          <pre><code>${escapeHtml(rawCode)}</code></pre>
        </div>
      `);
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/u.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      html.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const headers = parseTableRow(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      const headHtml = headers.map((h) => `<th>${renderInlineMarkdown(h)}</th>`).join('');
      const bodyHtml = rows
        .map((row) => `<tr>${row.map((c) => `<td>${renderInlineMarkdown(c)}</td>`).join('')}</tr>`)
        .join('');
      html.push(`<table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`);
      continue;
    }

    if (/^>\s?/u.test(trimmed)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/u.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/u, ''));
        i += 1;
      }
      html.push(`<blockquote><p>${renderInlineMarkdown(quoteLines.join(' '))}</p></blockquote>`);
      continue;
    }

    if (/^[-*+]\s+/u.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*+]\s+/u.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/u, ''));
        i += 1;
      }
      html.push(`<ul>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/u.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/u.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/u, ''));
        i += 1;
      }
      html.push(`<ol>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ol>`);
      continue;
    }

    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|`{3,}|~{3,}|>\s?|[-*+]\s+|\d+\.\s+)/u.test(lines[i].trim())
    ) {
      para.push(lines[i].trim());
      i += 1;
    }
    html.push(`<p>${renderInlineMarkdown(para.join(' '))}</p>`);
  }

  return html.join('\n');
}

function resolveTheme(pref) {
  if (pref === 'system') {
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    return prefersLight ? 'light' : 'dark';
  }
  return pref === 'light' ? 'light' : 'dark';
}

function applyTheme(pref) {
  state.themePref = pref;
  writeStorage(STORAGE_KEYS.theme, pref);
  const resolved = resolveTheme(pref);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;

  for (const btn of document.querySelectorAll('button[data-theme-pref]')) {
    btn.classList.toggle('is-active', btn.dataset.themePref === pref);
  }
}

function parseInitialUrlState() {
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/u, ''));

  const query = params.get('q') || hashParams.get('q');
  const domain = params.get('domain') || hashParams.get('domain');
  const maturity = params.get('maturity') || hashParams.get('maturity');
  const repo = params.get('repo') || hashParams.get('repo');
  const person = params.get('person') || hashParams.get('person');
  const role = params.get('role') || hashParams.get('role');
  const lens = params.get('lens') || hashParams.get('lens');
  const preset = params.get('preset') || hashParams.get('preset');
  const scope = params.get('scope') || hashParams.get('scope');
  const skill = hashParams.get('skill') || params.get('skill');

  if (query) {
    state.query = query;
  }
  if (scope === 'all' || scope === 'view') {
    state.searchScope = scope;
  }
  if (domain) {
    state.domain = domain;
    state.preset = 'domain';
  } else if (preset && ['all', 'base', 'explicit', 'web3', 'leaderboard'].includes(preset)) {
    state.preset = preset;
  }
  if (lens === 'both' || lens === 'owners' || lens === 'maintainers') {
    state.lbLens = lens;
  }
  if (maturity && ['all', 'stable', 'experimental', 'deprecated'].includes(maturity)) {
    state.maturity = maturity;
  }
  if (repo && Object.hasOwn(REPO_LABELS, repo)) {
    state.targetRepo = repo;
  }
  if (person) {
    state.personFilter = person;
    if (role === 'owner' || role === 'maintainer') {
      state.personRole = role;
    }
  }
  if (skill) {
    state.activeSkillId = skill;
  }
}

function isLeaderboardViewActive() {
  return state.domain === null && state.preset === 'leaderboard';
}

function syncUrlState() {
  const hash = new URLSearchParams();
  if (state.activeSkillId) {
    hash.set('skill', state.activeSkillId);
  }
  if (isLeaderboardViewActive()) {
    hash.set('preset', 'leaderboard');
    if (state.lbLens !== 'both') {
      hash.set('lens', state.lbLens);
    }
    if (state.query.trim()) {
      hash.set('q', state.query.trim());
    }
  } else {
    if (state.domain) {
      hash.set('domain', state.domain);
    } else if (state.preset !== 'all') {
      hash.set('preset', state.preset);
    }
    if (state.maturity !== 'all') {
      hash.set('maturity', state.maturity);
    }
    if (state.personFilter) {
      hash.set('person', state.personFilter);
      if (state.personRole !== 'all') {
        hash.set('role', state.personRole);
      }
    }
    if (state.query.trim()) {
      hash.set('q', state.query.trim());
      if (state.searchScope === 'view') {
        hash.set('scope', 'view');
      }
    }
  }
  const serialized = hash.toString();
  let nextUrl = window.location.pathname;
  if (serialized) {
    nextUrl = `${window.location.pathname}#${serialized}`;
  }
  window.history.replaceState(null, '', nextUrl);
}

function hasActiveQuery() {
  return state.query.trim() !== '';
}

function getEffectiveSortBy() {
  if (hasActiveQuery()) {
    return state.searchSortBy;
  }
  return state.browseSortBy;
}

function hasScopeFilters() {
  return (
    state.preset !== 'all' ||
    state.domain !== null ||
    state.maturity !== 'all' ||
    state.baseOnly ||
    state.compatibleOnly ||
    state.personFilter !== null
  );
}

function isGlobalSearchActive() {
  if (isLeaderboardViewActive()) {
    return false;
  }
  return state.searchScope === 'all' && hasActiveQuery();
}

function countGlobalMatches(rawQuery) {
  if (!state.catalog || !rawQuery.trim()) {
    return 0;
  }
  return state.catalog.skills.filter((skill) => matchesSkillQuery(skill, rawQuery)).length;
}

function sortSkills(skills, rawQuery) {
  const effectiveSort = getEffectiveSortBy();
  if (effectiveSort === 'relevance') {
    return rankSkillsByQuery(skills, rawQuery);
  }
  const ordered = [...skills];
  if (effectiveSort === 'name') {
    return ordered.sort((a, b) => a.name.localeCompare(b.name));
  }
  if (effectiveSort === 'updated') {
    return ordered.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }
  if (effectiveSort === 'contributors') {
    return ordered.sort((a, b) => {
      const diff = b.maintainers.length - a.maintainers.length;
      if (diff !== 0) {
        return diff;
      }
      return a.name.localeCompare(b.name);
    });
  }
  return ordered;
}

function computeFilteredSkills() {
  if (!state.catalog) {
    return [];
  }

  if (isGlobalSearchActive()) {
    if (getEffectiveSortBy() === 'relevance') {
      return rankSkillsByQuery(state.catalog.skills, state.query);
    }
    const globalFiltered = state.catalog.skills.filter((skill) => matchesSkillQuery(skill, state.query));
    return sortSkills(globalFiltered, state.query);
  }

  const filtered = state.catalog.skills.filter((skill) => {
    if (state.preset === 'base' && !skill.base) {
      return false;
    }
    if (state.preset === 'explicit' && !skill.explicitOnly) {
      return false;
    }
    if (state.preset === 'web3' && skill.domain !== 'web3-tools') {
      return false;
    }
    if (state.domain && skill.domain !== state.domain) {
      return false;
    }
    if (state.maturity !== 'all' && skill.maturity !== state.maturity) {
      return false;
    }
    if (state.baseOnly && !skill.base) {
      return false;
    }
    if (state.compatibleOnly && !isSkillCompatibleWithRepo(skill, state.targetRepo)) {
      return false;
    }
    if (state.personFilter && !matchesPersonFilter(skill, state.personFilter, state.personRole)) {
      return false;
    }
    if (!matchesSkillQuery(skill, state.query)) {
      return false;
    }
    return true;
  });

  return sortSkills(filtered, state.query);
}

function hasNonDefaultFilters() {
  return hasScopeFilters() || hasActiveQuery();
}

function clearPendingSearchTimer() {
  if (searchDebounceTimer !== null) {
    window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
}

function clearSearchInputValue() {
  clearPendingSearchTimer();
  state.query = '';
  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.value = '';
  }
}

function resetAllFilters() {
  clearSearchInputValue();
  state.preset = 'all';
  state.domain = null;
  state.maturity = 'all';
  state.baseOnly = false;
  state.compatibleOnly = false;
  state.personFilter = null;
  state.personRole = 'all';
  state.lbLens = 'both';
  state.browseSortBy = 'domain';
  state.searchSortBy = 'relevance';
  state.focusedIndex = -1;
  renderAll();
}

function drillIntoContributor(filterValue, role = 'all', domain = null) {
  if (!filterValue) {
    return;
  }
  if (isLeaderboardViewActive()) {
    clearSearchInputValue();
  } else {
    adoptGlobalSearchIntoView();
  }
  state.personFilter = filterValue;
  state.personRole = role;
  if (domain) {
    state.domain = domain;
    state.preset = 'domain';
  } else {
    state.domain = null;
    if (state.preset === 'leaderboard' || state.preset === 'domain') {
      state.preset = 'all';
    }
  }
  state.focusedIndex = -1;
  renderAll();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function renderAvatar(person, extraClass = '', decorative = false) {
  const label = personDisplayHandle(person);
  const initials = escapeHtml(initialsFor(person?.login || person?.name));
  const ariaHiddenAttr = decorative ? ' aria-hidden="true"' : '';
  const altText = decorative ? '' : escapeHtml(label);
  if (person?.avatarUrl) {
    return `
      <span class="avatar ${extraClass}" title="${escapeHtml(label)}"${ariaHiddenAttr}>
        <img src="${escapeHtml(person.avatarUrl)}" alt="${altText}" loading="lazy" data-fallback="${initials}" />
      </span>
    `;
  }
  return `<span class="avatar ${extraClass}" title="${escapeHtml(label)}"${ariaHiddenAttr}>${initials}</span>`;
}

function renderPeopleCluster(skill) {
  const avatars = [];
  if (skill.owner) {
    avatars.push(renderAvatar(skill.owner, 'avatar-owner'));
  }
  const topMaintainers = skill.maintainers.slice(0, 3);
  for (const maint of topMaintainers) {
    avatars.push(renderAvatar(maint));
  }

  const ownerHandle = personDisplayHandle(skill.owner);
  const ownerFilterKey = skill.owner?.login || skill.owner?.name || '';
  const maintCount = skill.maintainers.length;
  const maintSuffix = maintCount > 0 ? ` · +${maintCount}` : '';

  return `
    <div class="people-cluster">
      <div class="avatar-stack">${avatars.join('')}</div>
      <span class="people-text">
        <button type="button" class="people-owner-btn" data-person-filter="${escapeHtml(ownerFilterKey)}" title="Filter by ${escapeHtml(ownerHandle)}">
          ${escapeHtml(ownerHandle)}
        </button>${escapeHtml(maintSuffix)}
      </span>
    </div>
  `;
}

function renderRepoPills(skill, maxVisible = Infinity) {
  if (skill.repos.length === 0) {
    return '<span class="pill">All repos</span>';
  }
  const labels = skill.repos.map((repo) => REPO_SHORT_LABELS[repo] || repo);
  if (labels.length > maxVisible) {
    const visibleHtml = labels
      .slice(0, maxVisible)
      .map((label) => `<span class="pill">${escapeHtml(label)}</span>`)
      .join('');
    const restCount = labels.length - maxVisible;
    const tooltip = escapeHtml(labels.join(', '));
    return `${visibleHtml}<span class="pill pill-mono" title="${tooltip}">+${restCount}</span>`;
  }
  return labels.map((label) => `<span class="pill">${escapeHtml(label)}</span>`).join('');
}

function renderMaturityPill(maturity) {
  const label = MATURITY_LABELS[maturity] || maturity;
  return `
    <span class="pill pill-${escapeHtml(maturity)}">
      <span class="status-dot status-${escapeHtml(maturity)}" aria-hidden="true"></span>
      <span>${escapeHtml(label)}</span>
    </span>
  `;
}

function renderInapplicablePill(compat) {
  if (compat.compatible) {
    return '';
  }
  return `<span class="pill pill-inapplicable" title="${escapeHtml(compat.reason)}">${escapeHtml(compat.label)}</span>`;
}

function renderCardActions(skill) {
  const isPromptPrimary = state.copyMode === 'prompt';
  const primaryLabel = isPromptPrimary ? 'Copy prompt' : 'Copy CLI';
  const primaryIcon = isPromptPrimary ? promptSvg() : copySvg();
  const altMode = isPromptPrimary ? 'cli' : 'prompt';
  const altTitle = isPromptPrimary ? 'Copy CLI command instead' : 'Copy Agent prompt instead';
  const altIcon = isPromptPrimary ? copySvg() : promptSvg();

  return `
    <div class="card-actions">
      <button
        type="button"
        class="copy-btn"
        data-copy-skill="${escapeHtml(skill.id)}"
        data-copy-kind="${escapeHtml(state.copyMode)}"
        title="Copy ${escapeHtml(primaryLabel)}"
      >
        ${primaryIcon}
        <span>${escapeHtml(primaryLabel)}</span>
      </button>
      <button
        type="button"
        class="copy-btn copy-alt-btn"
        data-copy-skill="${escapeHtml(skill.id)}"
        data-copy-kind="${escapeHtml(altMode)}"
        title="${escapeHtml(altTitle)}"
        aria-label="${escapeHtml(altTitle)}"
      >
        ${altIcon}
      </button>
    </div>
  `;
}

function renderCheckbox(skill) {
  const selected = state.selectedIds.has(skill.id);
  const checkedAttr = selected ? 'true' : 'false';
  const icon = selected ? CHECKBOX_TICK_SVG : '';
  return `
    <button
      type="button"
      class="select-box"
      role="checkbox"
      aria-checked="${checkedAttr}"
      aria-label="Select ${escapeHtml(skill.installedName)}"
      data-toggle-select="${escapeHtml(skill.id)}"
    >${icon}</button>
  `;
}

function renderSkillCard(skill, index) {
  const selected = state.selectedIds.has(skill.id);
  const focused = state.focusedIndex === index || state.activeSkillId === skill.id;
  const compat = describeRepoCompatibility(skill, state.targetRepo);

  const classes = ['skill-card'];
  if (selected) {
    classes.push('is-selected');
  }
  if (focused) {
    classes.push('is-focused');
  }
  if (skill.maturity === 'deprecated') {
    classes.push('is-deprecated');
  }
  if (!compat.compatible) {
    classes.push('is-inapplicable');
  }

  const basePill = skill.base ? '<span class="pill pill-base">Base</span>' : '';
  const explicitPill = skill.explicitOnly ? '<span class="pill" title="Explicit invocation only">Explicit</span>' : '';
  const privatePill = skill.sourceKind === 'overlay' ? '<span class="pill pill-base">Private</span>' : '';
  const inapplicablePill = renderInapplicablePill(compat);
  const hue = domainColorFor(skill.domain);

  return `
    <article
      class="${classes.join(' ')}"
      data-skill-card="${escapeHtml(skill.id)}"
      data-skill-index="${index}"
    >
      <div>
        <div class="card-top">
          <div class="card-title-group">
            ${renderCheckbox(skill)}
            <span class="skill-slug" title="${escapeHtml(skill.installedName)}">${escapeHtml(skill.installedName)}</span>
          </div>
          <div class="card-badges">
            ${privatePill}
            ${basePill}
            ${renderMaturityPill(skill.maturity)}
          </div>
        </div>
        <div class="card-meta-row">
          <span class="domain-tag">
            <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(hue)}"></span>
            <span>${escapeHtml(skill.domain)}</span>
          </span>
          ${renderRepoPills(skill)}
          ${inapplicablePill}
          ${explicitPill}
        </div>
        <p class="card-desc">${escapeHtml(skill.description)}</p>
      </div>
      <div class="card-footer">
        ${renderPeopleCluster(skill)}
        ${renderCardActions(skill)}
      </div>
    </article>
  `;
}

function renderSkillRow(skill, index) {
  const selected = state.selectedIds.has(skill.id);
  const focused = state.focusedIndex === index || state.activeSkillId === skill.id;
  const compat = describeRepoCompatibility(skill, state.targetRepo);

  const classes = ['list-row'];
  if (selected) {
    classes.push('is-selected');
  }
  if (focused) {
    classes.push('is-focused');
  }
  if (skill.maturity === 'deprecated') {
    classes.push('is-deprecated');
  }
  if (!compat.compatible) {
    classes.push('is-inapplicable');
  }

  const basePill = skill.base ? '<span class="pill pill-base">Base</span>' : '';
  const explicitPill = skill.explicitOnly ? '<span class="pill">Explicit</span>' : '';
  let deprecatedPill = '';
  if (skill.maturity === 'deprecated') {
    deprecatedPill = renderMaturityPill('deprecated');
  }
  const inapplicablePill = renderInapplicablePill(compat);

  return `
    <div
      class="${classes.join(' ')}"
      data-skill-card="${escapeHtml(skill.id)}"
      data-skill-index="${index}"
    >
      ${renderCheckbox(skill)}
      <span class="status-dot status-${escapeHtml(skill.maturity)}" title="${escapeHtml(MATURITY_LABELS[skill.maturity] || skill.maturity)}"></span>
      <span class="skill-slug">${escapeHtml(skill.installedName)}</span>
      <span class="row-desc">${escapeHtml(skill.description)}</span>
      <div class="row-badges">
        ${deprecatedPill}
        ${basePill}
        ${explicitPill}
        ${renderRepoPills(skill, 2)}
        ${inapplicablePill}
      </div>
      ${renderPeopleCluster(skill)}
      ${renderCardActions(skill)}
    </div>
  `;
}

function renderListView(skills) {
  if (getEffectiveSortBy() !== 'domain') {
    const rows = skills.map((skill, idx) => renderSkillRow(skill, idx)).join('');
    return `<div class="list-groups"><section class="list-group"><div class="list-rows">${rows}</div></section></div>`;
  }

  const groups = [];
  const byDomain = {};
  for (let i = 0; i < skills.length; i += 1) {
    const skill = skills[i];
    if (!byDomain[skill.domain]) {
      byDomain[skill.domain] = [];
      groups.push(skill.domain);
    }
    byDomain[skill.domain].push({ skill, index: i });
  }

  const sections = groups.map((domain) => {
    const items = byDomain[domain];
    const collapsed = state.collapsedGroups.has(domain);
    const collapsedClass = collapsed ? ' is-collapsed' : '';
    const hue = domainColorFor(domain);
    const rowsHtml = items.map(({ skill, index }) => renderSkillRow(skill, index)).join('');

    return `
      <section class="list-group${collapsedClass}" data-domain-group="${escapeHtml(domain)}">
        <header class="list-group-header">
          <button type="button" class="list-group-title" data-toggle-group="${escapeHtml(domain)}">
            <svg class="group-chevron" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4.5 6.25L8 9.75L11.5 6.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(hue)}"></span>
            <span>${escapeHtml(domain)}</span>
            <span class="nav-item-count">${items.length}</span>
          </button>
          <button type="button" class="text-action" data-select-domain="${escapeHtml(domain)}">Focus domain</button>
        </header>
        <div class="list-rows">${rowsHtml}</div>
      </section>
    `;
  });

  return `<div class="list-groups">${sections.join('')}</div>`;
}

function renderSidebar() {
  if (!state.catalog) {
    return;
  }
  const { stats, domains } = state.catalog;
  const web3Domain = domains.find((d) => d.id === 'web3-tools');
  const web3Count = web3Domain ? web3Domain.total : 0;

  const contributorCount = state.leaderboard?.totals?.contributors || 0;
  const presets = [
    { id: 'all', label: 'All skills', count: stats.totalSkills },
    { id: 'base', label: 'Base skills', count: stats.baseSkills },
    { id: 'explicit', label: 'Explicit workflows', count: stats.explicitWorkflows },
    { id: 'web3', label: 'Web3 & SDKs', count: web3Count },
    { id: 'leaderboard', label: 'Leaderboard', count: contributorCount },
  ];

  const globalActive = isGlobalSearchActive();
  const presetContainer = document.getElementById('preset-nav');
  presetContainer.innerHTML = presets
    .map((item) => {
      let isActive = state.domain === null && state.preset === item.id;
      if (globalActive) {
        isActive = item.id === 'all';
      }
      const activeClass = isActive ? ' is-active' : '';
      const ariaCurrent = isActive ? ' aria-current="page"' : '';
      return `
        <button type="button" class="nav-item${activeClass}" data-preset="${item.id}"${ariaCurrent}>
          <span class="nav-item-left"><span class="nav-item-label">${escapeHtml(item.label)}</span></span>
          <span class="nav-item-count">${item.count}</span>
        </button>
      `;
    })
    .join('');

  document.getElementById('domains-count').textContent = String(domains.length);
  const domainContainer = document.getElementById('domain-nav');
  domainContainer.innerHTML = domains
    .map((d) => {
      const isActive = !globalActive && state.domain === d.id;
      const activeClass = isActive ? ' is-active' : '';
      const ariaCurrent = isActive ? ' aria-current="page"' : '';
      const hue = domainColorFor(d.id);
      return `
        <button type="button" class="nav-item${activeClass}" data-domain="${escapeHtml(d.id)}"${ariaCurrent}>
          <span class="nav-item-left">
            <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(hue)}"></span>
            <span class="nav-item-label">${escapeHtml(d.id)}</span>
          </span>
          <span class="nav-item-count">${d.total}</span>
        </button>
      `;
    })
    .join('');
}

function getViewScopeLabel() {
  if (state.domain) {
    return `In ${state.domain}`;
  }
  if (state.preset === 'base') {
    return 'In Base';
  }
  if (state.preset === 'explicit') {
    return 'In Explicit';
  }
  if (state.preset === 'web3') {
    return 'In Web3';
  }
  if (hasScopeFilters()) {
    return 'Filtered';
  }
  return 'In view';
}

function getSearchPlaceholder() {
  if (isLeaderboardViewActive()) {
    return 'Filter contributors by @handle, name, domain, or role...';
  }
  const total = state.catalog?.stats?.totalSkills;
  if (state.searchScope === 'all') {
    if (total) {
      return `Search all ${total} skills by name, domain, description, @owner, or team...`;
    }
    return 'Search all skills by name, domain, description, @owner, or team...';
  }
  if (state.domain) {
    return `Filter ${state.domain} skills by name, description, @owner, or team...`;
  }
  if (hasScopeFilters()) {
    return 'Filter current view by name, description, @owner, or team...';
  }
  return 'Filter skills by name, domain, description, @owner, or team...';
}

function getFilteredLeaderboardCounts() {
  const board = state.leaderboard;
  if (!board) {
    return { matchedCount: 0, totalContributors: 0 };
  }
  const totalContributors = board.totals.contributors;
  if (!hasActiveQuery()) {
    return { matchedCount: totalContributors, totalContributors };
  }
  const matchedKeys = {};
  if (state.lbLens === 'both' || state.lbLens === 'owners') {
    for (const entry of filterLeaderboardEntries(board.owners, state.query, 'owner')) {
      matchedKeys[entry.key] = true;
    }
  }
  if (state.lbLens === 'both' || state.lbLens === 'maintainers') {
    for (const entry of filterLeaderboardEntries(board.maintainers, state.query, 'maintainer')) {
      matchedKeys[entry.key] = true;
    }
  }
  return {
    matchedCount: Object.keys(matchedKeys).length,
    totalContributors,
  };
}

function getContributorDomainsForActiveRole(contributor) {
  if (state.personRole === 'owner') {
    return contributor.ownedDomains;
  }
  if (state.personRole === 'maintainer') {
    return contributor.maintainedDomains;
  }
  return contributor.allDomains;
}

function renderPersonBanner() {
  const personBanner = document.getElementById('person-banner');
  if (!personBanner) {
    return;
  }
  if (isLeaderboardViewActive() || isGlobalSearchActive() || !state.personFilter || !state.leaderboard) {
    personBanner.hidden = true;
    return;
  }
  const contributor = findContributor(state.leaderboard, state.personFilter);
  if (!contributor) {
    personBanner.hidden = true;
    return;
  }

  const handle = personDisplayHandle(contributor.person);
  const loginNorm = normalizeContributorKey(contributor.person.login);
  const nameNorm = normalizeContributorKey(contributor.person.name);
  let distinctNameHtml = '';
  if (contributor.person.name && nameNorm !== loginNorm) {
    distinctNameHtml = `<span class="person-banner-name">${escapeHtml(contributor.person.name)}</span>`;
  }

  let githubLinkHtml = '';
  if (contributor.person.profileUrl) {
    githubLinkHtml = `
      <a
        class="person-banner-gh"
        href="${escapeHtml(safeHref(contributor.person.profileUrl))}"
        target="_blank"
        rel="noopener noreferrer"
        title="Open ${escapeHtml(handle)} on GitHub"
        aria-label="Open ${escapeHtml(handle)} on GitHub"
      >
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M5 11L11 5M11 5H6.2M11 5V9.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </a>
    `;
  }

  const roleButtons = [];
  const allActiveClass = state.personRole === 'all' ? ' is-active' : '';
  roleButtons.push(`
    <button type="button" class="person-role-btn${allActiveClass}" data-person-role="all">
      <span>All</span>
      <span class="person-role-count">${contributor.totalSkills}</span>
    </button>
  `);
  if (contributor.ownedCount > 0) {
    const ownerActiveClass = state.personRole === 'owner' ? ' is-active' : '';
    roleButtons.push(`
      <button type="button" class="person-role-btn${ownerActiveClass}" data-person-role="owner">
        <span>Owned</span>
        <span class="person-role-count">${contributor.ownedCount}</span>
      </button>
    `);
  }
  if (contributor.maintainedCount > 0) {
    const maintActiveClass = state.personRole === 'maintainer' ? ' is-active' : '';
    roleButtons.push(`
      <button type="button" class="person-role-btn${maintActiveClass}" data-person-role="maintainer">
        <span>Maintained</span>
        <span class="person-role-count">${contributor.maintainedCount}</span>
      </button>
    `);
  }

  const roleDomains = getContributorDomainsForActiveRole(contributor);
  const topDomains = roleDomains.slice(0, PERSON_BANNER_PILL_LIMIT);
  const domainPillsHtml = topDomains
    .map((item) => {
      const hue = domainColorFor(item.domain);
      const isActiveDomain = state.domain === item.domain;
      const activeClass = isActiveDomain ? ' is-active' : '';
      return `
        <button
          type="button"
          class="lb-domain-pill${activeClass}"
          data-person-domain="${escapeHtml(item.domain)}"
          title="Filter ${escapeHtml(handle)}'s skills in ${escapeHtml(item.domain)}"
        >
          <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(hue)}"></span>
          <span>${escapeHtml(item.domain)}</span>
          <span class="lb-domain-count">${item.count}</span>
        </button>
      `;
    })
    .join('');

  let focusHtml = '';
  if (domainPillsHtml) {
    focusHtml = `
      <div class="person-banner-domains">
        <span class="person-banner-focus-label">Focus</span>
        ${domainPillsHtml}
      </div>
    `;
  }

  personBanner.innerHTML = `
    <div class="person-banner-top">
      <div class="person-banner-left">
        <div class="person-banner-who">
          ${renderAvatar(contributor.person, 'avatar-owner lb-avatar', true)}
          <span class="person-banner-handle">${escapeHtml(handle)}</span>
          ${distinctNameHtml}
          ${githubLinkHtml}
        </div>
        <div class="person-role-pills" role="group" aria-label="Filter by contributor role">
          ${roleButtons.join('')}
        </div>
      </div>
      <div class="person-banner-actions">
        <button type="button" class="copy-btn copy-btn-subtle" data-open-leaderboard="true" title="Open Contributors Leaderboard">
          <span>Leaderboard</span>
        </button>
        <button type="button" class="text-action" data-clear-person-filter="true">
          Clear
        </button>
      </div>
    </div>
    ${focusHtml}
  `;
  personBanner.hidden = false;
  attachAvatarFallbacks(personBanner);
}

function renderTopAndFilterControls() {
  if (!state.catalog) {
    return;
  }

  const leaderboardActive = isLeaderboardViewActive();
  const globalActive = isGlobalSearchActive();

  document.getElementById('search-scope').hidden = leaderboardActive;
  document.getElementById('copy-mode-group').hidden = leaderboardActive;
  document.getElementById('view-mode-group').hidden = leaderboardActive;
  document.getElementById('filterbar').hidden = leaderboardActive;

  let heading = 'All skills';
  if (leaderboardActive) {
    heading = 'Leaderboard';
  } else if (!globalActive) {
    if (state.domain) {
      heading = state.domain;
    } else if (state.preset === 'base') {
      heading = 'Base skills';
    } else if (state.preset === 'explicit') {
      heading = 'Explicit workflows';
    } else if (state.preset === 'web3') {
      heading = 'Web3 & SDKs';
    }
  }

  document.getElementById('view-title').textContent = heading;
  if (leaderboardActive) {
    const { matchedCount, totalContributors } = getFilteredLeaderboardCounts();
    let lbCountLabel = `${totalContributors} contributors`;
    if (hasActiveQuery()) {
      lbCountLabel = `${matchedCount} / ${totalContributors}`;
    }
    document.getElementById('view-count').textContent = lbCountLabel;
  } else {
    const total = state.catalog.stats.totalSkills;
    const shown = state.filteredSkills.length;
    const countLabel = shown === total ? `${total}` : `${shown} / ${total}`;
    document.getElementById('view-count').textContent = countLabel;
  }

  const overlayBadge = document.getElementById('overlay-indicator');
  overlayBadge.hidden = !state.catalog.hasPrivateOverlay;

  document.getElementById('target-repo-select').value = state.targetRepo;
  const sortSelect = document.getElementById('sort-select');
  const relevanceOption = document.getElementById('sort-relevance-option');
  const queryActive = hasActiveQuery();
  if (relevanceOption) {
    relevanceOption.hidden = !queryActive;
    relevanceOption.disabled = !queryActive;
  }
  sortSelect.value = getEffectiveSortBy();

  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const searchKbd = document.getElementById('search-kbd');
  const viewScopeBtn = document.getElementById('search-scope-view-btn');

  searchInput.placeholder = getSearchPlaceholder();
  viewScopeBtn.textContent = getViewScopeLabel();

  const liveInputLen = searchInput.value.length || state.query.length;
  const hasQuery = liveInputLen > 0;
  searchClear.hidden = !hasQuery;
  searchKbd.hidden = hasQuery;

  for (const btn of document.querySelectorAll('button[data-search-scope]')) {
    btn.classList.toggle('is-active', btn.dataset.searchScope === state.searchScope);
  }
  for (const btn of document.querySelectorAll('[data-copy-mode]')) {
    btn.classList.toggle('is-active', btn.dataset.copyMode === state.copyMode);
  }
  for (const btn of document.querySelectorAll('[data-view-mode]')) {
    btn.classList.toggle('is-active', btn.dataset.viewMode === state.viewMode);
  }

  if (leaderboardActive) {
    document.getElementById('domain-banner').hidden = true;
    document.getElementById('person-banner').hidden = true;
    return;
  }

  for (const chip of document.querySelectorAll('[data-maturity]')) {
    const chipActive = globalActive ? chip.dataset.maturity === 'all' : chip.dataset.maturity === state.maturity;
    chip.classList.toggle('is-active', chipActive);
  }

  const baseChip = document.getElementById('toggle-base-only');
  const baseChipActive = !globalActive && state.baseOnly;
  baseChip.classList.toggle('is-active', baseChipActive);
  baseChip.setAttribute('aria-pressed', String(baseChipActive));

  const compatChip = document.getElementById('toggle-compatible-only');
  const showCompatToggle = state.targetRepo !== 'all';
  const compatChipActive = !globalActive && state.compatibleOnly;
  compatChip.hidden = !showCompatToggle;
  compatChip.classList.toggle('is-active', compatChipActive);
  compatChip.setAttribute('aria-pressed', String(compatChipActive));
  if (showCompatToggle) {
    compatChip.textContent = `${REPO_SHORT_LABELS[state.targetRepo] || 'Standalone'} compatible`;
  }

  const personChip = document.getElementById('person-filter-chip');
  const personLabel = document.getElementById('person-filter-label');
  if (!globalActive && state.personFilter) {
    personChip.hidden = false;
    const prefix = state.personFilter.startsWith('@') ? '' : '@';
    let chipText = `${prefix}${state.personFilter}`;
    if (state.personRole !== 'all') {
      chipText = `${chipText} · ${state.personRole}`;
    }
    personLabel.textContent = chipText;
  } else {
    personChip.hidden = true;
  }

  document.getElementById('reset-filters-btn').hidden = !hasNonDefaultFilters();

  const banner = document.getElementById('domain-banner');
  if (!globalActive && state.domain) {
    const domainEntry = state.catalog.domains.find((d) => d.id === state.domain);
    if (domainEntry) {
      banner.hidden = false;
      document.getElementById('domain-banner-desc').textContent = domainEntry.description;
      document.getElementById('domain-banner-owners').innerHTML = (domainEntry.codeowners || [])
        .map(
          (team) =>
            `<button type="button" class="pill pill-mono" data-person-filter="${escapeHtml(team)}" title="Filter by ${escapeHtml(team)}">${escapeHtml(team)}</button>`,
        )
        .join('');
    } else {
      banner.hidden = true;
    }
  } else {
    banner.hidden = true;
  }

  renderPersonBanner();
}

function renderEmptyState() {
  const titleEl = document.getElementById('empty-title');
  const descEl = document.getElementById('empty-desc');
  const searchAllBtn = document.getElementById('empty-search-all-btn');
  const resetBtn = document.getElementById('empty-reset-btn');

  const isScopedQuery = state.searchScope === 'view' && state.query.trim() !== '' && hasScopeFilters();
  const globalMatches = isScopedQuery ? countGlobalMatches(state.query) : 0;

  if (globalMatches > 0) {
    const scopeName = state.domain ? state.domain : 'current view';
    const noun = globalMatches === 1 ? 'skill' : 'skills';
    titleEl.textContent = `No matches in ${scopeName}`;
    descEl.textContent = `Found ${globalMatches} matching ${noun} across the full catalog.`;
    searchAllBtn.hidden = false;
    searchAllBtn.textContent = `Search all skills (${globalMatches})`;
    resetBtn.className = 'secondary-btn';
    return;
  }

  titleEl.textContent = 'No matching skills';
  descEl.textContent = 'No skills match the active search or filters. Clear filters to browse all skills.';
  searchAllBtn.hidden = true;
  resetBtn.className = 'primary-btn';
}

function formatOwnerSubMetric(entry) {
  if (entry.maintainedCount > 0) {
    return `+${entry.maintainedCount} maint`;
  }
  const domainCount = entry.ownedDomains.length;
  const noun = domainCount === 1 ? 'domain' : 'domains';
  return `${domainCount} ${noun}`;
}

function formatMaintainerSubMetric(entry) {
  const parts = [];
  if (entry.maintainerCommits > 0) {
    const noun = entry.maintainerCommits === 1 ? 'commit' : 'commits';
    parts.push(`${entry.maintainerCommits} ${noun}`);
  }
  if (entry.maintainerReviews > 0) {
    const noun = entry.maintainerReviews === 1 ? 'review' : 'reviews';
    parts.push(`${entry.maintainerReviews} ${noun}`);
  }
  if (entry.ownedCount > 0) {
    parts.push(`+${entry.ownedCount} owned`);
  }
  return parts.join(' · ');
}

function getRankBadgeClass(rank) {
  if (rank === 1) {
    return 'lb-rank lb-rank-1';
  }
  if (rank === 2) {
    return 'lb-rank lb-rank-2';
  }
  if (rank === 3) {
    return 'lb-rank lb-rank-3';
  }
  return 'lb-rank';
}

function renderLeaderboardRow(entry, role, pillLimit) {
  const isOwnerRole = role === 'owner';
  const rank = isOwnerRole ? entry.ownerRank : entry.maintainerRank;
  const rankText = rank <= 3 ? `#${rank}` : String(rank);
  const rankClass = getRankBadgeClass(rank);
  const handle = personDisplayHandle(entry.person);
  const loginNorm = normalizeContributorKey(entry.person.login);
  const nameNorm = normalizeContributorKey(entry.person.name);

  let fullNameHtml = '';
  if (entry.person.name && nameNorm !== loginNorm) {
    fullNameHtml = `<span class="lb-fullname">${escapeHtml(entry.person.name)}</span>`;
  }

  const avatarExtraClass = isOwnerRole ? 'avatar-owner lb-avatar' : 'lb-avatar';
  const primaryCount = isOwnerRole ? entry.ownedCount : entry.maintainedCount;
  const primaryLabel = isOwnerRole ? 'owned' : 'maintained';
  const subMetric = isOwnerRole ? formatOwnerSubMetric(entry) : formatMaintainerSubMetric(entry);
  let subMetricHtml = '';
  if (subMetric) {
    subMetricHtml = `<span class="lb-metric-sub">${escapeHtml(subMetric)}</span>`;
  }

  const domains = isOwnerRole ? entry.ownedDomains : entry.maintainedDomains;
  const segmentsHtml = domains
    .map((item) => {
      const hue = domainColorFor(item.domain);
      const segTitle = `${item.domain}: ${item.count} (${item.share}%)`;
      return `<span class="lb-domain-seg" style="flex-grow: ${item.count}; --domain-hue: ${escapeHtml(hue)}" title="${escapeHtml(segTitle)}"></span>`;
    })
    .join('');

  const visibleDomains = domains.slice(0, pillLimit);
  const pillsHtml = visibleDomains
    .map((item) => {
      const hue = domainColorFor(item.domain);
      const skillNoun = item.count === 1 ? 'skill' : 'skills';
      const pillTitle = `Filter ${handle}'s ${item.count} ${primaryLabel} ${skillNoun} in ${item.domain} (${item.share}%)`;
      return `
        <button
          type="button"
          class="lb-domain-pill"
          data-lb-person="${escapeHtml(entry.filterValue)}"
          data-lb-role="${escapeHtml(role)}"
          data-lb-domain="${escapeHtml(item.domain)}"
          title="${escapeHtml(pillTitle)}"
        >
          <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(hue)}"></span>
          <span>${escapeHtml(item.domain)}</span>
          <span class="lb-domain-count">${item.count}</span>
        </button>
      `;
    })
    .join('');

  let moreDomainsHtml = '';
  if (domains.length > pillLimit) {
    const remaining = domains.slice(pillLimit);
    const remainingTitle = remaining.map((d) => `${d.domain} (${d.count})`).join(', ');
    moreDomainsHtml = `<span class="lb-domain-more" title="${escapeHtml(remainingTitle)}">+${remaining.length}</span>`;
  }

  const activePersonKey = normalizeContributorKey(state.personFilter);
  const rowClasses = ['lb-row'];
  if (activePersonKey && activePersonKey === entry.key) {
    rowClasses.push('is-active-person');
  }

  const drillTitle = `Filter skills ${primaryLabel} by ${handle}`;
  let subRowHtml = '';
  if (fullNameHtml || subMetricHtml) {
    subRowHtml = `
      <div class="lb-row-sub">
        ${fullNameHtml}
        ${subMetricHtml}
      </div>
    `;
  }

  return `
    <div class="${rowClasses.join(' ')}" role="listitem">
      <div class="lb-row-head">
        <div class="lb-row-top">
          <div class="lb-row-left">
            <span class="${rankClass}">${escapeHtml(rankText)}</span>
            <button
              type="button"
              class="lb-person-btn"
              data-lb-person="${escapeHtml(entry.filterValue)}"
              data-lb-role="${escapeHtml(role)}"
              title="${escapeHtml(drillTitle)}"
            >
              ${renderAvatar(entry.person, avatarExtraClass, true)}
              <span class="lb-handle">${escapeHtml(handle)}</span>
            </button>
          </div>
          <button
            type="button"
            class="lb-metric-btn"
            data-lb-person="${escapeHtml(entry.filterValue)}"
            data-lb-role="${escapeHtml(role)}"
            title="${escapeHtml(drillTitle)}"
          >
            <span class="lb-metric-num">${primaryCount}</span>
            <span>${escapeHtml(primaryLabel)}</span>
          </button>
        </div>
        ${subRowHtml}
      </div>
      <div class="lb-expertise">
        <div class="lb-domain-bar" aria-hidden="true">${segmentsHtml}</div>
        <div class="lb-domain-pills">
          ${pillsHtml}
          ${moreDomainsHtml}
        </div>
      </div>
    </div>
  `;
}

function renderLeaderboardPanel(options) {
  const { title, subtitle, role, entries, totalUnfiltered, isExpanded, singleColumn } = options;
  const pillLimit = singleColumn ? LEADERBOARD_SINGLE_PILL_LIMIT : LEADERBOARD_SPLIT_PILL_LIMIT;
  const queryActive = hasActiveQuery();

  let countText = String(totalUnfiltered);
  if (queryActive && entries.length !== totalUnfiltered) {
    countText = `${entries.length} / ${totalUnfiltered}`;
  }

  if (entries.length === 0) {
    return `
      <section class="lb-panel" aria-label="${escapeHtml(title)}">
        <header class="lb-panel-header">
          <div class="lb-panel-heading">
            <div class="lb-panel-title-row">
              <h2 class="lb-panel-title">${escapeHtml(title)}</h2>
            </div>
            <p class="lb-panel-sub">${escapeHtml(subtitle)}</p>
          </div>
          <span class="pill pill-mono">${escapeHtml(countText)}</span>
        </header>
        <div class="lb-panel-empty">No matching ${escapeHtml(role)}s for current filter.</div>
      </section>
    `;
  }

  const canCollapse = !singleColumn && !queryActive && entries.length > LEADERBOARD_PREVIEW_LIMIT;
  let visibleEntries = entries;
  if (canCollapse && !isExpanded) {
    visibleEntries = entries.slice(0, LEADERBOARD_PREVIEW_LIMIT);
  }

  const rowsHtml = visibleEntries.map((entry) => renderLeaderboardRow(entry, role, pillLimit)).join('');

  let expandFooterHtml = '';
  if (canCollapse) {
    const noun = role === 'owner' ? 'owners' : 'maintainers';
    let expandLabel = `Show all ${entries.length} ${noun}`;
    if (isExpanded) {
      expandLabel = `Show top ${LEADERBOARD_PREVIEW_LIMIT}`;
    }
    expandFooterHtml = `
      <button type="button" class="lb-expand-btn" data-lb-expand="${escapeHtml(role)}">
        ${escapeHtml(expandLabel)}
      </button>
    `;
  }

  return `
    <section class="lb-panel" aria-label="${escapeHtml(title)}">
      <header class="lb-panel-header">
        <div class="lb-panel-heading">
          <div class="lb-panel-title-row">
            <h2 class="lb-panel-title">${escapeHtml(title)}</h2>
          </div>
          <p class="lb-panel-sub">${escapeHtml(subtitle)}</p>
        </div>
        <span class="pill pill-mono">${escapeHtml(countText)}</span>
      </header>
      <div class="lb-list" role="list">${rowsHtml}</div>
      ${expandFooterHtml}
    </section>
  `;
}

function renderLeaderboardView() {
  const board = state.leaderboard;
  if (!board) {
    return '';
  }

  const filteredOwners = filterLeaderboardEntries(board.owners, state.query, 'owner');
  const filteredMaintainers = filterLeaderboardEntries(board.maintainers, state.query, 'maintainer');

  const showOwners = state.lbLens === 'both' || state.lbLens === 'owners';
  const showMaintainers = state.lbLens === 'both' || state.lbLens === 'maintainers';
  const singleColumn = state.lbLens !== 'both';

  const bothLensClass = state.lbLens === 'both' ? ' is-active' : '';
  const ownersLensClass = state.lbLens === 'owners' ? ' is-active' : '';
  const maintLensClass = state.lbLens === 'maintainers' ? ' is-active' : '';

  const toolbarHtml = `
    <div class="lb-toolbar">
      <div class="lb-stats" aria-label="Contributor totals">
        <span class="lb-stat">
          <span class="lb-stat-val">${board.totals.contributors}</span>
          <span>Contributors</span>
        </span>
        <span class="lb-stat">
          <span class="lb-stat-val">${board.totals.owners}</span>
          <span>Skill owners</span>
        </span>
        <span class="lb-stat">
          <span class="lb-stat-val">${board.totals.maintainers}</span>
          <span>Maintainers</span>
        </span>
        <span class="lb-stat">
          <span class="lb-stat-val">${board.totals.domainsCovered}</span>
          <span>Domains covered</span>
        </span>
      </div>
      <div class="segmented" role="group" aria-label="Leaderboard view lens">
        <button type="button" class="seg-btn${bothLensClass}" data-lb-lens="both">Split view</button>
        <button type="button" class="seg-btn${ownersLensClass}" data-lb-lens="owners">Top owners</button>
        <button type="button" class="seg-btn${maintLensClass}" data-lb-lens="maintainers">Top maintainers</button>
      </div>
    </div>
  `;

  const visibleOwnerCount = showOwners ? filteredOwners.length : 0;
  const visibleMaintCount = showMaintainers ? filteredMaintainers.length : 0;
  if (hasActiveQuery() && visibleOwnerCount === 0 && visibleMaintCount === 0) {
    return `
      <div class="leaderboard-view">
        ${toolbarHtml}
        <div class="empty-state">
          <h2 class="empty-title">No matching contributors</h2>
          <p class="empty-desc">No contributors match "${escapeHtml(state.query.trim())}". Try another @handle, name, domain, or role.</p>
          <div class="empty-actions">
            <button type="button" class="primary-btn" data-lb-clear-search="true">Clear search</button>
          </div>
        </div>
      </div>
    `;
  }

  const panels = [];
  if (showOwners) {
    panels.push(
      renderLeaderboardPanel({
        title: 'Top Skill Owners',
        subtitle: 'Primary authors & stewards · click any person or domain to browse their skills',
        role: 'owner',
        entries: filteredOwners,
        totalUnfiltered: board.owners.length,
        isExpanded: state.expandedLbOwners,
        singleColumn,
      }),
    );
  }
  if (showMaintainers) {
    panels.push(
      renderLeaderboardPanel({
        title: 'Top Maintainers',
        subtitle: 'Active committers & PR reviewers · ranked by skills maintained & activity',
        role: 'maintainer',
        entries: filteredMaintainers,
        totalUnfiltered: board.maintainers.length,
        isExpanded: state.expandedLbMaintainers,
        singleColumn,
      }),
    );
  }

  const colsClass = singleColumn ? 'lb-columns lb-columns-single' : 'lb-columns';
  return `
    <div class="leaderboard-view">
      ${toolbarHtml}
      <div class="${colsClass}">
        ${panels.join('')}
      </div>
    </div>
  `;
}

function renderCatalogResults() {
  const loadingEl = document.getElementById('loading-state');
  const resultsEl = document.getElementById('catalog-results');
  const emptyEl = document.getElementById('empty-state');

  loadingEl.hidden = true;

  if (isLeaderboardViewActive()) {
    emptyEl.hidden = true;
    resultsEl.hidden = false;
    resultsEl.innerHTML = renderLeaderboardView();
    attachAvatarFallbacks(resultsEl);
    return;
  }

  if (state.filteredSkills.length === 0) {
    renderEmptyState();
    resultsEl.hidden = true;
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;
  resultsEl.hidden = false;

  if (state.viewMode === 'list') {
    resultsEl.innerHTML = renderListView(state.filteredSkills);
  } else {
    const cards = state.filteredSkills.map((s, idx) => renderSkillCard(s, idx)).join('');
    resultsEl.innerHTML = `<div class="skills-grid">${cards}</div>`;
  }

  attachAvatarFallbacks(resultsEl);
}

function renderBundleBar() {
  const bar = document.getElementById('bundle-bar');
  if (!state.catalog || state.selectedIds.size === 0 || isLeaderboardViewActive()) {
    bar.hidden = true;
    return;
  }

  const selectedSkills = state.catalog.skills.filter((s) => state.selectedIds.has(s.id));
  if (selectedSkills.length === 0) {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  document.getElementById('bundle-count').textContent = `${selectedSkills.length} selected`;
  document.getElementById('bundle-preview').textContent = buildCliCommand(
    selectedSkills,
    state.targetRepo,
  );
}

function attachAvatarFallbacks(container) {
  for (const img of container.querySelectorAll('img[data-fallback]')) {
    img.addEventListener(
      'error',
      () => {
        const parent = img.parentElement;
        if (parent) {
          parent.textContent = img.dataset.fallback || '?';
        }
      },
      { once: true },
    );
  }
}

function lookupSkillById(rawId) {
  if (typeof rawId !== 'string' || !Object.hasOwn(state.skillById, rawId)) {
    return null;
  }
  return state.skillById[rawId];
}

async function loadSkillDetail(skill) {
  const canonicalId = skill.id;
  if (state.detailCache.has(canonicalId)) {
    return state.detailCache.get(canonicalId);
  }
  const [domain, dirName] = canonicalId.split('/');
  const res = await fetch(`./skills/${encodeURIComponent(domain)}/${encodeURIComponent(dirName)}.json`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const detail = await res.json();
  state.detailCache.set(canonicalId, detail);
  return detail;
}

function getInstallCommandForTab(skill, tab) {
  if (tab === 'prompt') {
    return buildAgentPrompt(skill, state.targetRepo);
  }
  if (tab === 'bootstrap') {
    return buildBootstrapCommand(skill, state.targetRepo);
  }
  if (tab === 'standalone') {
    return buildStandaloneCommand(skill);
  }
  return buildCliCommand(skill, state.targetRepo);
}

function renderPersonPill(person, roleLabel = '') {
  if (!person) {
    return '<span class="prop-note">Unknown</span>';
  }
  const handle = personDisplayHandle(person);
  const filterKey = person.login || person.name;
  const roleHtml = roleLabel ? `<span class="person-role">${escapeHtml(roleLabel)}</span>` : '';
  return `
    <button
      type="button"
      class="person-pill"
      data-person-filter="${escapeHtml(filterKey)}"
      title="Filter skills by ${escapeHtml(handle)}"
    >
      ${renderAvatar(person, '', true)}
      <span>${escapeHtml(handle)}</span>
      ${roleHtml}
    </button>
  `;
}

function countBundledItems(detail) {
  if (!detail) {
    return 0;
  }
  let count = detail.knowledgeFiles?.length || 0;
  for (const files of Object.values(detail.bundledFiles || {})) {
    count += files.length;
  }
  return count;
}

function renderBundledFilesTab(detail) {
  const sections = [];
  for (const [folder, files] of Object.entries(detail.bundledFiles || {})) {
    const items = files
      .map(
        (rel) => `
          <li>
            <a class="file-tree-link" href="${escapeHtml(`${detail.githubUrl}/${folder}/${rel}`)}" target="_blank" rel="noopener noreferrer">
              <span>${escapeHtml(`${folder}/${rel}`)}</span>
            </a>
          </li>
        `,
      )
      .join('');
    sections.push(`
      <div class="file-tree-group">
        <div class="file-tree-label">${escapeHtml(folder)}/ (${files.length})</div>
        <ul class="file-tree-list">${items}</ul>
      </div>
    `);
  }

  if (detail.knowledgeFiles?.length > 0) {
    const items = detail.knowledgeFiles
      .map(
        (rel) => `
          <li>
            <a class="file-tree-link" href="${escapeHtml(`${detail.domainGithubUrl}/knowledge/${rel}`)}" target="_blank" rel="noopener noreferrer">
              <span>${escapeHtml(`knowledge/${rel}`)}</span>
            </a>
          </li>
        `,
      )
      .join('');
    sections.push(`
      <div class="file-tree-group">
        <div class="file-tree-label">Shared domain knowledge/ (${detail.knowledgeFiles.length})</div>
        <ul class="file-tree-list">${items}</ul>
      </div>
    `);
  }

  return sections.join('');
}

function renderMaintainersList(maintainers) {
  if (maintainers.length === 0) {
    return '<span class="prop-note">No subsequent committers or PR reviewers yet</span>';
  }
  return maintainers.map((m) => renderPersonPill(m, (m.roles || []).join(', '))).join('');
}

function renderCodeownersList(codeowners) {
  if (codeowners.length === 0) {
    return '<span class="prop-note">—</span>';
  }
  return codeowners
    .map(
      (team) =>
        `<button type="button" class="pill pill-mono" data-person-filter="${escapeHtml(team)}" title="Filter by ${escapeHtml(team)}">${escapeHtml(team)}</button>`,
    )
    .join('');
}

function renderTargetReposList(repos) {
  if (repos.length === 0) {
    return '<span class="pill">All repositories (repo-agnostic)</span>';
  }
  return repos.map((repo) => `<span class="pill">${escapeHtml(REPO_LABELS[repo] || repo)}</span>`).join('');
}

function renderDependencyEdgeBadges(edge, targetSkill) {
  const badges = [];
  if (edge.kind === 'redirects') {
    badges.push('<span class="dep-edge-pill dep-edge-redirect">redirects</span>');
  }
  const repos = edge.repos || [];
  for (const repo of repos) {
    const label = REPO_SHORT_LABELS[repo] || repo;
    badges.push(`<span class="dep-edge-pill dep-edge-repo">${escapeHtml(label)} only</span>`);
  }
  if (targetSkill) {
    badges.push(`<span class="dep-node-domain">${escapeHtml(targetSkill.domain)}</span>`);
  }
  return badges.join('');
}

function renderDependencyNode(edge, direction) {
  const targetSkill = lookupSkillById(edge.id);
  let displaySlug = edge.id;
  let domainHue = 'var(--accent)';
  let maturity = 'stable';
  let desc = '';

  if (targetSkill) {
    displaySlug = targetSkill.installedName;
    domainHue = domainColorFor(targetSkill.domain);
    maturity = targetSkill.maturity;
    desc = targetSkill.description || '';
  }

  let redirectClass = '';
  if (edge.kind === 'redirects') {
    redirectClass = ' is-redirect';
  }

  const badgesHtml = renderDependencyEdgeBadges(edge, targetSkill);
  let subHtml = '';
  if (direction === 'outgoing' && desc) {
    subHtml = `<span class="dep-node-desc">${escapeHtml(desc)}</span>`;
  }

  return `
    <button
      type="button"
      class="dep-node dep-node-${escapeHtml(direction)}${redirectClass}"
      data-open-skill="${escapeHtml(edge.id)}"
      title="Inspect ${escapeHtml(displaySlug)}"
    >
      <span class="dep-node-main">
        <span class="dep-node-title">
          <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(domainHue)}"></span>
          <span class="dep-node-slug">${escapeHtml(displaySlug)}</span>
          <span class="status-dot status-${escapeHtml(maturity)}" aria-hidden="true"></span>
        </span>
        <span class="dep-node-badges">
          ${badgesHtml}
          <span class="dep-node-arrow" aria-hidden="true">→</span>
        </span>
      </span>
      ${subHtml}
    </button>
  `;
}

function renderDependencyExpandButton(laneKey, hiddenCount, expanded, noun) {
  let label = `Show ${hiddenCount} more ${noun}`;
  if (expanded) {
    label = 'Show fewer';
  }
  return `
    <button
      type="button"
      class="dep-expand-btn"
      data-toggle-graph-lane="${escapeHtml(laneKey)}"
    >
      ${escapeHtml(label)}
    </button>
  `;
}

function renderFlowConnectorSvg() {
  return `
    <div class="dep-flow-connector" aria-hidden="true">
      <span class="dep-flow-line"></span>
      <span class="dep-flow-arrow">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M6 1.8V9.6M3.2 7L6 9.8L8.8 7" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    </div>
  `;
}

function renderPeerNode(peerId) {
  const peerSkill = lookupSkillById(peerId);
  let slug = peerId;
  let hue = 'var(--accent)';
  if (peerSkill) {
    slug = peerSkill.installedName;
    hue = domainColorFor(peerSkill.domain);
  }
  return `
    <button
      type="button"
      class="dep-peer-chip"
      data-open-skill="${escapeHtml(peerId)}"
      title="Inspect ${escapeHtml(slug)}"
    >
      <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(hue)}"></span>
      <span class="dep-peer-slug">${escapeHtml(slug)}</span>
      <span class="dep-node-arrow" aria-hidden="true">→</span>
    </button>
  `;
}

function renderDependencyGraphSection(skill) {
  const relationships = skill.relationships || { calls: [], calledBy: [], related: [] };
  const calls = relationships.calls || [];
  const calledBy = relationships.calledBy || [];
  const related = relationships.related || [];
  const totalEdges = calls.length + calledBy.length + related.length;

  if (totalEdges === 0) {
    return `
      <section class="drawer-section">
        <div class="section-header-row">
          <h3 class="section-title">Skill dependencies</h3>
          <span class="pill pill-mono">Standalone</span>
        </div>
        <div class="dep-empty">
          <span class="dep-empty-dot" aria-hidden="true"></span>
          <span>Self-contained skill — does not invoke or depend on other skills.</span>
        </div>
      </section>
    `;
  }

  const summaryPills = [];
  if (calls.length > 0) {
    const allRedirects = calls.every((edge) => edge.kind === 'redirects');
    let outgoingLabel = `${calls.length} called`;
    if (allRedirects) {
      outgoingLabel = calls.length === 1 ? '1 redirect' : `${calls.length} redirects`;
    }
    summaryPills.push(`<span class="pill pill-base pill-mono">${escapeHtml(outgoingLabel)}</span>`);
  }
  if (calledBy.length > 0) {
    const callerNoun = calledBy.length === 1 ? 'caller' : 'callers';
    summaryPills.push(`<span class="pill pill-mono">${calledBy.length} ${callerNoun}</span>`);
  }
  if (related.length > 0) {
    summaryPills.push(`<span class="pill pill-mono">${related.length} related</span>`);
  }

  let callersStageHtml = '';
  if (calledBy.length > 0) {
    const callersLaneKey = `${skill.id}:calledBy`;
    const callersExpanded = state.expandedGraphLanes.has(callersLaneKey);
    let visibleCallers = calledBy;
    if (!callersExpanded && calledBy.length > GRAPH_CALLERS_PREVIEW_LIMIT) {
      visibleCallers = calledBy.slice(0, GRAPH_CALLERS_PREVIEW_LIMIT);
    }
    const hiddenCallers = calledBy.length - GRAPH_CALLERS_PREVIEW_LIMIT;
    let callersToggleHtml = '';
    if (hiddenCallers > 0) {
      const noun = hiddenCallers === 1 ? 'caller' : 'callers';
      callersToggleHtml = renderDependencyExpandButton(callersLaneKey, hiddenCallers, callersExpanded, noun);
    }
    const callerNodesHtml = visibleCallers.map((edge) => renderDependencyNode(edge, 'caller')).join('');
    callersStageHtml = `
      <div class="dep-stage">
        <div class="dep-stage-header">
          <span class="dep-stage-label">Called by</span>
          <span class="dep-stage-count">${calledBy.length}</span>
        </div>
        <div class="dep-caller-list">${callerNodesHtml}</div>
        ${callersToggleHtml}
      </div>
      ${renderFlowConnectorSvg()}
    `;
  }

  const focalHue = domainColorFor(skill.domain);
  const focalHtml = `
    <div class="dep-focal-node" aria-current="true">
      <span class="dep-focal-left">
        <span class="nav-domain-dot" style="--domain-hue: ${escapeHtml(focalHue)}"></span>
        <span class="dep-focal-slug">${escapeHtml(skill.installedName)}</span>
      </span>
      <span class="dep-focal-right">
        <span class="dep-node-domain">${escapeHtml(skill.domain)}</span>
        <span class="dep-focal-badge">Viewing</span>
      </span>
    </div>
  `;

  let callsStageHtml = '';
  if (calls.length > 0) {
    const callsLaneKey = `${skill.id}:calls`;
    const callsExpanded = state.expandedGraphLanes.has(callsLaneKey);
    let visibleCalls = calls;
    if (!callsExpanded && calls.length > GRAPH_CALLS_PREVIEW_LIMIT) {
      visibleCalls = calls.slice(0, GRAPH_CALLS_PREVIEW_LIMIT);
    }
    const hiddenCalls = calls.length - GRAPH_CALLS_PREVIEW_LIMIT;
    let callsToggleHtml = '';
    if (hiddenCalls > 0) {
      const noun = hiddenCalls === 1 ? 'skill' : 'skills';
      callsToggleHtml = renderDependencyExpandButton(callsLaneKey, hiddenCalls, callsExpanded, noun);
    }
    const allRedirects = calls.every((edge) => edge.kind === 'redirects');
    let stageTitle = 'Calls & delegates to';
    if (allRedirects) {
      stageTitle = 'Redirects to';
    }
    const treeItemsHtml = visibleCalls
      .map((edge) => `<li class="dep-tree-item">${renderDependencyNode(edge, 'outgoing')}</li>`)
      .join('');
    callsStageHtml = `
      ${renderFlowConnectorSvg()}
      <div class="dep-stage dep-stage-outgoing">
        <div class="dep-stage-header">
          <span class="dep-stage-label">${escapeHtml(stageTitle)}</span>
          <span class="dep-stage-count">${calls.length}</span>
        </div>
        <ul class="dep-tree">${treeItemsHtml}</ul>
        ${callsToggleHtml}
      </div>
    `;
  }

  let relatedStageHtml = '';
  if (related.length > 0) {
    const peersHtml = related.map((peerId) => renderPeerNode(peerId)).join('');
    relatedStageHtml = `
      <div class="dep-peers">
        <div class="dep-stage-header">
          <span class="dep-stage-label">Pairs with &amp; related</span>
          <span class="dep-stage-count">${related.length}</span>
        </div>
        <div class="dep-peer-list">${peersHtml}</div>
      </div>
    `;
  }

  return `
    <section class="drawer-section">
      <div class="section-header-row">
        <h3 class="section-title">Skill dependencies</h3>
        <div class="section-header-pills">${summaryPills.join('')}</div>
      </div>
      <div class="dep-graph" role="region" aria-label="Skill dependency graph">
        ${callersStageHtml}
        ${focalHtml}
        ${callsStageHtml}
        ${relatedStageHtml}
      </div>
    </section>
  `;
}

function renderCommitHistoryItem(commit) {
  const href = escapeHtml(safeHref(commit.url));
  const shortSha = escapeHtml(commit.shortSha || '');
  const subject = escapeHtml(commit.subject || 'Update skill');
  const formattedDate = escapeHtml(formatShortDate(commit.date));
  let authorMetaHtml = '';
  if (commit.author) {
    const authorHandle = escapeHtml(personDisplayHandle(commit.author));
    authorMetaHtml = `<span>${authorHandle}</span><span aria-hidden="true">·</span>`;
  }

  return `
    <li class="history-commit-item">
      <a
        class="history-commit-link"
        href="${href}"
        target="_blank"
        rel="noopener noreferrer"
        title="${shortSha} — ${subject}"
      >
        <code class="history-commit-sha">${shortSha}</code>
        <span class="history-commit-main">
          <span class="history-commit-subject">${subject}</span>
          <span class="history-commit-meta">${authorMetaHtml}<span>${formattedDate}</span></span>
        </span>
        ${externalArrowSvg()}
      </a>
    </li>
  `;
}

function renderHistoryPanel(skill, detail, loadError) {
  if (loadError) {
    return `
      <div class="history-commits-panel" role="region" aria-label="Commit history">
        <p class="history-commits-status">Could not load commit history (${escapeHtml(loadError)}).</p>
      </div>
    `;
  }

  if (!detail) {
    return `
      <div class="history-commits-panel" role="region" aria-label="Commit history">
        <p class="history-commits-status">Loading commit links…</p>
      </div>
    `;
  }

  const commits = detail.commits || [];
  if (commits.length === 0) {
    return `
      <div class="history-commits-panel" role="region" aria-label="Commit history">
        <p class="history-commits-status">No commit links recorded.</p>
      </div>
    `;
  }

  const showAll = state.expandedFullHistorySkills.has(skill.id);
  let visibleCommits = commits;
  if (!showAll && commits.length > HISTORY_COMMITS_PREVIEW_LIMIT) {
    visibleCommits = commits.slice(0, HISTORY_COMMITS_PREVIEW_LIMIT);
  }

  const itemsHtml = visibleCommits.map((commit) => renderCommitHistoryItem(commit)).join('');
  let moreBtnHtml = '';
  if (commits.length > HISTORY_COMMITS_PREVIEW_LIMIT) {
    const hiddenCount = commits.length - HISTORY_COMMITS_PREVIEW_LIMIT;
    const olderNoun = hiddenCount === 1 ? 'older commit' : 'older commits';
    const moreLabel = showAll ? 'Show fewer' : `Show ${hiddenCount} ${olderNoun}`;
    moreBtnHtml = `
      <button
        type="button"
        class="history-expand-more-btn"
        data-toggle-full-history="${escapeHtml(skill.id)}"
      >
        ${escapeHtml(moreLabel)}
      </button>
    `;
  }

  return `
    <div class="history-commits-panel" role="region" aria-label="Commit history">
      <ol class="history-commit-list">${itemsHtml}</ol>
      ${moreBtnHtml}
    </div>
  `;
}

function renderHistoryRows(skill, detail, loadError) {
  const commitNoun = skill.commitCount === 1 ? 'commit' : 'commits';
  const countLabel = `${skill.commitCount} ${commitNoun}`;
  const updatedNote = `<span class="prop-note">updated ${escapeHtml(formatShortDate(skill.updatedAt))}</span>`;

  if (skill.commitCount <= 0) {
    return `
      <div class="prop-key">History</div>
      <div class="prop-val">
        <span class="pill pill-mono">${countLabel}</span>
        ${updatedNote}
      </div>
    `;
  }

  const isExpanded = state.expandedHistorySkills.has(skill.id);
  const expandedClass = isExpanded ? ' is-expanded' : '';
  const ariaExpanded = isExpanded ? 'true' : 'false';
  const toggleTitle = isExpanded ? 'Hide commit links' : 'Show commit links';
  let panelHtml = '';
  if (isExpanded) {
    panelHtml = renderHistoryPanel(skill, detail, loadError);
  }

  return `
    <div class="prop-key">History</div>
    <div class="prop-val">
      <button
        type="button"
        class="pill pill-mono history-toggle-pill${expandedClass}"
        data-toggle-history="${escapeHtml(skill.id)}"
        aria-expanded="${ariaExpanded}"
        title="${toggleTitle}"
      >
        <span>${countLabel}</span>
        ${chevronDownSvg()}
      </button>
      ${updatedNote}
    </div>
    ${panelHtml}
  `;
}

function renderDrawerBody(skill, detail, loadError = null) {
  let baseBadge = '<span class="pill">Opt-in</span>';
  if (skill.base) {
    baseBadge = '<span class="pill pill-base">Base (auto-installed)</span>';
  }
  const scopeBadge = `<span class="pill pill-mono">scope: ${escapeHtml(skill.scope)}</span>`;
  let explicitBadge = '';
  if (skill.explicitOnly) {
    explicitBadge = '<span class="pill">Explicit invocation</span>';
  }
  const inapplicableBadge = renderInapplicablePill(
    describeRepoCompatibility(skill, state.targetRepo),
  );
  let overlayBadge = '';
  if (skill.sourceKind === 'overlay') {
    overlayBadge = '<span class="pill pill-base">Private overlay</span>';
  }

  const installTabs = [
    { id: 'cli', label: 'Consumer CLI' },
    { id: 'prompt', label: 'Agent Prompt' },
    { id: 'bootstrap', label: 'Cloud Bootstrap' },
    { id: 'standalone', label: 'Standalone / dApp' },
  ];

  const activeCmd = getInstallCommandForTab(skill, state.activeInstallTab);
  const installTabsHtml = installTabs
    .map((tab) => {
      const active = tab.id === state.activeInstallTab ? ' is-active' : '';
      return `<button type="button" class="install-tab${active}" data-install-tab="${tab.id}">${escapeHtml(tab.label)}</button>`;
    })
    .join('');

  const maintainersHtml = renderMaintainersList(skill.maintainers);
  const teamsHtml = renderCodeownersList(skill.codeowners);
  const reposHtml = renderTargetReposList(skill.repos);

  let docsSectionHtml = '<p class="install-hint">Loading skill documentation...</p>';
  if (loadError) {
    docsSectionHtml = `<p class="install-hint">Could not load skill body (${escapeHtml(loadError)}).</p>`;
  } else if (detail) {
    const docTabs = [{ id: 'skill', label: 'SKILL.md' }];
    for (const repoName of Object.keys(detail.overlays || {})) {
      docTabs.push({
        id: `overlay:${repoName}`,
        label: `${REPO_SHORT_LABELS[repoName] || repoName} overlay`,
      });
    }
    const bundledTotal = countBundledItems(detail);
    if (bundledTotal > 0) {
      docTabs.push({ id: 'files', label: `Bundled files (${bundledTotal})` });
    }

    const validTab = docTabs.some((t) => t.id === state.activeDocTab);
    if (!validTab) {
      state.activeDocTab = 'skill';
    }

    const docTabsHtml = docTabs
      .map((t) => {
        const active = t.id === state.activeDocTab ? ' is-active' : '';
        return `<button type="button" class="doc-tab${active}" data-doc-tab="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`;
      })
      .join('');

    let docContentHtml = '';
    if (state.activeDocTab === 'files') {
      docContentHtml = renderBundledFilesTab(detail);
    } else if (state.activeDocTab.startsWith('overlay:')) {
      const repoKey = state.activeDocTab.slice('overlay:'.length);
      docContentHtml = `<div class="markdown-body">${renderMarkdown(detail.overlays?.[repoKey] || '')}</div>`;
    } else {
      docContentHtml = `<div class="markdown-body">${renderMarkdown(detail.body)}</div>`;
    }

    docsSectionHtml = `
      <div class="doc-tabs">${docTabsHtml}</div>
      ${docContentHtml}
    `;
  }

  return `
    <h2 class="drawer-header-title">${escapeHtml(skill.installedName)}</h2>
    <div class="drawer-badges">
      ${overlayBadge}
      ${baseBadge}
      ${renderMaturityPill(skill.maturity)}
      ${inapplicableBadge}
      ${scopeBadge}
      ${explicitBadge}
    </div>
    <p class="drawer-summary">${escapeHtml(skill.description)}</p>

    <section class="drawer-section">
      <h3 class="section-title">Install or invoke</h3>
      <div class="install-tabs">${installTabsHtml}</div>
      <div class="command-box">
        <code class="command-code" id="drawer-command-code">${escapeHtml(activeCmd)}</code>
        <button type="button" class="copy-btn" data-copy-drawer-cmd="true">
          ${copySvg()}
          <span>Copy</span>
        </button>
      </div>
      <p class="install-hint">${escapeHtml(INSTALL_TAB_HINTS[state.activeInstallTab] || '')}</p>
    </section>

    ${renderDependencyGraphSection(skill)}

    <section class="drawer-section">
      <h3 class="section-title">Ownership & metadata</h3>
      <div class="props-grid">
        <div class="prop-key">Original owner</div>
        <div class="prop-val">
          ${renderPersonPill(skill.owner, 'author')}
          <span class="prop-note">introduced ${escapeHtml(formatShortDate(skill.createdAt))}</span>
        </div>

        <div class="prop-key">Maintainers</div>
        <div class="prop-val">${maintainersHtml}</div>

        <div class="prop-key">CODEOWNERS</div>
        <div class="prop-val">${teamsHtml}</div>

        <div class="prop-key">Target repos</div>
        <div class="prop-val">${reposHtml}</div>

        ${renderHistoryRows(skill, detail, loadError)}
      </div>
    </section>

    <section class="drawer-section">
      ${docsSectionHtml}
    </section>
  `;
}

function syncActiveCardHighlight() {
  for (const el of document.querySelectorAll('[data-skill-card]')) {
    const idx = Number(el.dataset.skillIndex);
    const shouldHighlight = el.dataset.skillCard === state.activeSkillId || idx === state.focusedIndex;
    el.classList.toggle('is-focused', shouldHighlight);
  }
}

function clearCardFocus() {
  state.focusedIndex = -1;
  syncActiveCardHighlight();
}

function renderOpenDrawerOnly() {
  if (!state.activeSkillId || !state.catalog) {
    return;
  }
  const skill =
    lookupSkillById(state.activeSkillId) ||
    state.catalog.skills.find((s) => s.id === state.activeSkillId);
  if (!skill) {
    return;
  }
  const detail = state.detailCache.get(skill.id) || null;
  const scroll = document.getElementById('drawer-scroll');
  scroll.innerHTML = renderDrawerBody(skill, detail);
  attachAvatarFallbacks(scroll);
}

async function openDrawer(skillId) {
  if (!state.catalog) {
    return;
  }
  const skill = lookupSkillById(skillId) || state.catalog.skills.find((s) => s.id === skillId);
  if (!skill) {
    return;
  }
  const canonicalId = skill.id;

  const isSkillChange = state.activeSkillId !== canonicalId;
  state.activeSkillId = canonicalId;
  const visibleIdx = state.filteredSkills.findIndex((s) => s.id === canonicalId);
  if (visibleIdx !== -1) {
    state.focusedIndex = visibleIdx;
  }
  syncActiveCardHighlight();
  syncUrlState();

  const drawer = document.getElementById('inspector-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const scroll = document.getElementById('drawer-scroll');

  document.getElementById('drawer-breadcrumb').textContent = `${skill.domain} / ${skill.name}`;
  document.getElementById('drawer-github-link').href = skill.githubUrl;

  backdrop.hidden = false;
  drawer.hidden = false;
  drawer.setAttribute('aria-hidden', 'false');

  const cached = state.detailCache.get(canonicalId) || null;
  scroll.innerHTML = renderDrawerBody(skill, cached);
  if (isSkillChange) {
    scroll.scrollTop = 0;
  }
  attachAvatarFallbacks(scroll);

  if (!cached) {
    try {
      const detail = await loadSkillDetail(skill);
      if (state.activeSkillId === canonicalId) {
        scroll.innerHTML = renderDrawerBody(skill, detail);
        attachAvatarFallbacks(scroll);
      }
    } catch (error) {
      if (state.activeSkillId === canonicalId) {
        const msg = error instanceof Error ? error.message : String(error);
        scroll.innerHTML = renderDrawerBody(skill, null, msg);
      }
    }
  }
}

function closeDrawer() {
  state.activeSkillId = null;
  clearCardFocus();
  const activeEl = document.activeElement;
  if (activeEl instanceof HTMLElement) {
    if (activeEl.closest('#inspector-drawer, [data-skill-card]')) {
      activeEl.blur();
    }
  }
  syncUrlState();
  const drawer = document.getElementById('inspector-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  drawer.hidden = true;
  drawer.setAttribute('aria-hidden', 'true');
  backdrop.hidden = true;
}

function getVisibleSkillIndices() {
  if (state.viewMode !== 'list') {
    const indices = [];
    for (let i = 0; i < state.filteredSkills.length; i += 1) {
      indices.push(i);
    }
    return indices;
  }
  const indices = [];
  const rows = document.querySelectorAll('#catalog-results [data-skill-index]');
  for (const row of rows) {
    const group = row.closest('.list-group');
    if (group && group.classList.contains('is-collapsed')) {
      continue;
    }
    const idx = Number(row.dataset.skillIndex);
    if (Number.isFinite(idx)) {
      indices.push(idx);
    }
  }
  return indices;
}

function getGridColumnCount() {
  if (state.viewMode === 'list') {
    return 1;
  }
  const cards = document.querySelectorAll('#catalog-results .skills-grid > [data-skill-index]');
  if (cards.length <= 1) {
    return 1;
  }
  const firstTop = cards[0].getBoundingClientRect().top;
  let cols = 0;
  for (const card of cards) {
    if (Math.abs(card.getBoundingClientRect().top - firstTop) < 4) {
      cols += 1;
    } else {
      break;
    }
  }
  return Math.max(1, cols);
}

function commitSkillFocus(nextIndex) {
  const count = state.filteredSkills.length;
  if (count === 0) {
    return;
  }
  let clamped = nextIndex;
  if (clamped < 0) {
    clamped = 0;
  } else if (clamped >= count) {
    clamped = count - 1;
  }

  state.focusedIndex = clamped;
  syncActiveCardHighlight();

  const focusedEl = document.querySelector(`[data-skill-index="${clamped}"]`);
  if (focusedEl) {
    focusedEl.scrollIntoView({ block: 'nearest' });
  }

  if (state.activeSkillId) {
    const nextSkill = state.filteredSkills[clamped];
    if (nextSkill && nextSkill.id !== state.activeSkillId) {
      openDrawer(nextSkill.id);
    }
  }
}

function stepSkillFocus(delta) {
  const visible = getVisibleSkillIndices();
  if (visible.length === 0) {
    return;
  }
  const currentPos = visible.indexOf(state.focusedIndex);
  if (currentPos === -1) {
    if (delta < 0) {
      commitSkillFocus(visible[visible.length - 1]);
      return;
    }
    commitSkillFocus(visible[0]);
    return;
  }
  let nextPos = currentPos + delta;
  if (nextPos < 0) {
    nextPos = 0;
  } else if (nextPos >= visible.length) {
    nextPos = visible.length - 1;
  }
  commitSkillFocus(visible[nextPos]);
}

function moveSkillFocus(direction) {
  const count = state.filteredSkills.length;
  if (count === 0) {
    return;
  }

  const activeEl = document.activeElement;
  if (activeEl instanceof HTMLElement && !isEditableElement(activeEl) && !activeEl.closest('#inspector-drawer')) {
    activeEl.blur();
  }

  if (state.viewMode === 'list') {
    const isBackward = direction === 'up' || direction === 'left';
    const step = isBackward ? -1 : 1;
    stepSkillFocus(step);
    return;
  }

  if (state.focusedIndex < 0 || state.focusedIndex >= count) {
    commitSkillFocus(0);
    return;
  }

  const cols = getGridColumnCount();
  const idx = state.focusedIndex;

  if (direction === 'left') {
    commitSkillFocus(Math.max(0, idx - 1));
    return;
  }
  if (direction === 'right') {
    commitSkillFocus(Math.min(count - 1, idx + 1));
    return;
  }
  if (direction === 'up') {
    let targetUp = idx;
    if (idx >= cols) {
      targetUp = idx - cols;
    }
    commitSkillFocus(targetUp);
    return;
  }
  if (direction === 'down') {
    const currentRow = Math.floor(idx / cols);
    const lastRow = Math.floor((count - 1) / cols);
    let targetDown = idx;
    if (currentRow < lastRow) {
      targetDown = Math.min(count - 1, idx + cols);
    }
    commitSkillFocus(targetDown);
  }
}

function setShortcutKeyPressed(key, pressed) {
  for (const el of document.querySelectorAll('.shortcut-bar kbd[data-kbd-hint]')) {
    if (el.dataset.kbdHint === key) {
      el.classList.toggle('is-pressed', pressed);
    }
  }
}

function clearShortcutPressedKeys() {
  for (const el of document.querySelectorAll('.shortcut-bar kbd.is-pressed')) {
    el.classList.remove('is-pressed');
  }
}

function buildContributorCmdkItems(query) {
  if (!state.leaderboard) {
    return [];
  }
  const raw = query.trim();
  let matching = state.leaderboard.contributors;
  if (raw) {
    matching = filterLeaderboardEntries(state.leaderboard.contributors, raw, 'all');
  }
  const limit = raw ? 8 : 5;
  return matching.slice(0, limit).map((entry) => {
    const handle = personDisplayHandle(entry.person);
    const roleParts = [];
    if (entry.ownedCount > 0) {
      roleParts.push(`${entry.ownedCount} owned`);
    }
    if (entry.maintainedCount > 0) {
      roleParts.push(`${entry.maintainedCount} maintained`);
    }
    const focusDomains = entry.allDomains
      .slice(0, 3)
      .map((d) => d.domain)
      .join(', ');
    let sub = roleParts.join(' · ');
    if (focusDomains) {
      sub = `${sub} — focus: ${focusDomains}`;
    }
    const skillNoun = entry.totalSkills === 1 ? 'skill' : 'skills';
    return {
      type: 'contributor',
      section: 'Contributors',
      label: handle,
      sub,
      badge: `${entry.totalSkills} ${skillNoun}`,
      run: () => drillIntoContributor(entry.filterValue, 'all'),
    };
  });
}

function buildCmdkItems(query) {
  if (!state.catalog) {
    return [];
  }
  const needle = query.trim().toLowerCase();
  const items = [];

  let matchingSkills = state.catalog.skills;
  if (needle) {
    matchingSkills = rankSkillsByQuery(state.catalog.skills, query);
  }
  const skillItems = matchingSkills.slice(0, 15).map((skill) => {
    const compat = describeRepoCompatibility(skill, state.targetRepo);
    const maturityLabel = MATURITY_LABELS[skill.maturity] || skill.maturity;
    let badge = maturityLabel;
    if (!compat.compatible) {
      badge = `${maturityLabel} · ${compat.label}`;
    }
    return {
      type: 'skill',
      section: 'Skills',
      label: skill.installedName,
      sub: `${skill.domain} · ${skill.description}`,
      badge,
      skillId: skill.id,
    };
  });

  const contributorItems = buildContributorCmdkItems(query);
  if (needle.startsWith('@')) {
    items.push(...contributorItems, ...skillItems);
  } else {
    items.push(...skillItems, ...contributorItems);
  }

  const actions = [
    {
      type: 'action',
      section: 'Quick actions',
      label: 'View: Contributors Leaderboard',
      sub: 'Top skill owners, top maintainers, and domain expertise breakdown',
      run: () => {
        clearSearchInputValue();
        state.domain = null;
        state.preset = 'leaderboard';
        state.focusedIndex = -1;
        renderAll();
      },
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Target: MetaMask Mobile',
      sub: 'Tailor install commands for metamask-mobile',
      run: () => setTargetRepo('metamask-mobile'),
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Target: MetaMask Extension',
      sub: 'Tailor install commands for metamask-extension',
      run: () => setTargetRepo('metamask-extension'),
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Target: MetaMask Core',
      sub: 'Tailor install commands for core',
      run: () => setTargetRepo('core'),
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Target: Web3 / Standalone',
      sub: 'Tailor install commands for external dApps',
      run: () => setTargetRepo('standalone'),
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Switch layout: Grid / List',
      sub: 'Toggle between Marketplace cards and grouped Linear list',
      run: () => toggleViewMode(),
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Theme: Light',
      sub: 'Switch appearance to light theme',
      run: () => applyTheme('light'),
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Theme: Dark',
      sub: 'Switch appearance to dark theme',
      run: () => applyTheme('dark'),
    },
    {
      type: 'action',
      section: 'Quick actions',
      label: 'Reset all filters',
      sub: 'Show every skill across all domains',
      run: () => resetAllFilters(),
    },
  ];

  for (const act of actions) {
    const matchText = `${act.label} ${act.sub}`.toLowerCase();
    if (!needle || matchText.includes(needle)) {
      items.push(act);
    }
  }

  return items;
}

function renderCmdkResults() {
  state.cmdkItems = buildCmdkItems(state.cmdkQuery);
  if (state.cmdkIndex >= state.cmdkItems.length) {
    state.cmdkIndex = 0;
  }

  const container = document.getElementById('cmdk-results');
  if (state.cmdkItems.length === 0) {
    container.innerHTML = '<div class="cmdk-section-label">No matching commands or skills</div>';
    return;
  }

  const html = [];
  let lastSection = '';
  state.cmdkItems.forEach((item, index) => {
    if (item.section !== lastSection) {
      lastSection = item.section;
      html.push(`<div class="cmdk-section-label">${escapeHtml(item.section)}</div>`);
    }
    const activeClass = index === state.cmdkIndex ? ' is-active' : '';
    const rightHtml = item.badge ? `<span class="pill">${escapeHtml(item.badge)}</span>` : '';
    html.push(`
      <button type="button" class="cmdk-item${activeClass}" data-cmdk-index="${index}" role="option">
        <span class="cmdk-item-left">
          <span class="skill-slug">${escapeHtml(item.label)}</span>
          <span class="cmdk-item-sub">${escapeHtml(item.sub)}</span>
        </span>
        ${rightHtml}
      </button>
    `);
  });

  container.innerHTML = html.join('');
  const activeEl = container.querySelector('.cmdk-item.is-active');
  if (activeEl) {
    activeEl.scrollIntoView({ block: 'nearest' });
  }
}

function openCmdk() {
  state.cmdkOpen = true;
  state.cmdkQuery = '';
  state.cmdkIndex = 0;
  const overlay = document.getElementById('cmdk-overlay');
  const input = document.getElementById('cmdk-input');
  overlay.hidden = false;
  input.value = '';
  renderCmdkResults();
  input.focus();
}

function closeCmdk() {
  state.cmdkOpen = false;
  const input = document.getElementById('cmdk-input');
  if (input && document.activeElement === input) {
    input.blur();
  }
  document.getElementById('cmdk-overlay').hidden = true;
}

function executeCmdkItem(index, copyInstead = false) {
  const item = state.cmdkItems[index];
  if (!item) {
    return;
  }
  closeCmdk();
  if (item.type === 'skill') {
    const skill = state.catalog.skills.find((s) => s.id === item.skillId);
    if (copyInstead && skill) {
      const payload = buildCopyPayload(skill, state.copyMode);
      copyTextToClipboard(payload, `Copied ${skill.installedName}`);
      return;
    }
    openDrawer(item.skillId);
    return;
  }
  if (item.run) {
    item.run();
  }
}

function setTargetRepo(repo) {
  state.targetRepo = repo;
  if (repo === 'all') {
    state.compatibleOnly = false;
  }
  writeStorage(STORAGE_KEYS.targetRepo, repo);
  renderAll();
}

function setViewMode(mode) {
  state.viewMode = mode;
  writeStorage(STORAGE_KEYS.viewMode, mode);
  renderAll();
}

function toggleViewMode() {
  const nextMode = state.viewMode === 'grid' ? 'list' : 'grid';
  setViewMode(nextMode);
}

function setCopyMode(mode) {
  state.copyMode = mode;
  writeStorage(STORAGE_KEYS.copyMode, mode);
  renderAll();
}

function setSearchScope(scope, shouldRender = true) {
  const nextScope = normalizeSearchScope(scope);
  state.searchScope = nextScope;
  writeStorage(STORAGE_KEYS.searchScope, nextScope);
  const searchInput = document.getElementById('search-input');
  if (searchInput && searchInput.value !== state.query) {
    clearPendingSearchTimer();
    state.query = searchInput.value;
    state.focusedIndex = -1;
  }
  if (shouldRender) {
    renderAll();
  }
}

function adoptGlobalSearchIntoView() {
  if (!isGlobalSearchActive()) {
    return;
  }
  state.preset = 'all';
  state.domain = null;
  state.maturity = 'all';
  state.baseOnly = false;
  state.compatibleOnly = false;
  state.personFilter = null;
  state.personRole = 'all';
  setSearchScope('view', false);
}

function clearGlobalSearchOnViewSwitch(enteringLeaderboard = false) {
  const leavingLeaderboard = isLeaderboardViewActive();
  clearPendingSearchTimer();
  const searchInput = document.getElementById('search-input');
  const hasLiveQuery = state.query.trim() !== '' || Boolean(searchInput?.value.trim());
  if ((leavingLeaderboard || enteringLeaderboard || state.searchScope === 'all') && hasLiveQuery) {
    state.query = '';
    if (searchInput) {
      searchInput.value = '';
    }
  } else if (searchInput && searchInput.value !== state.query) {
    state.query = searchInput.value;
  }
}

function flushSearchQuery(nextValue) {
  clearPendingSearchTimer();
  if (nextValue.trim() === '') {
    state.searchSortBy = 'relevance';
  }
  if (state.query === nextValue) {
    renderTopAndFilterControls();
    return;
  }
  state.query = nextValue;
  state.focusedIndex = -1;
  renderAll();
}

function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('is-open');
  document.getElementById('sidebar-backdrop').hidden = true;
}

function openMobileSidebar() {
  document.getElementById('sidebar').classList.add('is-open');
  document.getElementById('sidebar-backdrop').hidden = false;
}

function toggleSelection(skillId) {
  if (state.selectedIds.has(skillId)) {
    state.selectedIds.delete(skillId);
  } else {
    state.selectedIds.add(skillId);
  }
  renderCatalogResults();
  renderBundleBar();
}

function renderAll() {
  state.filteredSkills = computeFilteredSkills();
  if (state.focusedIndex >= state.filteredSkills.length) {
    state.focusedIndex = state.filteredSkills.length - 1;
  }
  renderSidebar();
  renderTopAndFilterControls();
  renderCatalogResults();
  renderBundleBar();
  syncUrlState();

  if (state.activeSkillId) {
    const skill =
      lookupSkillById(state.activeSkillId) ||
      state.catalog?.skills.find((s) => s.id === state.activeSkillId);
    if (skill) {
      const detail = state.detailCache.get(skill.id) || null;
      const scroll = document.getElementById('drawer-scroll');
      scroll.innerHTML = renderDrawerBody(skill, detail);
      attachAvatarFallbacks(scroll);
    }
  }
}

function isEditableElement(el) {
  if (!el) {
    return false;
  }
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function applyDrawerWidth(widthPx, options = {}) {
  const drawer = document.getElementById('inspector-drawer');
  const resizer = document.getElementById('drawer-resizer');
  if (!drawer || !resizer) {
    return;
  }
  const viewportWidth = window.innerWidth;
  const maxWidth = getDrawerMaxWidth(viewportWidth);
  const clamped = clampDrawerWidth(widthPx, viewportWidth);
  drawer.style.width = `${clamped}px`;
  resizer.setAttribute('aria-valuemin', String(DRAWER_WIDTH_MIN));
  resizer.setAttribute('aria-valuemax', String(maxWidth));
  resizer.setAttribute('aria-valuenow', String(clamped));
  state.drawerWidth = clamped;
  if (options.persist) {
    writeStorage(STORAGE_KEYS.drawerWidth, String(clamped));
  }
}

function syncDrawerResizerAria() {
  const drawer = document.getElementById('inspector-drawer');
  const resizer = document.getElementById('drawer-resizer');
  if (!drawer || !resizer) {
    return;
  }
  const maxWidth = getDrawerMaxWidth(window.innerWidth);
  const effectiveNow = Math.min(state.drawerWidth, maxWidth);
  resizer.setAttribute('aria-valuemin', String(DRAWER_WIDTH_MIN));
  resizer.setAttribute('aria-valuemax', String(maxWidth));
  resizer.setAttribute('aria-valuenow', String(effectiveNow));
}

function bindDrawerResizer() {
  const drawer = document.getElementById('inspector-drawer');
  const resizer = document.getElementById('drawer-resizer');
  if (!drawer || !resizer) {
    return;
  }

  drawer.style.width = `${state.drawerWidth}px`;
  syncDrawerResizerAria();

  let activePointerId = null;
  let startX = 0;
  let startWidth = state.drawerWidth;

  const onWindowPointerMove = (event) => {
    if (event.pointerId !== activePointerId) {
      return;
    }
    const delta = startX - event.clientX;
    const nextWidth = clampDrawerWidth(startWidth + delta, window.innerWidth);
    applyDrawerWidth(nextWidth);
  };

  const finishPointerResize = (event) => {
    if (event.pointerId !== activePointerId) {
      return;
    }
    const rectWidth = Math.round(drawer.getBoundingClientRect().width);
    let finalWidth = state.drawerWidth;
    if (rectWidth > 0) {
      finalWidth = rectWidth;
    }
    const pointerId = activePointerId;
    activePointerId = null;
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', finishPointerResize);
    window.removeEventListener('pointercancel', finishPointerResize);
    try {
      if (resizer.hasPointerCapture(pointerId)) {
        resizer.releasePointerCapture(pointerId);
      }
    } catch {
      // Synthetic pointer events have no active hardware pointer capture
    }
    drawer.classList.remove('is-resizing');
    document.body.classList.remove('is-resizing-drawer');
    applyDrawerWidth(finalWidth, { persist: true });
  };

  resizer.addEventListener('pointerdown', (event) => {
    if (activePointerId !== null) {
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    if (window.innerWidth <= DRAWER_MOBILE_BREAKPOINT) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    activePointerId = event.pointerId;
    startX = event.clientX;
    startWidth = Math.round(drawer.getBoundingClientRect().width);
    try {
      resizer.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events fall back to window listeners below
    }
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', finishPointerResize);
    window.addEventListener('pointercancel', finishPointerResize);
    drawer.classList.add('is-resizing');
    document.body.classList.add('is-resizing-drawer');
  });

  resizer.addEventListener('lostpointercapture', finishPointerResize);

  resizer.addEventListener('click', (event) => {
    event.stopPropagation();
  });

  resizer.addEventListener('dblclick', (event) => {
    event.preventDefault();
    event.stopPropagation();
    applyDrawerWidth(DRAWER_WIDTH_DEFAULT, { persist: true });
  });

  resizer.addEventListener('keydown', (event) => {
    if (window.innerWidth <= DRAWER_MOBILE_BREAKPOINT) {
      return;
    }
    const currentRendered = Math.round(drawer.getBoundingClientRect().width);
    let currentBase = state.drawerWidth;
    if (currentRendered > 0) {
      currentBase = currentRendered;
    }
    const step = event.shiftKey ? DRAWER_KEY_LARGE_STEP : DRAWER_KEY_STEP;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      applyDrawerWidth(currentBase + step, { persist: true });
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      applyDrawerWidth(currentBase - step, { persist: true });
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      applyDrawerWidth(DRAWER_WIDTH_MIN, { persist: true });
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      applyDrawerWidth(getDrawerMaxWidth(window.innerWidth), { persist: true });
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      applyDrawerWidth(DRAWER_WIDTH_DEFAULT, { persist: true });
    }
  });

  window.addEventListener('resize', () => {
    syncDrawerResizerAria();
  });
}

function bindEvents() {
  applyTheme(state.themePref);
  bindDrawerResizer();

  const mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
  mediaQuery.addEventListener('change', () => {
    if (state.themePref === 'system') {
      applyTheme('system');
    }
  });

  document.getElementById('brand-reset').addEventListener('click', (event) => {
    event.preventDefault();
    resetAllFilters();
  });

  document.getElementById('open-cmdk-sidebar').addEventListener('click', () => openCmdk());
  document.getElementById('mobile-menu-btn').addEventListener('click', () => openMobileSidebar());
  document.getElementById('sidebar-backdrop').addEventListener('click', () => closeMobileSidebar());

  document.getElementById('target-repo-select').addEventListener('change', (event) => {
    setTargetRepo(event.target.value);
  });

  document.getElementById('sort-select').addEventListener('change', (event) => {
    const nextSort = event.target.value;
    if (hasActiveQuery()) {
      state.searchSortBy = nextSort;
      if (nextSort !== 'relevance') {
        state.browseSortBy = nextSort;
      }
    } else {
      state.browseSortBy = nextSort;
    }
    renderAll();
  });

  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const searchKbd = document.getElementById('search-kbd');
  searchInput.value = state.query;
  searchInput.addEventListener('input', () => {
    const rawValue = searchInput.value;
    const hasValue = rawValue.length > 0;
    searchClear.hidden = !hasValue;
    searchKbd.hidden = hasValue;

    if (rawValue === '') {
      flushSearchQuery('');
      return;
    }

    clearPendingSearchTimer();
    searchDebounceTimer = window.setTimeout(() => {
      searchDebounceTimer = null;
      flushSearchQuery(searchInput.value);
    }, SEARCH_DEBOUNCE_MS);
  });
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      flushSearchQuery(searchInput.value);
    }
  });

  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    flushSearchQuery('');
    searchInput.focus();
  });

  document.getElementById('empty-search-all-btn').addEventListener('click', () => {
    setSearchScope('all');
  });

  document.getElementById('toggle-base-only').addEventListener('click', () => {
    adoptGlobalSearchIntoView();
    state.baseOnly = !state.baseOnly;
    renderAll();
  });

  document.getElementById('toggle-compatible-only').addEventListener('click', () => {
    adoptGlobalSearchIntoView();
    state.compatibleOnly = !state.compatibleOnly;
    renderAll();
  });

  document.getElementById('person-filter-chip').addEventListener('click', () => {
    state.personFilter = null;
    state.personRole = 'all';
    renderAll();
  });

  document.getElementById('reset-filters-btn').addEventListener('click', () => resetAllFilters());
  document.getElementById('empty-reset-btn').addEventListener('click', () => resetAllFilters());

  document.getElementById('copy-domain-cmd').addEventListener('click', (event) => {
    if (!state.domain || !state.catalog) {
      return;
    }
    const domainEntry = state.catalog.domains.find((d) => d.id === state.domain);
    if (!domainEntry) {
      return;
    }
    const cmd = buildDomainCommand(domainEntry);
    copyTextToClipboard(cmd, `Copied ${domainEntry.id} domain install`, event.currentTarget);
  });

  document.getElementById('drawer-backdrop').addEventListener('click', () => closeDrawer());
  document.getElementById('drawer-close-btn').addEventListener('click', () => closeDrawer());
  document.getElementById('drawer-prev-btn').addEventListener('click', () => stepSkillFocus(-1));
  document.getElementById('drawer-next-btn').addEventListener('click', () => stepSkillFocus(1));
  document.getElementById('drawer-share-btn').addEventListener('click', (event) => {
    copyTextToClipboard(window.location.href, 'Copied direct link to skill', event.currentTarget);
  });

  document.getElementById('bundle-copy-cli').addEventListener('click', (event) => {
    const selected = state.catalog.skills.filter((s) => state.selectedIds.has(s.id));
    if (selected.length === 0) {
      return;
    }
    const countLabel = selected.length === 1 ? '1 skill' : `${selected.length} skills`;
    copyTextToClipboard(
      buildCliCommand(selected, state.targetRepo),
      `Copied CLI command (${countLabel})`,
      event.currentTarget,
    );
  });

  document.getElementById('bundle-copy-prompt').addEventListener('click', (event) => {
    const selected = state.catalog.skills.filter((s) => state.selectedIds.has(s.id));
    if (selected.length === 0) {
      return;
    }
    const countLabel = selected.length === 1 ? '1 skill' : `${selected.length} skills`;
    copyTextToClipboard(
      buildAgentPrompt(selected, state.targetRepo),
      `Copied Agent prompt (${countLabel})`,
      event.currentTarget,
    );
  });

  document.getElementById('bundle-clear').addEventListener('click', () => {
    state.selectedIds.clear();
    renderCatalogResults();
    renderBundleBar();
  });

  const cmdkOverlay = document.getElementById('cmdk-overlay');
  const cmdkInput = document.getElementById('cmdk-input');
  cmdkOverlay.addEventListener('click', (event) => {
    if (event.target === cmdkOverlay) {
      closeCmdk();
    }
  });
  cmdkInput.addEventListener('input', () => {
    state.cmdkQuery = cmdkInput.value;
    state.cmdkIndex = 0;
    renderCmdkResults();
  });
  cmdkInput.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (state.cmdkItems.length > 0) {
        state.cmdkIndex = (state.cmdkIndex + 1) % state.cmdkItems.length;
        renderCmdkResults();
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (state.cmdkItems.length > 0) {
        state.cmdkIndex = (state.cmdkIndex - 1 + state.cmdkItems.length) % state.cmdkItems.length;
        renderCmdkResults();
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      executeCmdkItem(state.cmdkIndex, event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeCmdk();
    }
  });

  document.addEventListener('click', (event) => {
    const target = event.target.closest('button, a, [data-skill-card]');
    if (!target) {
      if (!state.activeSkillId && state.focusedIndex !== -1 && !event.target.closest('#inspector-drawer')) {
        clearCardFocus();
      }
      return;
    }

    const scopeBtn = event.target.closest('button[data-search-scope]');
    if (scopeBtn) {
      setSearchScope(scopeBtn.dataset.searchScope);
      return;
    }

    const themeBtn = event.target.closest('button[data-theme-pref]');
    if (themeBtn) {
      applyTheme(themeBtn.dataset.themePref);
      return;
    }

    const copyModeBtn = event.target.closest('button[data-copy-mode]');
    if (copyModeBtn) {
      setCopyMode(copyModeBtn.dataset.copyMode);
      return;
    }

    const viewModeBtn = event.target.closest('button[data-view-mode]');
    if (viewModeBtn) {
      setViewMode(viewModeBtn.dataset.viewMode);
      return;
    }

    const maturityBtn = event.target.closest('button[data-maturity]');
    if (maturityBtn) {
      adoptGlobalSearchIntoView();
      state.maturity = maturityBtn.dataset.maturity;
      renderAll();
      return;
    }

    const presetBtn = event.target.closest('button[data-preset]');
    if (presetBtn) {
      const nextPreset = presetBtn.dataset.preset;
      clearGlobalSearchOnViewSwitch(nextPreset === 'leaderboard');
      state.preset = nextPreset;
      state.domain = null;
      state.focusedIndex = -1;
      closeMobileSidebar();
      renderAll();
      return;
    }

    const domainBtn = event.target.closest('button[data-domain]');
    if (domainBtn) {
      const wasGlobalSearch = isGlobalSearchActive();
      clearGlobalSearchOnViewSwitch();
      const nextDomain = domainBtn.dataset.domain;
      if (!wasGlobalSearch && state.domain === nextDomain) {
        state.domain = null;
        state.preset = 'all';
      } else {
        state.domain = nextDomain;
        state.preset = 'domain';
      }
      state.focusedIndex = -1;
      closeMobileSidebar();
      renderAll();
      return;
    }

    const selectDomainBtn = event.target.closest('button[data-select-domain]');
    if (selectDomainBtn) {
      clearGlobalSearchOnViewSwitch();
      state.domain = selectDomainBtn.dataset.selectDomain;
      state.preset = 'domain';
      renderAll();
      return;
    }

    const lbLensBtn = event.target.closest('button[data-lb-lens]');
    if (lbLensBtn) {
      const nextLens = lbLensBtn.dataset.lbLens;
      if (nextLens === 'both' || nextLens === 'owners' || nextLens === 'maintainers') {
        state.lbLens = nextLens;
        renderAll();
      }
      return;
    }

    const lbExpandBtn = event.target.closest('button[data-lb-expand]');
    if (lbExpandBtn) {
      const role = lbExpandBtn.dataset.lbExpand;
      if (role === 'owner') {
        state.expandedLbOwners = !state.expandedLbOwners;
      } else if (role === 'maintainer') {
        state.expandedLbMaintainers = !state.expandedLbMaintainers;
      }
      renderCatalogResults();
      return;
    }

    const lbClearSearchBtn = event.target.closest('button[data-lb-clear-search]');
    if (lbClearSearchBtn) {
      clearSearchInputValue();
      renderAll();
      document.getElementById('search-input')?.focus();
      return;
    }

    const lbPersonBtn = event.target.closest('button[data-lb-person]');
    if (lbPersonBtn) {
      const filterVal = lbPersonBtn.dataset.lbPerson;
      const role = lbPersonBtn.dataset.lbRole || 'all';
      const domain = lbPersonBtn.dataset.lbDomain || null;
      drillIntoContributor(filterVal, role, domain);
      return;
    }

    const personRoleBtn = event.target.closest('button[data-person-role]');
    if (personRoleBtn) {
      const nextRole = personRoleBtn.dataset.personRole;
      if (nextRole === 'all' || nextRole === 'owner' || nextRole === 'maintainer') {
        state.personRole = nextRole;
        state.focusedIndex = -1;
        renderAll();
      }
      return;
    }

    const personDomainBtn = event.target.closest('button[data-person-domain]');
    if (personDomainBtn) {
      const clickedDomain = personDomainBtn.dataset.personDomain;
      if (clickedDomain) {
        if (state.domain === clickedDomain) {
          state.domain = null;
          state.preset = 'all';
        } else {
          state.domain = clickedDomain;
          state.preset = 'domain';
        }
        state.focusedIndex = -1;
        renderAll();
      }
      return;
    }

    const openLbBtn = event.target.closest('button[data-open-leaderboard]');
    if (openLbBtn) {
      clearSearchInputValue();
      state.domain = null;
      state.preset = 'leaderboard';
      state.focusedIndex = -1;
      renderAll();
      return;
    }

    const clearPersonBtn = event.target.closest('button[data-clear-person-filter]');
    if (clearPersonBtn) {
      state.personFilter = null;
      state.personRole = 'all';
      state.focusedIndex = -1;
      renderAll();
      return;
    }

    const groupToggleBtn = event.target.closest('button[data-toggle-group]');
    if (groupToggleBtn) {
      const dom = groupToggleBtn.dataset.toggleGroup;
      if (state.collapsedGroups.has(dom)) {
        state.collapsedGroups.delete(dom);
      } else {
        state.collapsedGroups.add(dom);
      }
      renderCatalogResults();
      return;
    }

    const selectBtn = event.target.closest('button[data-toggle-select]');
    if (selectBtn) {
      event.stopPropagation();
      toggleSelection(selectBtn.dataset.toggleSelect);
      return;
    }

    const personBtn = event.target.closest('button[data-person-filter]');
    if (personBtn) {
      event.stopPropagation();
      const val = personBtn.dataset.personFilter;
      if (val) {
        const clickedInsideDrawer = Boolean(personBtn.closest('#inspector-drawer'));
        if (clickedInsideDrawer && state.activeSkillId) {
          closeDrawer();
        }
        if (isLeaderboardViewActive()) {
          drillIntoContributor(val, 'all');
          return;
        }
        adoptGlobalSearchIntoView();
        const samePerson = normalizeContributorKey(state.personFilter) === normalizeContributorKey(val);
        if (samePerson && state.personRole === 'all') {
          state.personFilter = null;
          state.personRole = 'all';
        } else {
          state.personFilter = val;
          state.personRole = 'all';
        }
        renderAll();
      }
      return;
    }

    const copySkillBtn = event.target.closest('button[data-copy-skill]');
    if (copySkillBtn) {
      event.stopPropagation();
      const skillId = copySkillBtn.dataset.copySkill;
      const kind = copySkillBtn.dataset.copyKind || state.copyMode;
      const skill = state.catalog?.skills.find((s) => s.id === skillId);
      if (skill) {
        const payload = buildCopyPayload(skill, kind);
        let label = `Copied CLI for ${skill.installedName}`;
        if (kind === 'prompt') {
          label = `Copied prompt for ${skill.installedName}`;
        }
        copyTextToClipboard(payload, label, copySkillBtn);
      }
      return;
    }

    const openSkillBtn = event.target.closest('button[data-open-skill]');
    if (openSkillBtn) {
      event.stopPropagation();
      const targetId = openSkillBtn.dataset.openSkill;
      if (targetId) {
        openDrawer(targetId);
      }
      return;
    }

    const graphLaneBtn = event.target.closest('button[data-toggle-graph-lane]');
    if (graphLaneBtn) {
      event.stopPropagation();
      const laneKey = graphLaneBtn.dataset.toggleGraphLane;
      if (laneKey) {
        if (state.expandedGraphLanes.has(laneKey)) {
          state.expandedGraphLanes.delete(laneKey);
        } else {
          state.expandedGraphLanes.add(laneKey);
        }
        renderOpenDrawerOnly();
      }
      return;
    }

    const historyToggleBtn = event.target.closest('button[data-toggle-history]');
    if (historyToggleBtn) {
      event.stopPropagation();
      const skillId = historyToggleBtn.dataset.toggleHistory;
      const fromKeyboard = event.detail === 0;
      if (skillId) {
        if (state.expandedHistorySkills.has(skillId)) {
          state.expandedHistorySkills.delete(skillId);
        } else {
          state.expandedHistorySkills.add(skillId);
        }
        renderOpenDrawerOnly();
        if (fromKeyboard) {
          document.querySelector('#drawer-scroll button[data-toggle-history]')?.focus({ preventScroll: true });
        }
      }
      return;
    }

    const fullHistoryBtn = event.target.closest('button[data-toggle-full-history]');
    if (fullHistoryBtn) {
      event.stopPropagation();
      const skillId = fullHistoryBtn.dataset.toggleFullHistory;
      const fromKeyboard = event.detail === 0;
      if (skillId) {
        if (state.expandedFullHistorySkills.has(skillId)) {
          state.expandedFullHistorySkills.delete(skillId);
        } else {
          state.expandedFullHistorySkills.add(skillId);
        }
        renderOpenDrawerOnly();
        if (fromKeyboard) {
          document.querySelector('#drawer-scroll button[data-toggle-full-history]')?.focus({ preventScroll: true });
        }
      }
      return;
    }

    const installTabBtn = event.target.closest('button[data-install-tab]');
    if (installTabBtn) {
      state.activeInstallTab = installTabBtn.dataset.installTab;
      renderAll();
      return;
    }

    const docTabBtn = event.target.closest('button[data-doc-tab]');
    if (docTabBtn) {
      state.activeDocTab = docTabBtn.dataset.docTab;
      renderAll();
      return;
    }

    const drawerCopyBtn = event.target.closest('button[data-copy-drawer-cmd]');
    if (drawerCopyBtn) {
      const skill = state.catalog?.skills.find((s) => s.id === state.activeSkillId);
      if (skill) {
        const cmd = getInstallCommandForTab(skill, state.activeInstallTab);
        copyTextToClipboard(cmd, `Copied ${skill.installedName}`, drawerCopyBtn);
      }
      return;
    }

    const mdCopyBtn = event.target.closest('button[data-copy-encoded]');
    if (mdCopyBtn) {
      const decoded = decodeURIComponent(mdCopyBtn.dataset.copyEncoded || '');
      copyTextToClipboard(decoded, 'Copied code snippet', mdCopyBtn);
      return;
    }

    const cmdkItemBtn = event.target.closest('button[data-cmdk-index]');
    if (cmdkItemBtn) {
      executeCmdkItem(Number(cmdkItemBtn.dataset.cmdkIndex), event.shiftKey);
      return;
    }

    const card = event.target.closest('[data-skill-card]');
    if (card && !event.target.closest('a, button')) {
      openDrawer(card.dataset.skillCard);
    }
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (state.cmdkOpen) {
        closeCmdk();
      } else {
        openCmdk();
      }
      return;
    }

    if (state.cmdkOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCmdk();
      }
      return;
    }

    if (event.key === 'Escape') {
      const sidebarOpen = document.getElementById('sidebar').classList.contains('is-open');
      if (sidebarOpen) {
        closeMobileSidebar();
        return;
      }
      if (state.activeSkillId) {
        closeDrawer();
        return;
      }
      if (document.activeElement === searchInput) {
        if (searchInput.value || state.query) {
          searchInput.value = '';
          flushSearchQuery('');
        } else {
          searchInput.blur();
        }
        return;
      }
      if (state.focusedIndex !== -1) {
        clearCardFocus();
      }
      return;
    }

    if (isEditableElement(event.target) || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    const lowerKey = event.key.toLowerCase();
    const onLeaderboard = isLeaderboardViewActive();
    const onInteractiveControl =
      event.target instanceof HTMLElement && Boolean(event.target.closest('button, a'));
    let moveDir;
    if (!event.shiftKey && !onLeaderboard) {
      moveDir = WASD_DIRECTIONS[lowerKey];
    }

    if (event.key === '/') {
      event.preventDefault();
      setShortcutKeyPressed('/', true);
      searchInput.focus();
      searchInput.select();
    } else if (!event.shiftKey && lowerKey === 'k') {
      event.preventDefault();
      setShortcutKeyPressed('k', true);
      openCmdk();
    } else if (moveDir) {
      event.preventDefault();
      setShortcutKeyPressed(lowerKey, true);
      moveSkillFocus(moveDir);
    } else if (event.key === 'Enter' && !onLeaderboard && !onInteractiveControl) {
      const focused = state.filteredSkills[state.focusedIndex];
      if (focused) {
        event.preventDefault();
        setShortcutKeyPressed('enter', true);
        openDrawer(focused.id);
      }
    } else if (!event.shiftKey && lowerKey === 'c') {
      let activeSkill = null;
      if (!onLeaderboard) {
        activeSkill = state.filteredSkills[state.focusedIndex];
      }
      if (state.activeSkillId) {
        activeSkill = state.catalog?.skills.find((s) => s.id === state.activeSkillId);
      }
      if (activeSkill) {
        event.preventDefault();
        setShortcutKeyPressed('c', true);
        const payload = buildCopyPayload(activeSkill, state.copyMode);
        copyTextToClipboard(payload, `Copied ${activeSkill.installedName}`);
      }
    } else if (!event.shiftKey && lowerKey === 'x' && !onLeaderboard) {
      const focused = state.filteredSkills[state.focusedIndex];
      if (focused) {
        event.preventDefault();
        toggleSelection(focused.id);
      }
    } else if (!event.shiftKey && lowerKey === 'v' && !onLeaderboard) {
      event.preventDefault();
      toggleViewMode();
    }
  });

  document.addEventListener('keyup', (event) => {
    const key = event.key === '/' ? '/' : event.key.toLowerCase();
    setShortcutKeyPressed(key, false);
  });

  window.addEventListener('blur', () => {
    clearShortcutPressedKeys();
  });
}

async function boot() {
  parseInitialUrlState();
  bindEvents();

  try {
    const response = await fetch('./catalog.json');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    state.catalog = await response.json();
    state.leaderboard = buildLeaderboard(state.catalog.skills);
    const skillIndex = Object.create(null);
    for (const skill of state.catalog.skills) {
      skillIndex[skill.id] = skill;
    }
    state.skillById = skillIndex;

    document.getElementById('pkg-version').textContent = `v${state.catalog.packageVersion}`;
    if (state.catalog.repositoryUrl) {
      document.getElementById('repo-github-link').href = state.catalog.repositoryUrl;
      document.getElementById('repo-contribute-link').href = `${state.catalog.repositoryUrl}/blob/main/CONTRIBUTING.md`;
    }

    const initialSkill = lookupSkillById(state.activeSkillId);
    state.activeSkillId = initialSkill ? initialSkill.id : null;
    renderAll();
    if (initialSkill) {
      await openDrawer(initialSkill.id);
    }
  } catch (error) {
    const loadingEl = document.getElementById('loading-state');
    loadingEl.hidden = false;
    const msg = error instanceof Error ? error.message : String(error);
    loadingEl.innerHTML = `<div class="empty-state"><h2 class="empty-title">Failed to load catalog</h2><p class="empty-desc">${escapeHtml(msg)}</p></div>`;
  }
}

boot();
