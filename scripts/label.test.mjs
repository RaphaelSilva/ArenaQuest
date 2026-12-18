/**
 * Unit tests for scripts/label.mjs — pure logic only.
 * No network, no real `wrangler`, no real file mutation (scaffold runs
 * against an in-memory text + a temp copy). Run with: node --test scripts/
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  stripJsonc,
  parseJsonc,
  deriveExpected,
  buildResolved,
  checkPresence,
  checkCoherence,
  checkPolicy,
  siteOf,
  checkCookieSite,
  requiredWhenActive,
  mapExitCode,
  formatChecklist,
  scaffoldWranglerText,
  deriveCorsRules,
  renderCorsFile,
  workersDevHost,
  kvNamespaceName,
  derivePreviewsBlock,
  setPreviewsBlockText,
  checkPreviewsBlock,
  diffPaths,
  validateProfile,
  backupBucketName,
  backupPrefix,
  backupObjectRoot,
  listNamesProvider,
  resolveEnvVars,
  externalConfirmations,
  provisioningCommands,
  defaultPaymentsKeyMode,
} from './label.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, 'fixtures');
const ROOT = dirname(HERE);

function loadFixture(name) {
  return parseJsonc(readFileSync(join(FIX, name), 'utf8'));
}
const profile = () => loadFixture('good-profile.jsonc');
const schema = () => parseJsonc(readFileSync(join(ROOT, 'config', 'deployment.schema.jsonc'), 'utf8'));

// ── JSONC parsing ──────────────────────────────────────────────────────────
test('stripJsonc removes comments and trailing commas, keeps string content', () => {
  const src = `{
    // line comment
    "a": "http://x/y", /* block */
    "b": "has // not a comment and /* nor this */",
    "c": [1, 2,],
  }`;
  const obj = JSON.parse(stripJsonc(src));
  assert.equal(obj.a, 'http://x/y');
  assert.equal(obj.b, 'has // not a comment and /* nor this */');
  assert.deepEqual(obj.c, [1, 2]);
});

test('parseJsonc parses a profile fixture', () => {
  const p = profile();
  assert.equal(p.label, 'acme');
  assert.equal(p.environments.staging.apiHost, 'api-acme-staging.acme.workers.dev');
});

// ── derivation ───────────────────────────────────────────────────────────────
test('deriveExpected (staging) includes the single-label preview wildcard', () => {
  const d = deriveExpected(profile(), 'staging');
  assert.equal(d.NEXT_PUBLIC_API_URL, 'https://api-acme-staging.acme.workers.dev');
  assert.equal(d.GOOGLE_REDIRECT_URI, 'https://api-acme-staging.acme.workers.dev/auth/google/callback');
  assert.equal(d.WEB_BASE_URL, 'https://acme-web-staging.pages.dev');
  assert.equal(
    d.ALLOWED_ORIGINS,
    'https://acme-web-staging.pages.dev,https://*.acme-web-staging.pages.dev,http://localhost:3000',
  );
  assert.ok(d.ALLOWED_ORIGINS.includes('*'), 'staging carries the preview wildcard');
});

test('deriveExpected (production) is exact-origin only — no wildcard', () => {
  const d = deriveExpected(profile(), 'production');
  assert.equal(d.ALLOWED_ORIGINS, 'https://app.acme.app');
  assert.ok(!d.ALLOWED_ORIGINS.includes('*'), 'production has no wildcard');
  assert.equal(d.NEXT_PUBLIC_API_URL, 'https://api.acme.app');
});

// ── presence ─────────────────────────────────────────────────────────────────
test('checkPresence flags GOOGLE_CLIENT_ID when no wrangler block supplies it', () => {
  const p = profile();
  const expected = deriveExpected(p, 'staging');
  const resolved = buildResolved(p, 'staging', expected, null); // no env block
  const missing = checkPresence(schema()['api-vars'], resolved);
  assert.ok(missing.includes('GOOGLE_CLIENT_ID'), 'GOOGLE_CLIENT_ID is missing without a block');
  assert.ok(!missing.includes('WEB_BASE_URL'), 'derived keys are present');
});

test('checkPresence passes once the env block supplies GOOGLE_CLIENT_ID', () => {
  const p = profile();
  const expected = deriveExpected(p, 'staging');
  const resolved = buildResolved(p, 'staging', expected, { GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com' });
  const missing = checkPresence(schema()['api-vars'], resolved);
  assert.ok(!missing.includes('GOOGLE_CLIENT_ID'));
});

// ── coherence ────────────────────────────────────────────────────────────────
test('checkCoherence catches a wrong WEB_BASE_URL as a named mismatch', () => {
  const p = profile();
  const expected = deriveExpected(p, 'staging');
  const actual = loadFixture('coherence-break.vars.jsonc');
  const mismatches = checkCoherence(expected, actual);
  const keys = mismatches.map((m) => m.key);
  assert.ok(keys.includes('WEB_BASE_URL'), 'WEB_BASE_URL mismatch reported');
  const m = mismatches.find((x) => x.key === 'WEB_BASE_URL');
  assert.equal(m.expected, 'https://acme-web-staging.pages.dev');
});

test('checkCoherence catches a wrong NEXT_PUBLIC_API_URL host', () => {
  const expected = deriveExpected(profile(), 'staging');
  const actual = { NEXT_PUBLIC_API_URL: 'https://api-WRONG.workers.dev' };
  const mismatches = checkCoherence(expected, actual);
  assert.equal(mismatches.length, 1);
  assert.equal(mismatches[0].key, 'NEXT_PUBLIC_API_URL');
});

test('checkCoherence is clean for derived-by-construction values', () => {
  const expected = deriveExpected(profile(), 'staging');
  assert.deepEqual(checkCoherence(expected, { ...expected }), []);
});

// ── policy ───────────────────────────────────────────────────────────────────
test('checkPolicy rejects a full wildcard in staging', () => {
  const vars = loadFixture('policy-break.vars.jsonc');
  const v = checkPolicy(vars.ALLOWED_ORIGINS, 'staging');
  assert.equal(v.length, 1);
  assert.match(v[0].reason, /full wildcard/);
});

test('checkPolicy allows the single-label preview wildcard in staging', () => {
  const d = deriveExpected(profile(), 'staging');
  assert.deepEqual(checkPolicy(d.ALLOWED_ORIGINS, 'staging'), []);
});

test('checkPolicy rejects any wildcard in production', () => {
  const v = checkPolicy('https://app.acme.app,https://*.app.acme.app', 'production');
  assert.equal(v.length, 1);
  assert.match(v[0].reason, /production/);
});

test('checkPolicy rejects a multi-label wildcard even in staging', () => {
  const v = checkPolicy('https://*.*.acme.app', 'staging');
  assert.equal(v.length, 1);
});

// ── requiredWhen ─────────────────────────────────────────────────────────────
test('requiredWhenActive gates RESEND_API_KEY on MAIL_DRIVER=resend', () => {
  assert.equal(requiredWhenActive('MAIL_DRIVER=resend', { MAIL_DRIVER: 'resend' }), true);
  assert.equal(requiredWhenActive('MAIL_DRIVER=resend', { MAIL_DRIVER: 'console' }), false);
  assert.equal(requiredWhenActive('MAIL_DRIVER=resend', {}), false);
});

test('checkPresence honours requiredWhen for api-secrets', () => {
  const sec = schema()['api-secrets'];
  // resend active → RESEND_API_KEY required and missing
  assert.ok(checkPresence(sec, { MAIL_DRIVER: 'resend' }).includes('RESEND_API_KEY'));
  // console driver → RESEND_API_KEY not required
  assert.ok(!checkPresence(sec, { MAIL_DRIVER: 'console', JWT_SECRET: 'x', R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x', GOOGLE_CLIENT_SECRET: 'x' }).includes('RESEND_API_KEY'));
});

// ── exit-code mapping ────────────────────────────────────────────────────────
test('mapExitCode → 0 when everything passes', () => {
  assert.equal(mapExitCode([{ status: 'pass' }, { status: 'pass' }]), 0);
});

test('mapExitCode → 1 when any hard gap exists', () => {
  assert.equal(mapExitCode([{ status: 'pass' }, { status: 'fail' }, { status: 'manual' }]), 1);
});

test('mapExitCode → 2 when only manual/skipped items remain', () => {
  assert.equal(mapExitCode([{ status: 'pass' }, { status: 'manual' }]), 2);
  assert.equal(mapExitCode([{ status: 'pass' }, { status: 'skip' }]), 2);
});

// ── checklist formatting (no secret values) ──────────────────────────────────
test('formatChecklist groups items and prints an exit-bearing summary', () => {
  const results = [
    { group: 'api-vars', key: 'WEB_BASE_URL', status: 'pass', detail: 'coherent with webOrigin' },
    { group: 'api-secrets', key: 'JWT_SECRET', status: 'skip', detail: 'skipped', fix: 'scripts/create-secrets.sh JWT_SECRET --env acme-staging' },
    { group: 'external', key: 'resend', status: 'manual', detail: 'verify sender domain' },
  ];
  const out = formatChecklist('acme', 'staging', 'Acme', results);
  assert.match(out, /Acme — staging/);
  assert.match(out, /api-secrets/);
  assert.match(out, /Exit 2\./);
  assert.ok(!/secret-value/i.test(out));
});

// ── scaffold: idempotent, ArenaQuest blocks untouched ────────────────────────
test('scaffoldWranglerText inserts a delimited block and is idempotent', () => {
  const realWrangler = readFileSync(join(ROOT, 'apps', 'api', 'wrangler.jsonc'), 'utf8');
  const p = profile();
  const once = scaffoldWranglerText(realWrangler, 'acme', p);
  assert.match(once, /label:acme \(generated\)/);
  assert.match(once, /"acme-staging":/);
  assert.match(once, /"acme":/);
  // existing ArenaQuest staging block survives
  assert.match(once, /"staging":\s*\{/);
  assert.match(once, /api-staging/);
  // resulting text is valid JSONC
  const parsed = parseJsonc(once);
  assert.ok(parsed.env['acme-staging']);
  assert.equal(parsed.env['acme-staging'].vars.WEB_BASE_URL, 'https://acme-web-staging.pages.dev');
  assert.equal(parsed.env['acme'].vars.ALLOWED_ORIGINS, 'https://app.acme.app');
  assert.ok(parsed.env.staging, 'ArenaQuest staging block preserved');
  // idempotency: a second pass yields identical output
  const twice = scaffoldWranglerText(once, 'acme', p);
  assert.equal(twice, once, 'second scaffold produces identical text');
  // and exactly one generated block exists
  assert.equal((twice.match(/label:acme \(generated\)/g) || []).length, 1);
});

test('scaffold to a TEMP copy never touches the real wrangler.jsonc', () => {
  const realPath = join(ROOT, 'apps', 'api', 'wrangler.jsonc');
  const original = readFileSync(realPath, 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'label-test-'));
  const tmp = join(dir, 'wrangler.jsonc');
  copyFileSync(realPath, tmp);
  const updated = scaffoldWranglerText(readFileSync(tmp, 'utf8'), 'acme', profile());
  writeFileSync(tmp, updated);
  // real file unchanged
  assert.equal(readFileSync(realPath, 'utf8'), original);
  // temp file got the block
  assert.match(readFileSync(tmp, 'utf8'), /label:acme \(generated\)/);
});

// ── scaffold derivation coherence (RFC success criterion) ─────────────────────
test('scaffolded vars agree by construction (redirect host == api url host)', () => {
  const real = readFileSync(join(ROOT, 'apps', 'api', 'wrangler.jsonc'), 'utf8');
  const parsed = parseJsonc(scaffoldWranglerText(real, 'acme', profile()));
  const v = parsed.env['acme-staging'].vars;
  const apiHost = profile().environments.staging.apiHost;
  assert.ok(v.GOOGLE_REDIRECT_URI.startsWith(`https://${apiHost}`));
  assert.ok(v.ALLOWED_ORIGINS.includes('acme-web-staging.pages.dev'));
});

