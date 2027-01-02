#!/usr/bin/env node
// Post-processes acceptance-cli `list` and `render` output to downgrade URL-only refresh/reload
// claims from `proven` to `weak` when they lack either a network request counted after a marker
// node or a screen assertion. Never upgrades verdicts.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REFRESH_CLAIM_RE =
  /\b(?:refresh(?:es|ed|ing)?|reload(?:s|ed|ing)?|refetch(?:es|ed|ing)?|re-?fetch(?:es|ed|ing)?|stale[- ]?time|pull[- ]to[- ]refresh)\b/iu;

const NETWORK_ACTIONS = new Set([
  'app.network_capture',
  'network.capture',
  'network_capture',
  'app.network',
  'network.requests',
]);

const SCREEN_ACTIONS = new Set([
  'ui.wait_for',
  'ui.locators',
  'ui.screen',
  'ui.visible',
]);

const MARKER_ACTIONS = new Set([
  'wait',
  'app.hud',
  'ui.wait_for',
  'ui.press',
  'ui.swipe',
  'ui.scroll',
  'ui.key_press',
  'ui.set_input',
  'ui.long_press',
  'ui.drag',
  'app.lifecycle',
]);

const WEAK_NOTE =
  'URL-only refresh assertion is weak: refresh/reload claims require a network request counted after a marker node plus a screen assertion.';

const readJson = (filePath) => {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
};

const entryId = (entry) => String(entry?.nodeId ?? entry?.id ?? '');
const scopeOf = (id) => id.slice(0, id.lastIndexOf('/') + 1);

const resolveAttemptDir = (taskDir) => {
  const pointer = readJson(path.join(taskDir, 'artifacts', 'latest-valid-recipe-run.json'));
  const rel = pointer?.relativeArtifactRoot;
  if (typeof rel !== 'string' || !rel.trim()) return null;
  const dir = path.join(taskDir, 'artifacts', rel);
  return existsSync(dir) ? dir : null;
};

const loadAttemptData = (taskDir, retainedFrom) => {
  const baseDir = resolveAttemptDir(taskDir);
  if (!baseDir) return null;
  const packageDir = retainedFrom
    ? path.join(baseDir, 'comparison-dependencies', retainedFrom)
    : baseDir;
  const traceRaw = readJson(path.join(packageDir, 'trace.json'));
  const entries = Array.isArray(traceRaw) ? traceRaw : traceRaw?.entries;
  if (!Array.isArray(entries)) return null;
  const recipe = readJson(path.join(packageDir, 'recipe.json'));
  const nodes = recipe?.workflow?.nodes ?? {};
  return { entries, nodes };
};

const findNode = (nodes, id) => {
  if (!id || !nodes || typeof nodes !== 'object') return null;
  if (nodes[id]) return nodes[id];
  const leaf = id.split('/').at(-1);
  return leaf && nodes[leaf] ? nodes[leaf] : null;
};

const traceSourceChain = (entries, nodes, index) => {
  let cursor = index;
  const seen = new Set();
  while (cursor >= 0 && !seen.has(cursor) && ['assert_output', 'state_read'].includes(entries[cursor]?.action)) {
    seen.add(cursor);
    const id = entryId(entries[cursor]);
    const node = findNode(nodes, id);
    const rawSource = String(entries[cursor]?.output?.source ?? node?.source ?? node?.node ?? '');
    if (!rawSource) break;
    const scoped = scopeOf(id) + rawSource;
    const prior = entries.slice(0, cursor).findLastIndex((item) => {
      const pid = entryId(item);
      return pid === scoped || pid === rawSource;
    });
    if (prior < 0) break;
    cursor = prior;
  }
  return cursor;
};

const isNetworkAssertion = (entries, nodes, index) => {
  const entry = entries[index];
  if (!entry) return false;
  const node = findNode(nodes, entryId(entry));
  if (entry.action === 'assert_output') {
    const srcIdx = traceSourceChain(entries, nodes, index);
    const srcAction = String(entries[srcIdx]?.action ?? '');
    if (NETWORK_ACTIONS.has(srcAction) || /network/iu.test(srcAction)) return true;
  }
  if (entry.action === 'assert_json' || entry.action === 'assert_file') {
    const filePath = String(node?.path ?? entry.output?.path ?? '');
    if (/(?:^|\/)network(?:\/|[-_.])/iu.test(filePath)) return true;
  }
  const serialized = JSON.stringify(node?.assert ?? node ?? {});
  if (/(?:\/v\d+\/|\/feeds?\/|\/api\/|https?:\/\/)/iu.test(serialized) && !SCREEN_ACTIONS.has(entry.action)) {
    return true;
  }
  return false;
};

const isScreenAssertion = (entries, nodes, index) => {
  const entry = entries[index];
  if (!entry || entry.ok !== true) return false;
  if (SCREEN_ACTIONS.has(entry.action)) return true;
  if (entry.action === 'assert_output') {
    const srcIdx = traceSourceChain(entries, nodes, index);
    const srcAction = String(entries[srcIdx]?.action ?? '');
    if (SCREEN_ACTIONS.has(srcAction)) return true;
  }
  return false;
};

