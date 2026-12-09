import assert from 'node:assert/strict';
import test from 'node:test';
import { ciCheck, envOf, gitChecks, infraChecks, parseArgs, verdict } from './preflight.mjs';

const git = (over) => ({ dirty: false, branch: 'feature/m1/candidate', head: 'a'.repeat(40), originMain: 'b'.repeat(40), unpushed: 0, ...over });
const status = (checks, id) => checks.find((c) => c.id === id)?.status;

test('parseArgs requires a label and a known target', () => {
  assert.deepEqual(parseArgs(['--label', 'budo', '--target', 'preview']), { label: 'budo', target: 'preview', json: false });
  assert.throws(() => parseArgs(['--label', 'budo']));
  assert.throws(() => parseArgs(['--label', 'budo', '--target', 'local']));
  assert.equal(envOf('preview'), 'staging');
  assert.equal(envOf('production'), 'production');
});

test('git: production only from a clean main equal to origin/main', () => {
  assert.equal(status(gitChecks('production', git({})), 'git-ref'), 'fail');
  const head = 'c'.repeat(40);
  assert.equal(status(gitChecks('production', git({ branch: 'main', head, originMain: head })), 'git-ref'), 'pass');
  assert.equal(status(gitChecks('production', git({ dirty: true })), 'git-clean'), 'fail');
});

test('git: a preview is never built from main; unpushed warns, no upstream fails', () => {
  assert.equal(status(gitChecks('preview', git({ branch: 'main' })), 'git-ref'), 'fail');
  assert.equal(status(gitChecks('preview', git({ unpushed: 2 })), 'git-ref'), 'warn');
  assert.equal(status(gitChecks('preview', git({ unpushed: null })), 'git-ref'), 'fail');
  assert.equal(status(gitChecks('staging', git({})), 'git-ref'), 'pass');
});

test('ci: red always blocks; missing or running blocks production only', () => {
  const done = (conclusion) => ({ status: 'completed', conclusion, url: 'u' });
  assert.equal(ciCheck('preview', [done('success')]).status, 'pass');
  assert.equal(ciCheck('preview', [done('failure')]).status, 'fail');
  assert.equal(ciCheck('preview', []).status, 'warn');
  assert.equal(ciCheck('production', []).status, 'fail');
  assert.equal(ciCheck('production', [{ status: 'in_progress', conclusion: '' }]).status, 'fail');
});

test('infra: a missing resource or Worker secret blocks; preview base-config secrets only warn', () => {
  const report = {
    resources: [{ id: 'd1', kind: 'd1', name: 'x-db', present: false, fix: 'create it' }, { id: 'kv', kind: 'kv', name: 'x-kv', present: false, fix: null }],
    secrets: [{ name: 'JWT_SECRET', scope: 'worker', present: false }, { name: 'R2_ACCESS_KEY_ID', scope: 'preview', present: false }],
  };
  const checks = infraChecks(report, { kvIdInProfile: true });
  assert.equal(status(checks, 'infra-d1'), 'fail');
  assert.equal(status(checks, 'infra-kv'), 'warn');
  assert.equal(status(checks, 'secrets-worker'), 'fail');
  assert.equal(status(checks, 'secrets-preview'), 'warn');
  assert.equal(verdict(checks), 'NO-GO');
  const clean = infraChecks({ resources: [{ id: 'd1', kind: 'd1', name: 'x', present: true }], secrets: [] });
  assert.deepEqual([clean.length, clean[0].status, verdict(clean)], [1, 'pass', 'GO']);
});