// ── R2 CORS derivation ───────────────────────────────────────────────────────
test('deriveCorsRules gives production exact origins only', () => {
  const rules = deriveCorsRules(profile(), 'production');
  assert.equal(rules.length, 1);
  assert.deepEqual(rules[0].allowed.origins, ['https://app.acme.app']);
  assert.ok(!rules[0].allowed.origins.some((o) => o.includes('*')));
  // The bucket policy must satisfy the same rule the Worker policy does.
  assert.deepEqual(checkPolicy(rules[0].allowed.origins.join(','), 'production'), []);
});

test('deriveCorsRules gives staging the preview wildcard carve-out', () => {
  const rules = deriveCorsRules(profile(), 'staging');
  assert.deepEqual(rules[0].allowed.origins, [
    'https://acme-web-staging.pages.dev',
    'https://*.acme-web-staging.pages.dev',
    'http://localhost:3000',
  ]);
  assert.deepEqual(checkPolicy(rules[0].allowed.origins.join(','), 'staging'), []);
});

test('deriveCorsRules cannot drift from ALLOWED_ORIGINS', () => {
  // The bucket CORS and the Worker CORS are two consumers of ONE derivation.
  for (const env of ['staging', 'production']) {
    const p = profile();
    assert.equal(
      deriveCorsRules(p, env)[0].allowed.origins.join(','),
      deriveExpected(p, env).ALLOWED_ORIGINS,
      `${env} CORS origins diverged from ALLOWED_ORIGINS`,
    );
  }
});

