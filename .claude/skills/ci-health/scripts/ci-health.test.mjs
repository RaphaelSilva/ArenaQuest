import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, parseArgs, summarise } from './ci-health.mjs';

const run = (conclusion, createdAt) => ({ conclusion, createdAt, databaseId: 1, url: 'u' });

test('summarise: red streak, its start and the last green', () => {
  const s = summarise([run('failure', '2026-12-09'), run('cancelled', '2026-12-08'), run('failure', '2026-12-07'), run('success', '2026-11-05')]);
  assert.deepEqual([s.state, s.redStreak, s.redSince, s.lastGreen], ['red', 2, '2026-12-07', '2026-11-05']);
});

test('summarise: green latest, never green, and no decided run', () => {
  assert.equal(summarise([run('success', 'a'), run('failure', 'b')]).state, 'green');
  const never = summarise([run('failure', 'a'), run('failure', 'b')]);
  assert.deepEqual([never.redStreak, never.lastGreen], [2, null]);
  assert.equal(summarise([run('cancelled', 'a')]).state, 'never-run');
});

test('classify: the failures this repository has actually had', () => {
  assert.equal(classify('The database 6a2f could not be found [code: 7404]\nPreflight guard failed').id, 'd1-missing');
  assert.equal(classify('Error: r2 object get d1/production/manifest.json exited with status 1').id, 'backup-bucket');
  const t = classify('x\tnot ok 678 - db-reset-local is local-only\n');
  assert.deepEqual([t.id, t.detail], ['node-test', 'db-reset-local is local-only']);
  assert.equal(classify('returned no preview.urls[0] https URL').id, 'preview-urls');
  assert.equal(classify('Failed to download https://api.github.com/repos/oasdiff/oasdiff/releases/latest\nError: Failed to get oasdiff version.').id, 'oasdiff-install');
  assert.equal(classify('something nobody has seen'), null);
});

test('parseArgs: defaults and refusals', () => {
  assert.deepEqual(parseArgs([]), { branch: 'main', limit: 30, json: false });
  assert.deepEqual(parseArgs(['--branch', 'x', '--limit', '5', '--json']), { branch: 'x', limit: 5, json: true });
  assert.throws(() => parseArgs(['--nope']));
  assert.throws(() => parseArgs(['--limit', '0']));
});