const captureIdOf = (node, entry) =>
  String(
    node?.capture_id ??
      node?.captureId ??
      node?.session_id ??
      node?.sessionId ??
      node?.id ??
      entry?.output?.captureId ??
      entry?.output?.capture_id ??
      entry?.output?.sessionId ??
      '',
  ).trim();

const captureModeOf = (node, entry) =>
  String(node?.mode ?? node?.command ?? entry?.output?.mode ?? '').trim().toLowerCase();

const findCaptureStartIndex = (entries, nodes, srcIdx) => {
  const srcEntry = entries[srcIdx];
  const srcNode = findNode(nodes, entryId(srcEntry));
  const mode = captureModeOf(srcNode, srcEntry);
  const srcAction = String(srcEntry?.action ?? '');
  const srcCapId = captureIdOf(srcNode, srcEntry);

  // If this node explicitly starts/resets a fresh capture window, its own index is the capture start.
  if (mode === 'start' || srcNode?.clear === true || srcNode?.reset === true) {
    return srcIdx;
  }

  // If this node stops/reads/flushes an earlier capture, match the start node by capture ID (or the
  // nearest prior start node of the same network action) so pre-marker requests are not miscounted.
  const isStopOrRead = ['stop', 'read', 'get', 'end', 'flush', 'snapshot', 'list', ''].includes(mode);
  if (isStopOrRead && (NETWORK_ACTIONS.has(srcAction) || /network/iu.test(srcAction))) {
    if (srcCapId) {
      const matched = entries.slice(0, srcIdx).findLastIndex((prior) => {
        const pNode = findNode(nodes, entryId(prior));
        const pMode = captureModeOf(pNode, prior);
        const pCapId = captureIdOf(pNode, prior);
        return (
          (NETWORK_ACTIONS.has(String(prior?.action ?? '')) || /network/iu.test(String(prior?.action ?? ''))) &&
          pCapId === srcCapId &&
          (pMode === 'start' || pMode === '' || pNode?.clear === true || pNode?.reset === true)
        );
      });
      if (matched >= 0) return matched;
    }
    const priorStart = entries.slice(0, srcIdx).findLastIndex((prior) => {
      const pNode = findNode(nodes, entryId(prior));
      const pMode = captureModeOf(pNode, prior);
      return (
        (NETWORK_ACTIONS.has(String(prior?.action ?? '')) || /network/iu.test(String(prior?.action ?? ''))) &&
        pMode === 'start'
      );
    });
    if (priorStart >= 0) return priorStart;
  }

  return srcIdx;
};

const hasPostMarkerNetworkCount = (entries, nodes, index) => {
  const entry = entries[index];
  const node = findNode(nodes, entryId(entry));
  const assertObj = node?.assert ?? node ?? {};
  const pathText = String(assertObj.path ?? node?.path ?? '');
  const op = String(assertObj.operator ?? node?.operator ?? '').toLowerCase();
  const value = assertObj.value ?? node?.value;
  const serialized = JSON.stringify(assertObj);

  // Explicit after-marker count/delta field asserted numerically (e.g. $.requestsAfterMarker, $.afterMarkerCount, $.delta).
  const hasAfterMarkerField =
    /(?:after[_-]?marker|since[_-]?marker|post[_-]?marker|after[_-]?refresh|count[_-]?after|new[_-]?requests|delta)/iu.test(
      pathText,
    ) ||
    /(?:after[_-]?marker|since[_-]?marker|post[_-]?marker|after[_-]?refresh|count[_-]?after|new[_-]?requests|delta)/iu.test(
      serialized,
    );
  const isPositiveCountAssertion =
    (['gt', '>'].includes(op) && typeof value === 'number' && value >= 0) ||
    (['gte', 'eq', '>='].includes(op) && typeof value === 'number' && value > 0);

  if (hasAfterMarkerField && isPositiveCountAssertion) {
    return true;
  }

  // Otherwise check whether the network capture itself STARTED/reset AFTER a marker node (matching
  // stop/read nodes back to their start node by capture ID) AND the assertion checks a positive count.
  const srcIdx = entry.action === 'assert_output' ? traceSourceChain(entries, nodes, index) : index;
  const srcEntry = entries[srcIdx];
  const srcNode = findNode(nodes, entryId(srcEntry));
  const srcId = entryId(srcEntry);
  const captureStartIdx = findCaptureStartIndex(entries, nodes, srcIdx);
  const captureStartNode = findNode(nodes, entryId(entries[captureStartIdx]));

  const captureStartedAfterMarker = entries.slice(0, captureStartIdx).some((prior) => {
    if (prior?.ok !== true) return false;
    const pid = entryId(prior);
    if (/(?:marker|baseline|initial|before[-_]?refresh|stale|trigger)/iu.test(pid)) return true;
    return MARKER_ACTIONS.has(prior.action) && !/^setup-/iu.test(pid);
  });

  const srcHasMarkerParam = Boolean(
    (srcNode &&
      (srcNode.after_marker ||
        srcNode.afterMarker ||
        srcNode.since_node ||
        srcNode.sinceNode ||
        srcNode.marker)) ||
      (captureStartNode &&
        captureStartIdx === srcIdx &&
        (captureStartNode.clear === true ||
          captureStartNode.reset === true ||
          /(?:after[-_]?marker|post[-_]?marker|refresh[-_]?window)/iu.test(srcId))),
  );

  const assertsCountField =
    /(?:count|length|total|size|matchedCount|requestsCount|totalRequests)/iu.test(pathText) &&
    isPositiveCountAssertion;

  return (captureStartedAfterMarker || srcHasMarkerParam) && assertsCountField;
};