test('deriveCorsRules allows the presigned-upload lifecycle', () => {
  const allowed = deriveCorsRules(profile(), 'staging')[0].allowed;
  assert.deepEqual(allowed.methods, ['PUT', 'GET']);
  assert.deepEqual(allowed.headers, ['Content-Type', 'Content-Length']);
});

test('renderCorsFile emits the document wrangler expects', () => {
  const text = renderCorsFile(deriveCorsRules(profile(), 'production'));
  const parsed = JSON.parse(text);
  assert.ok(Array.isArray(parsed.rules));
  assert.ok(parsed.rules[0].allowed.origins.length > 0);
  assert.equal(typeof parsed.rules[0].maxAgeSeconds, 'number');
  assert.ok(text.endsWith('\n'));
});

// ── naming helpers ───────────────────────────────────────────────────────────
test('workersDevHost assembles the account subdomain host', () => {
  assert.equal(
    workersDevHost('api-budo-staging', 'raphael-1d2'),
    'api-budo-staging.raphael-1d2.workers.dev',
  );
});

test('kvNamespaceName is per label and env, never the shared binding name', () => {
  assert.equal(kvNamespaceName('budo', 'staging'), 'budo-rate-limit-staging');
  assert.equal(kvNamespaceName('budo', 'production'), 'budo-rate-limit-production');
  assert.notEqual(kvNamespaceName('budo', 'staging'), 'RATE_LIMIT_KV');
});

// ── custom domain routes ─────────────────────────────────────────────────────
test('scaffoldWranglerText emits routes only when the profile records a custom domain', () => {
  const real = readFileSync(join(ROOT, 'apps', 'api', 'wrangler.jsonc'), 'utf8');

  const without = parseJsonc(scaffoldWranglerText(real, 'acme', profile()));
  assert.equal(without.env['acme'].routes, undefined);

  const p = profile();
  p.environments.production.customDomain = true;
  const withDomain = parseJsonc(scaffoldWranglerText(real, 'acme', p));
  assert.deepEqual(withDomain.env['acme'].routes, [
    { pattern: 'api.acme.app', custom_domain: true },
  ]);
  // staging did not opt in, so it stays route-less
  assert.equal(withDomain.env['acme-staging'].routes, undefined);
});

test('scaffoldWranglerText stays idempotent once routes are emitted', () => {
  const real = readFileSync(join(ROOT, 'apps', 'api', 'wrangler.jsonc'), 'utf8');
  const p = profile();
  p.environments.production.customDomain = true;
  const once = scaffoldWranglerText(real, 'acme', p);
  assert.equal(scaffoldWranglerText(once, 'acme', p), once);
});

// ── Workers Previews (RFC 0021) ─────────────────────────────────────────────
const previewsWranglerText = () => readFileSync(join(FIX, 'previews-wrangler.jsonc'), 'utf8');

