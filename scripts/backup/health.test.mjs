import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, parseArgs } from './health.mjs';

const up = { url: 'https://api.x/health', ok: true, status: 200 };
const report = (d1, backup) => ({ resources: [
  { id: 'd1', name: 'x-db', present: d1, fix: 'create the db' },
  { id: 'backup', name: 'x-backups', present: backup, fix: 'wrangler r2 bucket create x-backups' },
] });
const line = (r, id) => r.lines.find((l) => l.id === id);

test('parseArgs requires a label', () => {
  assert.deepEqual(parseArgs(['--label', 'budo']), { label: 'budo', json: false });
  assert.throws(() => parseArgs([]));
  assert.throws(() => parseArgs(['--label', 'Bad Label']));
});

test('healthy: database, bucket and API all pass', () => {
  const r = evaluate({ label: 'x', report: report(true, true), api: up });
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines.map((l) => l.status), ['pass', 'pass', 'pass']);
});

test('a missing bucket blocks, with the provisioning command as its fix', () => {
  const r = evaluate({ label: 'x', report: report(true, false), api: up });
  assert.equal(r.ok, false);
  assert.equal(line(r, 'backup').fix, 'make set-new-label LABEL=x PRODUCTION=1 ONLY=backup');
});

test('a missing database blocks; an API that is down only warns', () => {
  assert.equal(evaluate({ label: 'x', report: report(false, true), api: up }).ok, false);
  const down = evaluate({ label: 'x', report: report(true, true), api: { url: 'u', ok: false, status: 503 } });
  assert.deepEqual([down.ok, line(down, 'api').status], [true, 'warn']);
});

test('no report at all (no credentials) blocks and says so', () => {
  const r = evaluate({ label: 'x', report: null, api: up });
  assert.equal(r.ok, false);
  assert.match(line(r, 'd1').detail, /CF_API_TOKEN/);
});
