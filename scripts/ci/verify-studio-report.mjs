import { readFileSync } from 'node:fs';

const [, , file, mode] = process.argv;
const required = {
  demo: [
    'Studio opens the exact clue from a signed-out demo',
    'Studio closes DM discovery surfaces in Player View',
  ],
  live: [
    'signed-out Studio demo opens and reloads beside its static map',
    'Studio authors and reloads a session through real persistence',
    'Studio toolkit persists compendium items with a holder, inbox notes, and object pins',
    'Studio publishes linked map, handout and encounter and runs their real VTT actions',
  ],
};
function specs(suite) {
  return [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specs)];
}
const report = JSON.parse(readFileSync(file, 'utf8'));
if (
  !Object.hasOwn(required, mode) ||
  report.errors?.length ||
  report.stats?.unexpected ||
  report.stats?.flaky
)
  throw new Error('Invalid or unsuccessful Studio report');
const cases = specs(report);
for (const name of required[mode]) {
  const matches = cases.filter((spec) => spec.title === name);
  const tests = matches.flatMap((spec) => spec.tests);
  if (
    matches.length !== 1 ||
    tests.length !== 1 ||
    tests[0].results.length !== 1 ||
    tests[0].results[0].status !== 'passed'
  )
    throw new Error('Missing or unsuccessful Studio journey: ' + name);
}