test('derivePreviewsBlock re-binds the staging D1/KV/R2 with the staging vars + APP_PREVIEW', () => {
  const p = profile();
  const b = derivePreviewsBlock(p, 'staging');
  assert.deepEqual(b.d1_databases, [{ binding: 'DB', database_name: 'acme-db-staging', database_id: 'aaaa-staging' }]);
  assert.deepEqual(b.kv_namespaces, [{ binding: 'RATE_LIMIT_KV', id: 'kv-staging' }]);
  assert.deepEqual(b.r2_buckets, [{ binding: 'R2', bucket_name: 'acme-media-staging' }]);
  assert.equal(b.vars.APP_PREVIEW, '1');
  assert.equal(b.vars.WEB_BASE_URL, 'https://acme-web-staging.pages.dev', 'WEB_BASE_URL stays the staging web origin');
  assert.equal(b.vars.ALLOWED_ORIGINS, deriveExpected(p, 'staging').ALLOWED_ORIGINS);
  assert.equal(b.vars.GOOGLE_CLIENT_ID, undefined, 'no placeholder client id in a preview');
  for (const k of ['triggers', 'routes', 'crons', 'name']) assert.ok(!(k in b), `no ${k} in previews`);
});

test('derivePreviewsBlock carries GOOGLE_CLIENT_ID only when the profile records one', () => {
  const p = profile();
  p.environments.staging.googleClientId = 'x.apps.googleusercontent.com';
  assert.equal(derivePreviewsBlock(p, 'staging').vars.GOOGLE_CLIENT_ID, 'x.apps.googleusercontent.com');
});

test('derivePreviewsBlock refuses production', () => {
  assert.throws(() => derivePreviewsBlock(profile(), 'production'), /staging only/);
});

test('scaffoldWranglerText gives the staging block a previews member and production none', () => {
  const p = profile();
  p.environments.staging.customDomain = true;
  const out = parseJsonc(scaffoldWranglerText('{\n\t"env": {\n\t}\n}\n', 'acme', p));
  const staging = out.env['acme-staging'];
  assert.deepEqual(staging.previews, derivePreviewsBlock(p, 'staging'));
  assert.ok(!('routes' in staging.previews), 'no custom domain inside previews');
  // Bindings equal the env's own (bar migrations_dir, which previews never use).
  assert.equal(staging.previews.d1_databases[0].database_id, staging.d1_databases[0].database_id);
  assert.equal(staging.previews.kv_namespaces[0].id, staging.kv_namespaces[0].id);
  assert.equal(staging.previews.r2_buckets[0].bucket_name, staging.r2_buckets[0].bucket_name);
  assert.ok(!('previews' in out.env.acme), 'production has no previews block');
});

test('setPreviewsBlockText inserts only the previews member and preserves every other byte', () => {
  const before = previewsWranglerText();
  const { text, changed, existed } = setPreviewsBlockText(before, 'acme', profile());
  assert.ok(changed);
  assert.ok(!existed);
  // Removing the inserted member gives back the original text exactly.
  const start = text.indexOf(',\n\t\t\t"previews": {');
  assert.ok(start > 0, 'inserted after the last member, at member indentation');
  const end = text.indexOf('\n\t\t\t}', start) + '\n\t\t\t}'.length;
  assert.equal(text.slice(0, start) + text.slice(end), before);
  assert.match(text, /this comment must survive/);
  const cfg = parseJsonc(text);
  assert.deepEqual(cfg.env['acme-staging'].previews, derivePreviewsBlock(profile(), 'staging'));
  assert.ok(!('previews' in cfg.env.acme), 'production untouched');
  assert.ok(!('previews' in cfg.env.staging), 'legacy staging untouched');
});

test('setPreviewsBlockText is idempotent and repairs a drifted block in place', () => {
  const once = setPreviewsBlockText(previewsWranglerText(), 'acme', profile()).text;
  const twice = setPreviewsBlockText(once, 'acme', profile());
  assert.equal(twice.changed, false);
  assert.equal(twice.text, once);
  const drifted = once.replace('"database_id": "aaaa-staging"\n', '"database_id": "WRONG"\n');
  assert.notEqual(drifted, once);
  const repaired = setPreviewsBlockText(drifted, 'acme', profile());
  assert.ok(repaired.existed);
  assert.equal(repaired.text, once);
});

test('setPreviewsBlockText refuses a label with no staging block', () => {
  assert.throws(() => setPreviewsBlockText(previewsWranglerText(), 'nope', profile()), /env\.nope-staging not found/);
});

test('checkPreviewsBlock is clean for a freshly written block', () => {
  const cfg = parseJsonc(setPreviewsBlockText(previewsWranglerText(), 'acme', profile()).text);
  assert.deepEqual(checkPreviewsBlock(profile(), 'staging', cfg.env['acme-staging'].previews), []);
  assert.deepEqual(checkPreviewsBlock(profile(), 'production', cfg.env.acme.previews), []);
});

test('checkPreviewsBlock fails naming the previews field when a profile binding changes', () => {
  const cfg = parseJsonc(setPreviewsBlockText(previewsWranglerText(), 'acme', profile()).text);
  const p = profile();
  p.environments.staging.d1.id = 'bbbb-new-staging'; // changed, not regenerated
  const problems = checkPreviewsBlock(p, 'staging', cfg.env['acme-staging'].previews);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].path, 'previews.d1_databases[0].database_id');
  assert.equal(problems[0].expected, 'bbbb-new-staging');
  assert.equal(problems[0].actual, 'aaaa-staging');
});

