import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
const directory = mkdtempSync(join(tmpdir(), 'studio-report-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));
function check(specs, overrides = {}, mode = 'demo') {
  const path = join(directory, 'report.json');
  writeFileSync(
    path,
    JSON.stringify({ suites: [{ suites: [{ specs }] }], ...overrides }),
  );
  return spawnSync(process.execPath, [
    'scripts/ci/verify-studio-report.mjs',
    path,
    mode,
  ]).status;
}
const result = (title, ...statuses) => ({
  title,
  tests: [{ results: statuses.map((status) => ({ status })) }],
});
const title = 'Studio opens the exact clue from a signed-out demo';
const preview = result(
  'Studio closes DM discovery surfaces in Player View',
  'passed',
);
const clue = result(title, 'passed');
it('requires the deployed demo route alongside live authoring and delivery', () => {
  const live = [
    'Studio authors and reloads a session through real persistence',
    'Studio toolkit persists compendium items with a holder, inbox notes, and object pins',
    'Studio publishes linked map, handout and encounter and runs their real VTT actions',
  ].map((name) => result(name, 'passed'));
  const route =
    'signed-out Studio demo opens and reloads beside its static map';
  expect(check(live, {}, 'live')).toBe(1);
  expect(check([...live, result(route, 'skipped')], {}, 'live')).toBe(1);
  expect(check([...live, result(route, 'passed')], {}, 'live')).toBe(0);
});
it('requires a clean, complete report for the requested suite', () => {
  expect(check([preview, clue])).toBe(0);
  expect(check([preview, clue], {}, 'live')).toBe(1);
  expect(check([preview, clue], { errors: [{ message: 'teardown' }] })).toBe(1);
  expect(check([preview, clue], { stats: { unexpected: 1 } })).toBe(1);
  expect(check([preview])).toBe(1);
  expect(check([preview, clue, clue])).toBe(1);
});
it.each(['skipped', 'failed', 'timedOut', 'interrupted'])(
  'rejects %s and retried journeys',
  (status) => {
    expect(check([preview, result(title, status)])).toBe(1);
    expect(check([preview, result(title, status, 'passed')])).toBe(1);
  },
);
