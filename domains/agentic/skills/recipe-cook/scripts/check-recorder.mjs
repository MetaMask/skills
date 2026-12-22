#!/usr/bin/env node
// Says before any build whether this machine can record recipe video. With --record-video and no
// working recorder, a run fails before its first step. This is a notice, never a stop: exit 0.
import { spawnSync } from 'node:child_process';

// The harness selects its recorder the same way.
const binary = process.env.CAPTURE_HELPER_PATH || 'capture-helper';
const result = spawnSync(binary, ['doctor', '--json'], { encoding: 'utf8', timeout: 15_000 });

let report;
try {
  report = JSON.parse(result.stdout);
} catch {
  report = undefined;
}
const failing = (report?.checks ?? []).filter((check) => check.required === true && check.ok === false);

if (report?.ok === true && failing.length === 0) {
  console.log('RECORDER: ready');
} else {
  const missing = result.error?.code === 'ENOENT';
  const names = failing.map((check) => check.name ?? check.id).filter(Boolean).join(', ');
  console.log(
    [
      `NO RECORDER: ${missing ? `${binary} is not installed` : `${binary} doctor failed${names ? ` (${names})` : ''}`}. Continue without video:`,
      '- leave out --record-video, or the run fails before its first step;',
      '- declare `proofMode: "state"` for each AC, on a live assertion, and keep the harness `ui.screenshot` captures as supporting evidence;',
      '- repeat this notice in the final report.',
      missing
        ? 'For video next time, the engineer installs it with: npm install -g @farmslot/capture-helper'
        : 'For video next time, the engineer fixes it with: capture-helper doctor --open-permissions',
    ].join('\n'),
  );
}