test('checkPreviewsBlock flags a missing staging block, a stray cron, and any production block', () => {
  assert.equal(checkPreviewsBlock(profile(), 'staging', undefined)[0].reason, 'missing previews block');
  const withCron = { ...derivePreviewsBlock(profile(), 'staging'), triggers: { crons: ['0 6 * * *'] } };
  const stray = checkPreviewsBlock(profile(), 'staging', withCron);
  assert.equal(stray.length, 1);
  assert.equal(stray[0].path, 'previews.triggers');
  assert.equal(stray[0].reason, 'unexpected field');
  const prod = checkPreviewsBlock(profile(), 'production', {});
  assert.equal(prod.length, 1);
  assert.match(prod[0].reason, /production/);
});

test('diffPaths reports array length and nested value drift by path', () => {
  assert.deepEqual(diffPaths({ a: [1, 2] }, { a: [1] }, 'x'), [{ path: 'x.a[1]', expected: 2, actual: undefined }]);
  assert.deepEqual(diffPaths({ a: { b: 'c' } }, { a: { b: 'c' } }), []);
});

// ── backup block (RFC 0025, M28 Task 01) ────────────────────────────────────
const withBackup = (p = profile()) => {
  p.environments.production.backup = {
    bucket: 'acme-backups',
    retention: { dailyDays: 35, monthlyMonths: 12, tombstoneDays: 90 },
  };
  return p;
};

test('validateProfile requires the backup block for production, naming the block', () => {
  assert.throws(
    () => validateProfile(profile(), schema()),
    /profile acme: environments\.production\.backup is required \(bucket \+ retention\) — see config\/deployment\.schema\.jsonc/,
  );
});

test('validateProfile passes a production block and does not require one for staging', () => {
  const p = withBackup();
  assert.equal(p.environments.staging.backup, undefined);
  assert.equal(validateProfile(p, schema()), p);
});

test('validateProfile names a missing bucket or retention key', () => {
  const noBucket = withBackup();
  delete noBucket.environments.production.backup.bucket;
  assert.throws(() => validateProfile(noBucket, schema()), /environments\.production\.backup\.bucket is required/);

  const noMonthly = withBackup();
  delete noMonthly.environments.production.backup.retention.monthlyMonths;
  assert.throws(() => validateProfile(noMonthly, schema()), /environments\.production\.backup\.retention\.monthlyMonths is required/);

  const noRetention = withBackup();
  delete noRetention.environments.production.backup.retention;
  assert.throws(() => validateProfile(noRetention, schema()), /environments\.production\.backup\.retention\.dailyDays is required/);
});

test('validateProfile rejects non-positive, fractional or non-numeric retention values', () => {
  for (const bad of [0, -1, 1.5, '35', null]) {
    const p = withBackup();
    p.environments.production.backup.retention.dailyDays = bad;
    const expected = bad === null ? /dailyDays is required/ : /environments\.production\.backup\.retention\.dailyDays must be a positive integer/;
    assert.throws(() => validateProfile(p, schema()), expected, `dailyDays=${JSON.stringify(bad)}`);
  }
  const p = withBackup();
  p.environments.production.backup.bucket = '   ';
  assert.throws(() => validateProfile(p, schema()), /backup\.bucket must be a non-empty string/);
  const arr = withBackup();
  arr.environments.production.backup = [];
  assert.throws(() => validateProfile(arr, schema()), /environments\.production\.backup must be an object/);
});

test('validateProfile checks a staging block when one is declared, even though none is required', () => {
  const p = withBackup();
  p.environments.staging.backup = { bucket: 'acme-backups-staging', retention: { dailyDays: 7, monthlyMonths: 1 } };
  assert.throws(() => validateProfile(p, schema()), /environments\.staging\.backup\.retention\.tombstoneDays is required/);
});

test('the three committed profiles validate against the schema', () => {
  for (const label of ['arenaquest', 'budo', 'spaziord']) {
    const p = parseJsonc(readFileSync(join(ROOT, 'config', 'labels', `${label}.jsonc`), 'utf8'));
    assert.equal(validateProfile(p, schema()), p, label);
    // One shared bucket, one folder per label.
    assert.equal(backupBucketName(p, 'production'), 'backup-databases');
    assert.equal(backupPrefix(p, 'production'), label);
    assert.equal(backupObjectRoot(p, 'production'), `backup-databases/${label}`);
    assert.equal(backupBucketName(p, 'staging'), null);
    assert.equal(backupObjectRoot(p, 'staging'), null);
  }
});

test('backup.prefix is optional, a single folder name, and shapes the object root', () => {
  assert.equal(backupObjectRoot(withBackup(), 'production'), 'acme-backups');
  const p = withBackup();
  p.environments.production.backup.prefix = 'acme';
  assert.equal(validateProfile(p, schema()), p);
  assert.equal(backupObjectRoot(p, 'production'), 'acme-backups/acme');
  for (const bad of ['a/b', '/acme', 'Acme', 'acme/']) {
    p.environments.production.backup.prefix = bad;
    assert.throws(() => validateProfile(p, schema()), /single folder name/, bad);
  }
});

test('backupBucketName is the declared production bucket, null for staging and for a profile without one', () => {
  assert.equal(backupBucketName(withBackup(), 'production'), 'acme-backups');
  assert.equal(backupBucketName(withBackup(), 'staging'), null);
  assert.equal(backupBucketName(profile(), 'production'), null);
});