const evaluateRowWeakness = (taskDir, row) => {
  if (!row || typeof row !== 'object') return null;
  if (row.verdict !== 'proven') return null;
  const claim = String(row.text ?? row.claim ?? '');
  if (!REFRESH_CLAIM_RE.test(claim)) return null;

  const attempt = loadAttemptData(taskDir, row.retainedFrom ?? null);
  if (!attempt) return null;
  const { entries, nodes } = attempt;

  let indices = Array.isArray(row.assertionIndices)
    ? row.assertionIndices.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < entries.length)
    : [];
  if (indices.length === 0 && Array.isArray(row.recipeNodes) && row.recipeNodes.length > 0) {
    indices = entries
      .map((entry, idx) => ({ id: entryId(entry), idx }))
      .filter(({ id }) => row.recipeNodes.some((node) => id === node || id.startsWith(`${node}/`)))
      .map(({ idx }) => idx);
  }
  if (indices.length === 0) return null;

  const networkIndices = indices.filter((idx) => isNetworkAssertion(entries, nodes, idx));
  if (networkIndices.length === 0) return null;

  const hasCountAfterMarker = networkIndices.some((idx) => hasPostMarkerNetworkCount(entries, nodes, idx));
  const hasScreen = indices.some((idx) => isScreenAssertion(entries, nodes, idx));

  if (!hasCountAfterMarker || !hasScreen) {
    return WEAK_NOTE;
  }
  return null;
};

export function applyRefreshRuleToList(taskDir, rows) {
  if (!Array.isArray(rows)) return { rows, downgradedIds: new Set() };
  const isCriteriaList =
    rows.length > 0 && rows.every((item) => item && typeof item === 'object' && typeof item.id === 'string' && 'verdict' in item);
  if (!isCriteriaList) return { rows, downgradedIds: new Set() };

  const downgradedIds = new Set();
  const updated = rows.map((row) => {
    const issue = evaluateRowWeakness(taskDir, row);
    if (!issue) return row;
    downgradedIds.add(row.id);
    return { ...row, verdict: 'weak', note: issue };
  });
  return { rows: updated, downgradedIds };
}

export function applyRefreshRuleToRender(taskDir, rendered) {
  const ledger = readJson(path.join(taskDir, 'artifacts', 'acceptance-status.json'));
  const criteria = Array.isArray(ledger?.criteria) ? ledger.criteria : null;
  if (!criteria) return rendered;
  const { downgradedIds } = applyRefreshRuleToList(taskDir, criteria);
  if (downgradedIds.size === 0) return rendered;

  const lines = rendered.split('\n').map((line) => {
    for (const id of downgradedIds) {
      const rowRe = new RegExp(`^(\\|\\s*${id.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*\\|.*)$`, 'u');
      if (rowRe.test(line)) {
        const updatedLine = line.replace(/\|\s*proven\s*\|/iu, '| weak |');
        return updatedLine.includes(WEAK_NOTE)
          ? updatedLine
          : updatedLine.replace(/\|\s*$/u, ` ${WEAK_NOTE} |`);
      }
    }
    const overallMatch = line.match(
      /^(Overall recipe coverage:\s*)(\d+)(\/\d+\s+ACs\s+PROVEN\b.*?weak:\s*)(\d+)(.*)$/iu,
    );
    if (overallMatch) {
      const [, prefix, provenStr, middle, weakStr, tail] = overallMatch;
      const nextProven = Math.max(0, Number(provenStr) - downgradedIds.size);
      const nextWeak = Number(weakStr) + downgradedIds.size;
      return `${prefix}${nextProven}${middle}${nextWeak}${tail}`;
    }
    return line;
  });
  return lines.join('\n');
}

const main = () => {
  const [command, taskDir] = process.argv.slice(2);
  const input = readFileSync(0, 'utf8');
  if (!command || !taskDir) {
    process.stdout.write(input);
    return;
  }
  if (command === 'list') {
    let parsed;
    try {
      parsed = JSON.parse(input);
    } catch {
      process.stdout.write(input);
      return;
    }
    const { rows, downgradedIds } = applyRefreshRuleToList(taskDir, parsed);
    if (downgradedIds.size === 0) {
      process.stdout.write(input);
      return;
    }
    process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
    return;
  }
  if (command === 'render') {
    process.stdout.write(applyRefreshRuleToRender(taskDir, input));
    return;
  }
  process.stdout.write(input);
};

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main();
}