// ── session-cookie-same-site ──────────────────────────────────────────────────
test('siteOf returns the registrable domain, treating pages.dev/workers.dev and com.br as suffixes', () => {
  assert.equal(siteOf('https://api.taibudo.com'), 'taibudo.com');
  assert.equal(siteOf('taibudo.com'), 'taibudo.com');
  assert.equal(siteOf('https://api-budo.spaziord.com.br/v1'), 'spaziord.com.br');
  assert.equal(siteOf('budo-web.pages.dev'), 'budo-web.pages.dev');
  assert.equal(siteOf('api-staging.raphael-1d2.workers.dev'), 'raphael-1d2.workers.dev');
  assert.equal(siteOf('http://localhost:3000'), 'localhost');
});

test('checkCookieSite passes same-site hosts whatever the SameSite mode', () => {
  assert.equal(checkCookieSite('https://api.taibudo.com', 'https://taibudo.com', 'Strict').status, 'pass');
  assert.equal(checkCookieSite('https://api.spaziord.com.br', 'https://app.spaziord.com.br', 'Lax').status, 'pass');
});

test('checkCookieSite fails Strict/Lax across sites and only warns for None', () => {
  const strict = checkCookieSite('https://api-budo.spaziord.com.br', 'https://taibudo.com', 'Strict');
  assert.equal(strict.status, 'fail');
  assert.match(strict.reason, /spaziord\.com\.br.*taibudo\.com/);
  assert.equal(checkCookieSite('https://api.arenaquest.app', 'https://arenaquest-web.pages.dev', 'Lax').status, 'fail');
  assert.equal(checkCookieSite('https://api.spaziord.com.br', 'https://budo-web-staging.pages.dev', 'None').status, 'warn');
});

test('the budo production profile keeps web and API on one site', () => {
  const profile = parseJsonc(readFileSync(join(HERE, '..', 'config/labels/budo.jsonc'), 'utf8'));
  const e = deriveExpected(profile, 'production');
  assert.equal(e.NEXT_PUBLIC_API_URL, 'https://api.taibudo.com');
  assert.equal(checkCookieSite(e.NEXT_PUBLIC_API_URL, e.NEXT_PUBLIC_SITE_URL, profile.environments.production.cookieSameSite).status, 'pass');
});

// ── payment gateway: the `~=` operator (RFC 0026 section 8) ──────────────────
const MP = 'PAYMENTS_PROVIDERS~=mercadopago';

test('requiredWhenActive ~= is true when the list names the provider, a retired entry included', () => {
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'mercadopago:pix+card' }), true);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'stripe:card,mercadopago:pix' }), true);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'mercadopago:' }), true);
  // whitespace is ignored the way the Worker's parser ignores it
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: ' stripe:card , mercadopago : pix ' }), true);
});

test('requiredWhenActive ~= is false for none, an absent or blank value and another provider', () => {
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'none' }), false);
  assert.equal(requiredWhenActive(MP, {}), false);
  assert.equal(requiredWhenActive(MP, undefined), false);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: null }), false);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: '' }), false);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: '   ' }), false);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'stripe:card' }), false);
});

test('requiredWhenActive ~= is not a substring match and is case-sensitive', () => {
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'mercadopago2:pix' }), false);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'xmercadopago:pix' }), false);
  assert.equal(requiredWhenActive('PAYMENTS_PROVIDERS~=pago', { PAYMENTS_PROVIDERS: 'mercadopago:pix' }), false);
  // a method is never read as a provider
  assert.equal(requiredWhenActive('PAYMENTS_PROVIDERS~=pix', { PAYMENTS_PROVIDERS: 'mercadopago:pix' }), false);
  assert.equal(requiredWhenActive(MP, { PAYMENTS_PROVIDERS: 'MercadoPago:pix' }), false);
});

test('requiredWhenActive ~= tells two bound providers apart', () => {
  const resolved = { PAYMENTS_PROVIDERS: 'mercadopago:pix,stripe:card' };
  assert.equal(requiredWhenActive('PAYMENTS_PROVIDERS~=mercadopago', resolved), true);
  assert.equal(requiredWhenActive('PAYMENTS_PROVIDERS~=stripe', resolved), true);
  assert.equal(requiredWhenActive('PAYMENTS_PROVIDERS~=asaas', resolved), false);
  assert.equal(listNamesProvider('mercadopago:pix,stripe:card', 'pagarme'), false);
});

test('requiredWhenActive keeps the exact behaviour of the KEY=value form', () => {
  assert.equal(requiredWhenActive('MAIL_DRIVER=resend', { MAIL_DRIVER: 'resend' }), true);
  assert.equal(requiredWhenActive('MAIL_DRIVER=resend', { MAIL_DRIVER: 'console' }), false);
  assert.equal(requiredWhenActive('MAIL_DRIVER=resend', { MAIL_DRIVER: 'resend,console' }), false, '= is never a list match');
  assert.equal(requiredWhenActive('MAIL_DRIVER=resend', {}), false);
  assert.equal(requiredWhenActive(' MAIL_DRIVER = resend ', { MAIL_DRIVER: 'resend' }), true);
  assert.equal(requiredWhenActive('MAIL_DRIVER=', {}), true, 'an empty value still equals an absent var');
  assert.equal(requiredWhenActive('MAIL_DRIVER', { MAIL_DRIVER: 'resend' }), false);
  assert.equal(requiredWhenActive('', { MAIL_DRIVER: 'resend' }), false);
  assert.equal(requiredWhenActive(undefined, { MAIL_DRIVER: 'resend' }), false);
  // a value that happens to contain "~=" is still an equality
  assert.equal(requiredWhenActive('K=a~=b', { K: 'a~=b' }), true);
});

// ── payment gateway: the schema ──────────────────────────────────────────────
function schemaPaymentProviders(section) {
  return Object.keys(section)
    .map((name) => /^PAYMENTS_([A-Z]+)_SECRET_KEY$/.exec(name)?.[1].toLowerCase())
    .filter(Boolean);
}

test('the schema names exactly the providers the shared capability table knows', () => {
  const source = readFileSync(join(ROOT, 'packages', 'shared', 'ports', 'i-payment-gateway.ts'), 'utf8');
  const literal = /export const PAYMENT_PROVIDER_NAMES = \[([^\]]*)\] as const;/.exec(source);
  assert.ok(literal, 'PAYMENT_PROVIDER_NAMES not found in packages/shared/ports/i-payment-gateway.ts');
  const shared = [...literal[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(shared.length > 0);

  const s = schema();
  assert.deepEqual(schemaPaymentProviders(s['api-secrets']).sort(), [...shared].sort());
  for (const provider of shared) {
    const upper = provider.toUpperCase();
    const condition = `PAYMENTS_PROVIDERS~=${provider}`;
    assert.deepEqual(s['api-secrets'][`PAYMENTS_${upper}_SECRET_KEY`], { required: false, requiredWhen: condition });
    assert.deepEqual(s['api-secrets'][`PAYMENTS_${upper}_WEBHOOK_SECRET`], { required: false, requiredWhen: condition });
    const reminder = s.external[`payments-webhook-${provider}`];
    assert.equal(reminder.requiredWhen, condition);
    assert.ok(reminder.confirm.includes(`https://<apiHost>/v1/webhooks/payments/${provider}`));
  }
  // no payment secret outside the known pairs
  const paymentSecrets = Object.keys(s['api-secrets']).filter((k) => k.startsWith('PAYMENTS_'));
  assert.equal(paymentSecrets.length, shared.length * 2);
});

test('the schema declares the two payment vars as optional, the key mode as an enum', () => {
  const vars = schema()['api-vars'];
  assert.deepEqual(vars.PAYMENTS_PROVIDERS, { required: false });
  assert.deepEqual(vars.PAYMENTS_KEY_MODE, { required: false, enum: ['test', 'live'] });
  // optional: a label that carries neither is still complete
  assert.ok(!checkPresence(vars, {}).some((k) => k.startsWith('PAYMENTS_')));
});

test('checkPresence asks for a payment pair only while the list names its provider', () => {
  const sec = schema()['api-secrets'];
  const payments = (resolved) => checkPresence(sec, resolved).filter((k) => k.startsWith('PAYMENTS_'));
  assert.deepEqual(payments({ PAYMENTS_PROVIDERS: 'none' }), []);
  assert.deepEqual(payments({}), []);
  assert.deepEqual(payments({ PAYMENTS_PROVIDERS: 'mercadopago:pix+card' }),
    ['PAYMENTS_MERCADOPAGO_SECRET_KEY', 'PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET']);
  assert.deepEqual(payments({ PAYMENTS_PROVIDERS: 'mercadopago:pix,asaas:' }), [
    'PAYMENTS_MERCADOPAGO_SECRET_KEY', 'PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET',
    'PAYMENTS_ASAAS_SECRET_KEY', 'PAYMENTS_ASAAS_WEBHOOK_SECRET',
  ]);
});

// ── payment gateway: conditions read the resolved vars ───────────────────────
test('resolveEnvVars layers the committed Worker vars over the profile', () => {
  const p = profile();
  assert.equal(resolveEnvVars(p, 'staging').PAYMENTS_PROVIDERS, undefined);
  assert.equal(resolveEnvVars(p, 'staging').MAIL_DRIVER, 'resend');
  const resolved = resolveEnvVars(p, 'staging', { PAYMENTS_PROVIDERS: 'stripe:card', MAIL_DRIVER: 'console' });
  assert.equal(resolved.PAYMENTS_PROVIDERS, 'stripe:card');
  assert.equal(resolved.MAIL_DRIVER, 'console');
  assert.equal(resolved.WEB_BASE_URL, 'https://acme-web-staging.pages.dev');
});

test('provisioningCommands lists a payment secret only for a provider the Worker block binds', () => {
  const p = profile();
  const none = provisioningCommands(p, schema(), 'staging', { PAYMENTS_PROVIDERS: 'none' });
  assert.doesNotMatch(none, /PAYMENTS_/);
  assert.doesNotMatch(provisioningCommands(p, schema(), 'staging'), /PAYMENTS_/);
  assert.match(none, /create-secrets\.sh RESEND_API_KEY --env acme-staging/, 'the mail gate still reads the profile');

  const bound = provisioningCommands(p, schema(), 'production', { PAYMENTS_PROVIDERS: 'mercadopago:pix+card' });
  assert.match(bound, /create-secrets\.sh PAYMENTS_MERCADOPAGO_SECRET_KEY --env acme\n/);
  assert.match(bound, /create-secrets\.sh PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET --env acme\n/);
  assert.doesNotMatch(bound, /PAYMENTS_STRIPE|PAYMENTS_ASAAS|PAYMENTS_PAGARME/);
  assert.match(bound, /# Mercado Pago webhook signing secret set as PAYMENTS_MERCADOPAGO_WEBHOOK_SECRET; every checkout sends its own notification URL \(https:\/\/api\.acme\.app\/v1\/webhooks\/payments\/mercadopago\), so registering it in the dashboard is optional/);
});

test('externalConfirmations adds one webhook reminder per bound provider, built from the API host', () => {
  const p = profile();
  const keys = (vars) => externalConfirmations(schema(), p, 'staging', resolveEnvVars(p, 'staging', vars)).map((c) => c.key);
  assert.deepEqual(keys(null), ['google-oauth', 'dns', 'resend']);
  assert.deepEqual(keys({ PAYMENTS_PROVIDERS: 'none' }), ['google-oauth', 'dns', 'resend']);
  assert.deepEqual(keys({ PAYMENTS_PROVIDERS: 'mercadopago:pix,stripe:card' }),
    ['google-oauth', 'dns', 'resend', 'payments-webhook-stripe', 'payments-webhook-mercadopago']);

  const resolved = resolveEnvVars(p, 'staging', { PAYMENTS_PROVIDERS: 'asaas:' });
  const reminder = externalConfirmations(schema(), p, 'staging', resolved).find((c) => c.key === 'payments-webhook-asaas');
  assert.equal(reminder.detail,
    'Webhook registered in the Asaas dashboard: https://api-acme-staging.acme.workers.dev/v1/webhooks/payments/asaas');
  // the pre-existing confirmations keep their text
  const google = externalConfirmations(schema(), p, 'staging', resolved).find((c) => c.key === 'google-oauth');
  assert.match(google.detail, /https:\/\/api-acme-staging\.acme\.workers\.dev\/auth\/google\/callback is an Authorised redirect URI/);
});

// ── payment gateway: the generated Worker block ──────────────────────────────
test('scaffoldWranglerText generates a new label dark: none, test on staging, live on production', () => {
  const out = parseJsonc(scaffoldWranglerText('{\n\t"env": {\n\t}\n}\n', 'acme', profile()));
  assert.equal(out.env['acme-staging'].vars.PAYMENTS_PROVIDERS, 'none');
  assert.equal(out.env['acme-staging'].vars.PAYMENTS_KEY_MODE, 'test');
  assert.equal(out.env.acme.vars.PAYMENTS_PROVIDERS, 'none');
  assert.equal(out.env.acme.vars.PAYMENTS_KEY_MODE, 'live');
  assert.equal(defaultPaymentsKeyMode('staging'), 'test');
  assert.equal(defaultPaymentsKeyMode('production'), 'live');
});

test('a previews block never carries a payment var', () => {
  const out = parseJsonc(scaffoldWranglerText('{\n\t"env": {\n\t}\n}\n', 'acme', profile()));
  const previewVars = Object.keys(out.env['acme-staging'].previews.vars);
  assert.ok(!previewVars.some((k) => k.startsWith('PAYMENTS_')), 'a preview runs with an empty registry');
  assert.ok(!Object.keys(derivePreviewsBlock(profile(), 'staging').vars).some((k) => k.startsWith('PAYMENTS_')));
});

test('scaffoldWranglerText carries a committed provider list over a regeneration', () => {
  const p = profile();
  const once = scaffoldWranglerText('{\n\t"env": {\n\t}\n}\n', 'acme', p);
  const bound = once
    .replace('"PAYMENTS_PROVIDERS": "none"', '"PAYMENTS_PROVIDERS": "mercadopago:pix+card"');
  assert.notEqual(bound, once);
  const again = parseJsonc(scaffoldWranglerText(bound, 'acme', p));
  // only the first block (staging) was edited; production stays dark
  assert.equal(again.env['acme-staging'].vars.PAYMENTS_PROVIDERS, 'mercadopago:pix+card');
  assert.equal(again.env['acme-staging'].vars.PAYMENTS_KEY_MODE, 'test');
  assert.equal(again.env.acme.vars.PAYMENTS_PROVIDERS, 'none');
  assert.equal(again.env.acme.vars.PAYMENTS_KEY_MODE, 'live');
  assert.equal(scaffoldWranglerText(bound, 'acme', p), scaffoldWranglerText(scaffoldWranglerText(bound, 'acme', p), 'acme', p));
});

test('regenerating a committed label leaves its payment vars as committed (every label stays dark except budo staging)', () => {
  const text = readFileSync(join(ROOT, 'apps', 'api', 'wrangler.jsonc'), 'utf8');
  const committed = parseJsonc(text).env;
  for (const label of ['arenaquest', 'spaziord', 'budo']) {
    const p = parseJsonc(readFileSync(join(ROOT, 'config', 'labels', `${label}.jsonc`), 'utf8'));
    const regenerated = parseJsonc(scaffoldWranglerText(text, label, p)).env;
    for (const [name, mode] of [[`${label}-staging`, 'test'], [label, 'live']]) {
      for (const key of ['PAYMENTS_PROVIDERS', 'PAYMENTS_KEY_MODE']) {
        assert.equal(regenerated[name].vars[key], committed[name].vars[key], `${name}.${key}`);
      }
      // Budo staging is the one environment with a bound provider (M30 Task 16).
      const expected = name === 'budo-staging' ? 'mercadopago:pix+card' : 'none';
      assert.equal(committed[name].vars.PAYMENTS_PROVIDERS, expected, `${name} must stay ${expected === 'none' ? 'dark' : 'on the sandbox list'}`);
      assert.equal(committed[name].vars.PAYMENTS_KEY_MODE, mode, name);
    }
  }
});
