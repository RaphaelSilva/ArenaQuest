#!/usr/bin/env node
/**
 * label.mjs — white-label environment bring-up assistant (RFC 0007).
 *
 * Subcommands:
 *   new <label>                       Write a config/labels/<label>.jsonc skeleton.
 *   scaffold <label> [--out <path>]   Generate the wrangler env block (+ printed
 *                                     workflow stanza & provisioning commands).
 *   check <label> --env <env>         Grouped preflight checklist for a label.
 *   check --schema                    Drift-guard: schema keys ⊆ *.example files.
 *   previews <label> [--write] [--out <path>]
 *                                     Insert/replace ONLY env.<label>-staging.previews
 *                                     (Workers Previews, RFC 0021) — every other byte
 *                                     of wrangler.jsonc is preserved. Prints the plan
 *                                     unless --write is given.
 *
 * Design: the derivation/validation logic is a set of PURE, exported
 * functions (no I/O, no network, no `wrangler`), unit-tested directly by
 * scripts/label.test.mjs. The side-effecting CLI dispatch lives at the
 * bottom and only runs when the file is executed directly.
 *
 * Hard rules honoured here:
 *   - stdlib only, zero dependencies; JSONC parsed by a local stripper.
 *   - Secret hygiene: secret VALUES are never read, logged, compared or
 *     printed. Only `wrangler secret list` (names) is used for presence.
 *   - Missing credentials / failed `wrangler` call → ⚠️ skipped, never ✅.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const ROOT = dirname(dirname(__filename)); // repo root (scripts/..)

// ── Paths ─────────────────────────────────────────────────────────────────────
export const PATHS = {
  schema: join(ROOT, 'config', 'deployment.schema.jsonc'),
  labelsDir: join(ROOT, 'config', 'labels'),
  wrangler: join(ROOT, 'apps', 'api', 'wrangler.jsonc'),
  devVarsExample: join(ROOT, 'apps', 'api', '.dev.vars.example'),
  webEnvExample: join(ROOT, 'apps', 'web', '.env.example'),
  createSecrets: 'scripts/create-secrets.sh',
};

// ════════════════════════════════════════════════════════════════════════════
// PURE: JSONC parsing
// ════════════════════════════════════════════════════════════════════════════

/**
 * Strip `//` line comments, block comments and trailing commas from a JSONC
 * string while preserving the contents of string literals. Node's JSON.parse
 * does not accept JSONC, so we normalise to JSON first.
 */
export function stripJsonc(text) {
  let out = '';
  let inString = false;
  let quote = '';
  let inLine = false;
  let inBlock = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inLine) {
      if (ch === '\n') { inLine = false; out += ch; }
      continue;
    }
    if (inBlock) {
      if (ch === '*' && next === '/') { inBlock = false; i++; }
      continue;
    }
    if (inString) {
      out += ch;
      if (ch === '\\') { out += next; i++; continue; }
      if (ch === quote) { inString = false; }
      continue;
    }
    // not in string/comment
    if (ch === '"' || ch === "'") { inString = true; quote = ch; out += ch; continue; }
    if (ch === '/' && next === '/') { inLine = true; i++; continue; }
    if (ch === '/' && next === '*') { inBlock = true; i++; continue; }
    out += ch;
  }

  // Drop trailing commas: a comma followed by only whitespace before } or ].
  out = out.replace(/,(\s*[}\]])/g, '$1');
  return out;
}

export function parseJsonc(text) {
  return JSON.parse(stripJsonc(text));
}

function readJsonc(path) {
  return parseJsonc(readFileSync(path, 'utf8'));
}

// ════════════════════════════════════════════════════════════════════════════
// PURE: derivation & validation
// ════════════════════════════════════════════════════════════════════════════

/**
 * Derive the cross-referencing config from a profile environment's two
 * anchors (`apiHost`, `webOrigin`) plus its `r2` block. These are coherent
 * by construction; `checkCoherence` re-derives and diffs them.
 */
export function deriveExpected(profile, env) {
  const e = profile.environments?.[env];
  if (!e) throw new Error(`profile has no environment "${env}"`);
  const apiHost = e.apiHost;
  const webOrigin = e.webOrigin;
  const allowedOrigins = env === 'production'
    ? `https://${webOrigin}`
    : `https://${webOrigin},https://*.${webOrigin},http://localhost:3000`;
  return {
    NEXT_PUBLIC_API_URL: `https://${apiHost}`,
    // Same origin as WEB_BASE_URL, deliberately kept as its own key: one is an
    // api-var the Worker reads at runtime, the other a build var baked into the
    // web bundle's sitemap, robots.txt and canonical tags. Deriving both from
    // the one `webOrigin` anchor is what stops them drifting.
    NEXT_PUBLIC_SITE_URL: `https://${webOrigin}`,
    GOOGLE_REDIRECT_URI: `https://${apiHost}/auth/google/callback`,
    WEB_BASE_URL: `https://${webOrigin}`,
    ALLOWED_ORIGINS: allowedOrigins,
    R2_S3_ENDPOINT: e.r2?.s3Endpoint ?? '',
    R2_BUCKET_NAME: e.r2?.bucket ?? '',
    R2_PUBLIC_BASE: e.r2?.publicBase ?? '',
  };
}

/**
 * Derive the R2 bucket CORS rules for an environment.
 *
 * The origin list is NOT re-implemented here: it is `ALLOWED_ORIGINS` split
 * back apart. That single reuse is the point — the Worker's CORS policy and
 * the bucket's CORS policy can never drift, production inherits
 * exact-origins-only and staging inherits the single preview-wildcard carve-out
 * for free, and `checkPolicy` already governs the one string both consume.
 *
 * PUT + GET are the presigned-upload lifecycle (browser PUTs to the presigned
 * URL, then GETs the object); Content-Type/Content-Length are the headers the
 * uploader sends.
 */
export function deriveCorsRules(profile, env) {
  const origins = String(deriveExpected(profile, env).ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [
    {
      allowed: {
        origins,
        methods: ['PUT', 'GET'],
        headers: ['Content-Type', 'Content-Length'],
      },
      maxAgeSeconds: 3600,
    },
  ];
}

/** Serialise CORS rules to the JSON document `wrangler r2 bucket cors set --file` expects. */
export function renderCorsFile(rules) {
  return `${JSON.stringify({ rules }, null, 2)}\n`;
}

/** The workers.dev host for a Worker, once the account subdomain is known. */
export function workersDevHost(worker, subdomain) {
  return `${worker}.${subdomain}.workers.dev`;
}

/**
 * The KV namespace TITLE for a label/env. Deliberately not the binding name:
 * the binding (`RATE_LIMIT_KV`) is shared by every tenant, so using it as the
 * title collides across labels in the account namespace list.
 */
export function kvNamespaceName(label, env) {
  return `${label}-rate-limit-${env === 'production' ? 'production' : 'staging'}`;
}

/**
 * The backup bucket an environment declares (`environments.<env>.backup.bucket`),
 * or null. Production only by design: staging is disposable (RFC 0021 section 4)
 * and gets no backup bucket even if a profile were to declare one.
 */
export function backupBucketName(profile, env) {
  if (env !== 'production') return null;
  return profile?.environments?.[env]?.backup?.bucket ?? null;
}

/**
 * The folder a label's backups live under inside its backup bucket
 * (`environments.<env>.backup.prefix`), or '' when the label owns the whole
 * bucket. A shared bucket (`backup-databases`) holds one folder per label.
 */
export function backupPrefix(profile, env) {
  if (env !== 'production') return '';
  return profile?.environments?.[env]?.backup?.prefix ?? '';
}

/**
 * Where a label's backup objects are addressed for `wrangler r2 object`:
 * `<bucket>` or `<bucket>/<prefix>`. Every backup key (`d1/production/…`) is
 * relative to this root, so the scripts and the manifest never carry the folder.
 */
export function backupObjectRoot(profile, env) {
  const bucket = backupBucketName(profile, env);
  if (!bucket) return null;
  const prefix = backupPrefix(profile, env);
  return prefix ? `${bucket}/${prefix}` : bucket;
}

/** Resolve a dotted path ("retention.dailyDays") inside an object. */
function valueAtPath(object, path) {
  return path.split('.').reduce((o, key) => (o == null ? undefined : o[key]), object);
}

/**
 * Validate the shape of a profile against the schema's `backup` section
 * (RFC 0025): the block is required for every env in
 * `cf-resources.backup.requiredFor` (production), optional elsewhere, and
 * whenever present each schema key must resolve with the declared type.
 * Throws an Error naming the offending key; returns the profile otherwise.
 */
export function validateProfile(profile, schema) {
  const label = profile?.label ?? '<unknown>';
  const requiredFor = schema?.['cf-resources']?.backup?.requiredFor ?? [];
  const keys = schema?.backup ?? {};
  const see = 'see config/deployment.schema.jsonc';

  for (const [env, e] of Object.entries(profile?.environments ?? {})) {
    const where = `environments.${env}.backup`;
    const block = e?.backup;
    if (block === undefined) {
      if (requiredFor.includes(env)) {
        throw new Error(`profile ${label}: ${where} is required (bucket + retention) — ${see}`);
      }
      continue;
    }
    if (!block || typeof block !== 'object' || Array.isArray(block)) {
      throw new Error(`profile ${label}: ${where} must be an object (bucket + retention) — ${see}`);
    }
    for (const [path, spec] of Object.entries(keys)) {
      const value = valueAtPath(block, path);
      const key = `${where}.${path}`;
      if (value === undefined || value === null || value === '') {
        if (spec.required) throw new Error(`profile ${label}: ${key} is required — ${see}`);
        continue;
      }
      if (spec.type === 'positive-integer' && !(Number.isInteger(value) && value > 0)) {
        throw new Error(`profile ${label}: ${key} must be a positive integer, got ${JSON.stringify(value)} — ${see}`);
      }
      if (spec.type === 'string' && (typeof value !== 'string' || value.trim() === '')) {
        throw new Error(`profile ${label}: ${key} must be a non-empty string, got ${JSON.stringify(value)} — ${see}`);
      }
      if (spec.type === 'folder' && !(typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value))) {
        throw new Error(`profile ${label}: ${key} must be a single folder name ([a-z0-9-], no slash), got ${JSON.stringify(value)} — ${see}`);
      }
    }
  }
  return profile;
}

/**
 * Build the resolved config map for an environment (build + api-vars),
 * combining brand values, derived anchors, non-derived profile fields, and
 * — when an env.<label> block already exists in wrangler.jsonc — its `vars`
 * as the source of truth (so coherence can diff a hand edit against the
 * derived expectation).
 */
export function buildResolved(profile, env, expected, wranglerVars = null) {
  const e = profile.environments[env];
  const resolved = {};
  Object.assign(resolved, profile.brand || {});
  Object.assign(resolved, expected);
  resolved.COOKIE_SAMESITE = e.cookieSameSite ?? '';
  if (e.mail) {
    resolved.MAIL_DRIVER = e.mail.driver ?? '';
    resolved.MAIL_FROM = e.mail.from ?? '';
  }
  // GOOGLE_CLIENT_ID has no profile/derived source — only the committed
  // env.<label> block can provide it.
  if (wranglerVars) Object.assign(resolved, wranglerVars);
  return resolved;
}

/**
 * The resolved config map of an environment from the profile alone plus, when
 * given, the `vars` of its committed `env.<label>` Worker block. This is the map
 * every `requiredWhen` condition is evaluated against: a var that only the
 * Worker block carries (`PAYMENTS_PROVIDERS`) is invisible to a caller that
 * passes the mail driver alone.
 */
export function resolveEnvVars(profile, env, wranglerVars = null) {
  return buildResolved(profile, env, deriveExpected(profile, env), wranglerVars);
}

/**
 * Does a provider list (`PAYMENTS_PROVIDERS`) name `provider`?
 *
 * Reads the list the way the Worker does (apps/api/src/core/payments/config.ts):
 * comma-separated entries, whitespace trimmed, the provider being the text
 * before the `:`, lower case and matched exactly. A retired entry with no
 * method (`asaas:`) still names its provider. `none`, an absent or a blank
 * value name nobody, and a provider whose name merely contains the text
 * (`mercadopago2:pix`) does not match.
 */
export function listNamesProvider(value, provider) {
  if (value === undefined || value === null) return false;
  const list = String(value).trim();
  if (list === '' || list === 'none') return false;
  const want = String(provider).trim();
  if (want === '') return false;
  return list.split(',').some((entry) => {
    const colon = entry.indexOf(':');
    return (colon === -1 ? entry : entry.slice(0, colon)).trim() === want;
  });
}

/**
 * Is a `requiredWhen` condition active against the resolved vars?
 *
 *   KEY=value    — the var equals the value exactly ("MAIL_DRIVER=resend").
 *   KEY~=name    — the var is a provider list that names `name`
 *                  ("PAYMENTS_PROVIDERS~=mercadopago"; see listNamesProvider).
 */
export function requiredWhenActive(condition, resolved) {
  if (!condition) return false;
  const idx = condition.indexOf('=');
  if (idx === -1) return false;
  const val = condition.slice(idx + 1).trim();
  if (idx > 0 && condition[idx - 1] === '~') {
    return listNamesProvider(resolved?.[condition.slice(0, idx - 1).trim()], val);
  }
  const key = condition.slice(0, idx).trim();
  return String(resolved?.[key] ?? '') === val;
}

/**
 * The active `external` confirmations of an environment, each with its
 * placeholders filled in: `[{ key, detail, requiredWhen }]`. An entry with a
 * `requiredWhen` is listed only while that condition holds against `resolved`.
 * Pure — these are statements a human confirms, never something probed.
 */
export function externalConfirmations(schema, profile, env, resolved) {
  const e = profile.environments[env];
  const out = [];
  for (const [key, spec] of Object.entries(schema?.external ?? {})) {
    if (spec.requiredWhen && !requiredWhenActive(spec.requiredWhen, resolved)) continue;
    const detail = String(spec.confirm || '')
      .replace('<GOOGLE_REDIRECT_URI>', resolved.GOOGLE_REDIRECT_URI || '')
      .replace('<apiHost>', e.apiHost || '')
      .replace('<webOrigin>', e.webOrigin || '')
      .replace('<MAIL_FROM>', resolved.MAIL_FROM || '');
    out.push({ key, detail, requiredWhen: spec.requiredWhen ?? null });
  }
  return out;
}

/** Key prefix of the `external` entries that remind the operator to register a provider webhook. */
export const PAYMENT_WEBHOOK_CONFIRMATION_PREFIX = 'payments-webhook-';

export function isActive(spec, resolved) {
  return Boolean(spec.required) || requiredWhenActive(spec.requiredWhen, resolved);
}

/** Names of required (or actively requiredWhen) keys missing from `resolved`. */
export function checkPresence(schemaSection, resolved) {
  const missing = [];
  for (const [key, spec] of Object.entries(schemaSection)) {
    if (!isActive(spec, resolved)) continue;
    const v = resolved[key];
    if (v === undefined || v === null || String(v).trim() === '') missing.push(key);
  }
  return missing;
}

/**
 * Derive-and-diff coherence: for every derived key present in both maps,
 * report a named mismatch. Optional keys whose expectation is empty are
 * skipped (e.g. R2_PUBLIC_BASE).
 */
export function checkCoherence(expected, actual) {
  const mismatches = [];
  for (const [key, want] of Object.entries(expected)) {
    if (want === '' || want === undefined) continue;
    if (actual[key] === undefined) continue; // absence handled by presence
    if (actual[key] !== want) {
      mismatches.push({ key, expected: want, actual: actual[key] });
    }
  }
  return mismatches;
}

/**
 * `no-wildcard-in-prod-staging`: production is exact-origin only; staging may
 * carry exactly one single-label preview wildcard (`https://*.<host>`).
 * A full `*` or a multi-label wildcard is always a violation.
 */
export function checkPolicy(allowedOrigins, env) {
  const violations = [];
  const origins = String(allowedOrigins || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const o of origins) {
    if (o === '*') {
      violations.push({ origin: o, reason: 'full wildcard "*" is forbidden' });
      continue;
    }
    if (!o.includes('*')) continue;
    if (env === 'production') {
      violations.push({ origin: o, reason: 'wildcard not allowed in production (exact-origin only)' });
      continue;
    }
    // staging: only a single leading-label wildcard is allowed.
    const host = o.replace(/^https?:\/\//, '');
    const stars = (o.match(/\*/g) || []).length;
    const singleLeadingLabel = stars === 1 && /^\*\.[^*]+$/.test(host);
    if (!singleLeadingLabel) {
      violations.push({ origin: o, reason: 'multi-label or malformed wildcard' });
    }
  }
  return violations;
}

/**
 * Multi-label public suffixes the labels can land on. A full Public Suffix List
 * is deliberately not vendored: this list only has to cover the suffixes our
 * profiles use, and an unknown one falls back to "last two labels", which is the
 * conservative answer for a `.com`/`.app` style host. `pages.dev` and
 * `workers.dev` ARE public suffixes — every project on them is its own site.
 */
const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  'com.br', 'net.br', 'org.br', 'app.br', 'dev.br',
  'co.uk', 'org.uk', 'com.au', 'co.jp',
  'pages.dev', 'workers.dev',
]);

/**
 * The browser "site" (scheme-less registrable domain) of a host or URL —
 * `api.taibudo.com` → `taibudo.com`, `budo-web.pages.dev` → `budo-web.pages.dev`.
 * `localhost` and IP literals are returned as-is.
 */
export function siteOf(hostOrUrl) {
  const host = String(hostOrUrl || '')
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/[/:].*$/, '')
    .toLowerCase();
  if (!host.includes('.') || /^\d+(\.\d+){3}$/.test(host)) return host;
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  const take = MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-take).join('.');
}

/**
 * `session-cookie-same-site`: the refresh-token cookie is set by the API and
 * must come back to it on the web app's `POST /auth/refresh`, a credentialed
 * fetch from the web origin. A `Strict`/`Lax` cookie is neither stored nor sent
 * on a cross-site fetch, so the web and API hosts must share one site or every
 * reload logs the user out. `None` survives cross-site only as a third-party
 * cookie (Safari, Brave and private windows drop it) — a warning, not a gap.
 *
 * Returns `{ status: 'pass' | 'warn' | 'fail', apiSite, webSite, reason? }`.
 */
export function checkCookieSite(apiUrl, webUrl, sameSite) {
  const apiSite = siteOf(apiUrl);
  const webSite = siteOf(webUrl);
  if (!apiSite || !webSite || apiSite === webSite) return { status: 'pass', apiSite, webSite };
  const mode = String(sameSite || '').toLowerCase();
  if (mode === 'none') {
    return {
      status: 'warn',
      apiSite,
      webSite,
      reason: `API (${apiSite}) and web (${webSite}) are different sites — the SameSite=None session cookie is a third-party cookie that Safari, Brave and private windows block`,
    };
  }
  return {
    status: 'fail',
    apiSite,
    webSite,
    reason: `API (${apiSite}) and web (${webSite}) are different sites — a SameSite=${sameSite || 'Strict'} session cookie is never sent on the web's refresh, so every reload logs the user out`,
  };
}

/**
 * Map a flat list of result items to a process exit code:
 *   0 — all present, coherent and policy-compliant.
 *   1 — any hard gap (missing | incoherent | policy violation).
 *   2 — only soft items outstanding (manual confirmations / skipped checks).
 */
export function mapExitCode(results) {
  if (results.some((r) => r.status === 'fail')) return 1;
  if (results.some((r) => r.status === 'manual' || r.status === 'skip')) return 2;
  return 0;
}

const ICON = { pass: '✅', fail: '❌', skip: '⚠️', manual: '⚠️' };
const GROUP_ORDER = ['build', 'api-vars', 'previews', 'api-secrets', 'cf-resources', 'external'];

/** Render the grouped checklist. Never emits a secret value — name + state only. */
export function formatChecklist(label, env, displayName, results) {
  const lines = [];
  lines.push(`${displayName || label} — ${env}`);
  for (const group of GROUP_ORDER) {
    const items = results.filter((r) => r.group === group);
    if (items.length === 0) continue;
    lines.push(`  ${group}`);
    for (const it of items) {
      const icon = ICON[it.status] || '•';
      lines.push(`    ${icon} ${it.key.padEnd(22)} ${it.detail || ''}`.trimEnd());
      if (it.fix) lines.push(`        → ${it.fix}`);
    }
  }
  const fails = results.filter((r) => r.status === 'fail').length;
  const manual = results.filter((r) => r.status === 'manual').length;
  const skipped = results.filter((r) => r.status === 'skip').length;
  const exit = mapExitCode(results);
  lines.push('');
  lines.push(
    `Summary: ${fails} hard gap(s), ${manual} manual confirmation(s), ` +
      `${skipped} skipped (no creds).  Exit ${exit}.`,
  );
  return lines.join('\n');
}

// ════════════════════════════════════════════════════════════════════════════
// PURE: scaffolding text generation
// ════════════════════════════════════════════════════════════════════════════

/**
 * The derived `vars` an env block carries, minus GOOGLE_CLIENT_ID (which has no
 * derivation — see buildEnvBlockObject). One function, consumed by both the env
 * block and its `previews` block, so the two var sets cannot drift.
 */
function deriveEnvVars(profile, env, expected) {
  const e = profile.environments[env];
  return {
    ALLOWED_ORIGINS: expected.ALLOWED_ORIGINS,
    COOKIE_SAMESITE: e.cookieSameSite,
    R2_S3_ENDPOINT: expected.R2_S3_ENDPOINT,
    R2_PUBLIC_BASE: expected.R2_PUBLIC_BASE,
    R2_BUCKET_NAME: expected.R2_BUCKET_NAME,
    MAIL_DRIVER: e.mail?.driver ?? '',
    MAIL_FROM: e.mail?.from ?? '',
    WEB_BASE_URL: expected.WEB_BASE_URL,
    GOOGLE_REDIRECT_URI: expected.GOOGLE_REDIRECT_URI,
  };
}

/**
 * The Workers Previews block for a label's STAGING env (RFC 0021 §1).
 *
 * Previews inherit nothing from the env they sit in, so every binding the
 * Worker reads is re-declared here — and re-declared as the *same* staging
 * resources, so a preview runs against the label's staging data. `vars` are the
 * staging env's own derived vars (WEB_BASE_URL stays the staging web origin,
 * RFC OQ3) plus `APP_PREVIEW=1`. GOOGLE_CLIENT_ID is carried only when the
 * profile records one; otherwise it stays dashboard-managed, as on staging.
 *
 * Deliberately absent: `triggers` (no cron — a preview must never bill),
 * `routes` and custom domains, and `migrations_dir` (previews never migrate).
 * Production never gets a previews block: this throws for any other env.
 */
export function derivePreviewsBlock(profile, env) {
  if (env !== 'staging') {
    throw new Error(`previews blocks are generated for staging only, not "${env}"`);
  }
  const e = profile.environments?.[env];
  if (!e) throw new Error(`profile has no environment "${env}"`);
  const vars = deriveEnvVars(profile, env, deriveExpected(profile, env));
  if (e.googleClientId) vars.GOOGLE_CLIENT_ID = e.googleClientId;
  vars.APP_PREVIEW = '1';
  return {
    d1_databases: [{ binding: 'DB', database_name: e.d1.name, database_id: e.d1.id }],
    kv_namespaces: [{ binding: e.kv?.binding || 'RATE_LIMIT_KV', id: e.kv?.id }],
    r2_buckets: [{ binding: 'R2', bucket_name: e.r2.bucket }],
    vars,
    observability: { enabled: true, logs: { enabled: true } },
  };
}

/**
 * Does `ALLOWED_ORIGINS` admit `origin`? The same matching the API applies at
 * runtime (`apps/api/src/core/cors/origin-policy.ts`, `buildOriginMatcher`):
 * an exact origin (case-insensitive), a `scheme://*.suffix` wildcard that
 * matches exactly ONE extra leading label over the same scheme, or `*`.
 * Kept here, next to `checkPolicy`, so tooling can prove a derived origin is
 * covered before it deploys anything that depends on it.
 */
export function originAllowed(allowedOrigins, origin) {
  const want = String(origin || '').toLowerCase();
  const sep = want.indexOf('://');
  if (sep === -1 || want.indexOf('/', sep + 3) !== -1) return false;
  const scheme = want.slice(0, sep);
  const host = want.slice(sep + 3);
  const entries = String(allowedOrigins || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const entry of entries) {
    if (entry === '*') return true;
    const lower = entry.toLowerCase().replace(/\/$/, '');
    if (!lower.includes('*')) {
      if (lower === want) return true;
      continue;
    }
    const s = lower.indexOf('://');
    if (s === -1) continue;
    const pattern = lower.slice(s + 3);
    if (lower.slice(0, s) !== scheme || !pattern.startsWith('*.') || pattern.indexOf('*', 1) !== -1) continue;
    const suffix = pattern.slice(1); // ".pages.dev"
    if (suffix.length < 2 || !host.endsWith(suffix)) continue;
    const label = host.slice(0, host.length - suffix.length);
    if (label.length > 0 && !label.includes('.')) return true;
  }
  return false;
}

/** A candidate preview name: one DNS label, short enough for a Pages branch alias. */
export const PREVIEW_NAME_RE = /^[a-z0-9-]{1,20}$/;

/**
 * Derive a candidate preview of a label's STAGING env (RFC 0021 §1).
 *
 * The web preview is the Pages branch alias `https://<name>.<pagesProject>.pages.dev`
 * — where Pages actually serves `--branch <name>`. It must be admitted by the
 * staging `ALLOWED_ORIGINS` (checked with `originAllowed`, the API's own
 * matching), which holds only when the staging `webOrigin` is that Pages host;
 * a label on a custom staging domain is refused here instead of shipping a web
 * preview whose every API call fails CORS. The Workers Preview host is
 * `<name>-<worker>.<subdomain>.workers.dev`, so `<name>-<worker>` must fit one
 * 63-character DNS label. Throws with the reason on any of these.
 */
export function derivePreview(profile, name) {
  if (!PREVIEW_NAME_RE.test(String(name ?? ''))) {
    throw new Error(`preview name "${name}" must match ${PREVIEW_NAME_RE} (e.g. m21)`);
  }
  if (name.startsWith('-') || name.endsWith('-')) {
    throw new Error(`preview name "${name}" must not start or end with "-"`);
  }
  const e = profile.environments?.staging;
  if (!e) throw new Error('profile has no environment "staging"');
  const workerLabel = `${name}-${e.worker}`;
  if (workerLabel.length > 63) {
    throw new Error(`preview name "${name}" is too long for Worker "${e.worker}": "${workerLabel}" exceeds a 63-character DNS label`);
  }
  const expected = deriveExpected(profile, 'staging');
  const webUrl = `https://${name}.${e.pagesProject}.pages.dev`;
  if (!originAllowed(expected.ALLOWED_ORIGINS, webUrl)) {
    throw new Error(
      `the web preview origin ${webUrl} is not admitted by the staging ALLOWED_ORIGINS (${expected.ALLOWED_ORIGINS}) — ` +
        `the staging webOrigin (${e.webOrigin}) must be the Pages host ${e.pagesProject}.pages.dev`,
    );
  }
  return {
    name,
    webUrl,
    siteUrl: webUrl,
    pagesProject: e.pagesProject,
    worker: e.worker,
    d1Name: e.d1.name,
    allowedOrigins: expected.ALLOWED_ORIGINS,
  };
}

/**
 * Structural diff of a derived value against a committed one, as a list of
 * `{ path, expected, actual }` using dotted/indexed paths
 * (`previews.d1_databases[0].database_id`). Keys present only in `actual` are
 * reported with `expected: undefined` — that is how a stray `triggers` or
 * `routes` inside a previews block surfaces.
 */
export function diffPaths(expected, actual, path = '') {
  const isObj = (v) => v !== null && typeof v === 'object';
  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual)) return [{ path, expected, actual }];
    const out = [];
    const n = Math.max(expected.length, actual.length);
    for (let i = 0; i < n; i++) out.push(...diffPaths(expected[i], actual[i], `${path}[${i}]`));
    return out;
  }
  if (isObj(expected) && isObj(actual)) {
    const out = [];
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    for (const k of keys) out.push(...diffPaths(expected[k], actual[k], path ? `${path}.${k}` : k));
    return out;
  }
  return expected === actual ? [] : [{ path, expected, actual }];
}

/**
 * Coherence of an env's committed `previews` block (both directions):
 *   - staging: it must exist and equal derivePreviewsBlock(profile, 'staging');
 *   - production: it must not exist at all.
 * Returns a list of problems `{ path, reason, expected?, actual? }`; [] is clean.
 */
export function checkPreviewsBlock(profile, env, actualPreviews) {
  if (env === 'production') {
    return actualPreviews === undefined
      ? []
      : [{ path: 'previews', reason: 'a production env must not carry a previews block' }];
  }
  if (actualPreviews === undefined) {
    return [{ path: 'previews', reason: 'missing previews block' }];
  }
  return diffPaths(derivePreviewsBlock(profile, env), actualPreviews, 'previews')
    .map((d) => ({ ...d, reason: d.expected === undefined ? 'unexpected field' : 'drifted from the profile' }));
}

/** What a generated env block carries when no committed block says otherwise: payments off. */
export const PAYMENTS_PROVIDERS_DEFAULT = 'none';

/** The key mode an environment is generated with (milestone 30 decision 19). */
export function defaultPaymentsKeyMode(env) {
  return env === 'production' ? 'live' : 'test';
}

/**
 * The two payment vars of an env block (RFC 0026 section 8). They have no
 * profile source — binding a provider is an edit of the Worker block — so a
 * regeneration carries the committed values over and only falls back to the
 * dark default (`none`; `test` on staging, `live` on production) for a block
 * that does not exist yet. Without this, re-provisioning a label would
 * silently turn its payments off. Never part of a `previews` block: a preview
 * runs with an empty registry.
 */
function derivePaymentVars(env, committedVars) {
  const carried = (key) => {
    const value = committedVars?.[key];
    return typeof value === 'string' && value.trim() !== '' ? value : null;
  };
  return {
    PAYMENTS_PROVIDERS: carried('PAYMENTS_PROVIDERS') ?? PAYMENTS_PROVIDERS_DEFAULT,
    PAYMENTS_KEY_MODE: carried('PAYMENTS_KEY_MODE') ?? defaultPaymentsKeyMode(env),
  };
}

function buildEnvBlockObject(profile, env, expected, committedVars = null) {
  const e = profile.environments[env];
  return {
    name: e.worker,
    d1_databases: [
      { binding: 'DB', database_name: e.d1.name, database_id: e.d1.id, migrations_dir: 'migrations' },
    ],
    kv_namespaces: [{ binding: e.kv?.binding || 'RATE_LIMIT_KV', id: e.kv?.id }],
    r2_buckets: [{ binding: 'R2', bucket_name: e.r2.bucket }],
    // A custom domain is only bound once the profile records that one was
    // attached. The switch lives in the profile — not in the provisioning
    // script — because every provision run regenerates this whole block, and
    // anything not derivable from the profile would be silently stripped.
    ...(e.customDomain ? { routes: [{ pattern: e.apiHost, custom_domain: true }] } : {}),
    vars: {
      ...deriveEnvVars(profile, env, expected),
      GOOGLE_CLIENT_ID: e.googleClientId || '<fill: Google OAuth client id (not a secret)>',
      ...derivePaymentVars(env, committedVars),
    },
    observability: { enabled: true, logs: { enabled: true } },
    // Workers Previews (RFC 0021): staging only, never production.
    ...(env === 'staging' ? { previews: derivePreviewsBlock(profile, env) } : {}),
  };
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function indent(text, pad) {
  return text
    .split('\n')
    .map((l) => (l.length ? pad + l : l))
    .join('\n');
}

/**
 * Idempotently insert/replace the label's generated env entries inside the
 * `"env": { … }` object of a wrangler.jsonc TEXT, between clear delimiters.
 * Existing (ArenaQuest) blocks are never touched. Pure: returns new text.
 */
export function scaffoldWranglerText(text, label, profile) {
  const startMark = `// >>> label:${label} (generated) >>>`;
  const endMark = `// <<< label:${label} <<<`;

  // 0. Read what the committed blocks say before they are removed: the payment
  //    vars are carried over (derivePaymentVars), everything else is re-derived.
  let committedEnv = {};
  try {
    committedEnv = parseJsonc(text).env ?? {};
  } catch {
    committedEnv = {};
  }
  const committedVars = (name) => committedEnv[name]?.vars ?? null;

  // 1. Remove any previous generated block for this label.
  const removeRe = new RegExp(
    `[ \\t]*${escapeRegExp(startMark)}[\\s\\S]*?${escapeRegExp(endMark)}\\n?`,
    'g',
  );
  let next = text.replace(removeRe, '');

  // 2. Build the JSON fragment for staging + production.
  const entries = {
    [`${label}-staging`]: buildEnvBlockObject(
      profile, 'staging', deriveExpected(profile, 'staging'), committedVars(`${label}-staging`),
    ),
    [label]: buildEnvBlockObject(
      profile, 'production', deriveExpected(profile, 'production'), committedVars(label),
    ),
  };
  const body = Object.entries(entries)
    .map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v, null, 2)},`)
    .join('\n');
  const pad = '\t\t';
  const fragment =
    `\n${indent(startMark, pad)}\n` +
    `${indent(body, pad)}\n` +
    `${indent(endMark, pad)}`;

  // 3. Insert right after the `"env": {` opening brace.
  const envOpenRe = /("env"\s*:\s*\{)/;
  if (!envOpenRe.test(next)) {
    throw new Error('could not locate the "env" object in the wrangler config');
  }
  next = next.replace(envOpenRe, `$1${fragment}`);
  return next;
}

// ════════════════════════════════════════════════════════════════════════════
// PURE: targeted JSONC surgery (the `previews` member only)
// ════════════════════════════════════════════════════════════════════════════
//
// scaffoldWranglerText regenerates a label's WHOLE delimited section, which on
// the committed wrangler.jsonc would also rewrite hand-kept comments and the
// dashboard-managed GOOGLE_CLIENT_ID lines. The writer below touches exactly
// one member — `env.<label>-staging.previews` — and preserves every other byte.

/** Index of the next significant character at or after `i` (skips whitespace and comments). */
function skipTrivia(text, i) {
  while (i < text.length) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue; }
    if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i);
      i = nl === -1 ? text.length : nl + 1;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) throw new Error('unterminated block comment');
      i = end + 2;
      continue;
    }
    break;
  }
  return i;
}

/** Index just past the string literal opening at `i`. */
function stringEnd(text, i) {
  const quote = text[i];
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') { j++; continue; }
    if (text[j] === quote) return j + 1;
  }
  throw new Error('unterminated string');
}

/** Index just past the JSONC value starting at `i` (object, array, string or scalar). */
function valueEnd(text, i) {
  const ch = text[i];
  if (ch === '"' || ch === "'") return stringEnd(text, i);
  if (ch === '{' || ch === '[') {
    let depth = 0;
    let j = i;
    while (j < text.length) {
      const c = text[j];
      if (c === '"' || c === "'") { j = stringEnd(text, j); continue; }
      if (c === '/' && (text[j + 1] === '/' || text[j + 1] === '*')) { j = skipTrivia(text, j); continue; }
      if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') {
        depth--;
        if (depth === 0) return j + 1;
      }
      j++;
    }
    throw new Error('unbalanced brackets');
  }
  let j = i;
  while (j < text.length && !/[\s,}\]/]/.test(text[j])) j++;
  return j;
}

/** Members of the object whose `{` is at `open`: [{ key, keyStart, valueStart, valueEnd }]. */
function objectMembers(text, open) {
  if (text[open] !== '{') throw new Error(`expected an object at offset ${open}`);
  const members = [];
  let i = skipTrivia(text, open + 1);
  while (i < text.length && text[i] !== '}') {
    if (text[i] !== '"' && text[i] !== "'") throw new Error(`expected a key at offset ${i}`);
    const keyStart = i;
    const keyEnd = stringEnd(text, i);
    const key = text.slice(keyStart + 1, keyEnd - 1);
    i = skipTrivia(text, keyEnd);
    if (text[i] !== ':') throw new Error(`expected ":" after key "${key}"`);
    const valueStart = skipTrivia(text, i + 1);
    const end = valueEnd(text, valueStart);
    members.push({ key, keyStart, valueStart, valueEnd: end });
    i = skipTrivia(text, end);
    if (text[i] === ',') i = skipTrivia(text, i + 1);
  }
  return members;
}

function memberValueStart(text, open, key) {
  const m = objectMembers(text, open).find((x) => x.key === key);
  return m ? m.valueStart : -1;
}

/** Leading whitespace of the line holding offset `i`, when only whitespace precedes it. */
function lineIndent(text, i) {
  const lineStart = text.lastIndexOf('\n', i - 1) + 1;
  const lead = text.slice(lineStart, i);
  return /^[ \t]*$/.test(lead) ? lead : '';
}

/**
 * Insert or replace ONLY `env.<label>-staging.previews` in a wrangler.jsonc
 * TEXT with derivePreviewsBlock(profile, 'staging'). Every byte outside that
 * one member — comments, other blocks, formatting — is preserved, and a second
 * run is a no-op. Pure: returns { text, changed, existed }.
 */
export function setPreviewsBlockText(text, label, profile) {
  const root = skipTrivia(text, 0);
  const envOpen = memberValueStart(text, root, 'env');
  if (envOpen === -1 || text[envOpen] !== '{') {
    throw new Error('could not locate the "env" object in the wrangler config');
  }
  const wEnv = `${label}-staging`;
  const stagingOpen = memberValueStart(text, envOpen, wEnv);
  if (stagingOpen === -1 || text[stagingOpen] !== '{') {
    throw new Error(`env.${wEnv} not found — scaffold the label first`);
  }
  const members = objectMembers(text, stagingOpen);
  if (members.length === 0) throw new Error(`env.${wEnv} is empty`);

  const pad = lineIndent(text, members[0].keyStart);
  const rendered = JSON.stringify(derivePreviewsBlock(profile, 'staging'), null, '\t')
    .split('\n')
    .join(`\n${pad}`);

  const existing = members.find((m) => m.key === 'previews');
  let next;
  if (existing) {
    next = text.slice(0, existing.valueStart) + rendered + text.slice(existing.valueEnd);
  } else {
    const last = members[members.length - 1];
    const after = skipTrivia(text, last.valueEnd);
    next = text[after] === ','
      ? `${text.slice(0, after + 1)}\n${pad}"previews": ${rendered}${text.slice(after + 1)}`
      : `${text.slice(0, last.valueEnd)},\n${pad}"previews": ${rendered}${text.slice(last.valueEnd)}`;
  }
  return { text: next, changed: next !== text, existed: Boolean(existing) };
}

/**
 * The provisioning command list a maintainer runs by hand (printed, never run).
 * `wranglerVars` are the `vars` of the env's Worker block: the secrets listed
 * are the ones active against the resolved vars, so a bound payment provider
 * gets its two `create-secrets.sh` lines and a label on `none` gets neither.
 */
export function provisioningCommands(profile, schema, env, wranglerVars = null) {
  const e = profile.environments[env];
  const resolved = resolveEnvVars(profile, env, wranglerVars);
  const wEnv = env === 'production' ? profile.label : `${profile.label}-staging`;
  const kvNamespace = kvNamespaceName(profile.label, env);
  const lines = [];
  lines.push(`# Cloudflare resources for ${profile.label} (${env}) — run these, then paste ids into the profile`);
  lines.push(`wrangler d1 create ${e.d1.name}`);
  lines.push(`wrangler kv namespace create ${kvNamespace}`);
  lines.push(`wrangler r2 bucket create ${e.r2.bucket}`);
  const pagesBranch = 'main';
  lines.push(`# Pages project: create "${e.pagesProject}" (dashboard) or: wrangler pages project create ${e.pagesProject} --production-branch ${pagesBranch}`);
  lines.push(`# Google OAuth: create a Web client and register the redirect URI:`);
  lines.push(`#   https://${e.apiHost}/auth/google/callback`);
  lines.push(`# Secrets (values entered interactively — never committed):`);
  for (const name of Object.keys(schema['api-secrets'] || {})) {
    const spec = schema['api-secrets'][name];
    if (!isActive(spec, resolved)) continue;
    lines.push(`${PATHS.createSecrets} ${name} --env ${wEnv}`);
  }
  for (const { key, detail } of externalConfirmations(schema, profile, env, resolved)) {
    if (key.startsWith(PAYMENT_WEBHOOK_CONFIRMATION_PREFIX)) lines.push(`# ${detail}`);
  }
  return lines.join('\n');
}

/** The per-label deploy-workflow build stanza (printed for the maintainer to paste). */
export function workflowStanza(profile, env) {
  const e = profile.environments[env];
  const b = profile.brand || {};
  return [
    `# --- ${profile.label} (${env}) — web build env (baked by the deploy CLI) ---`,
    `NEXT_PUBLIC_API_URL: https://${e.apiHost}`,
    `NEXT_PUBLIC_BRAND_SIGLA: ${b.NEXT_PUBLIC_BRAND_SIGLA ?? ''}`,
    `NEXT_PUBLIC_BRAND_NAME_PREFIX: ${b.NEXT_PUBLIC_BRAND_NAME_PREFIX ?? ''}`,
    `NEXT_PUBLIC_BRAND_NAME_ACCENT: ${b.NEXT_PUBLIC_BRAND_NAME_ACCENT ?? ''}`,
    `NEXT_PUBLIC_BRAND_POWERED_BY: ${b.NEXT_PUBLIC_BRAND_POWERED_BY ?? ''}`,
    `NEXT_PUBLIC_BRAND_ACCENT: ${b.NEXT_PUBLIC_BRAND_ACCENT ?? ''}`,
    `NEXT_PUBLIC_BRAND_WHATSAPP: ${b.NEXT_PUBLIC_BRAND_WHATSAPP ?? ''}`,
    `# Pages project: --project-name=${e.pagesProject}`,
    `# Worker: wrangler deploy --env ${env === 'production' ? profile.label : profile.label + '-staging'}`,
  ].join('\n');
}

// ════════════════════════════════════════════════════════════════════════════
// SIDE-EFFECTING: loaders & wrangler probes (CLI only)
// ════════════════════════════════════════════════════════════════════════════

function loadSchema() {
  return readJsonc(PATHS.schema);
}

function profilePath(label) {
  return join(PATHS.labelsDir, `${label}.jsonc`);
}

function loadProfile(label) {
  const p = profilePath(label);
  if (!existsSync(p)) throw new Error(`profile not found: config/labels/${label}.jsonc (run: make label-new LABEL=${label})`);
  return readJsonc(p);
}

function wranglerEnvName(label, env) {
  return env === 'production' ? label : `${label}-staging`;
}

/** Return an existing env.<name> block of wrangler.jsonc, or null. Read-only. */
export function readWranglerEnvBlock(label, env, path = PATHS.wrangler) {
  if (!existsSync(path)) return null;
  let cfg;
  try {
    cfg = readJsonc(path);
  } catch {
    return null;
  }
  return cfg.env?.[wranglerEnvName(label, env)] ?? null;
}

/**
 * Run a read-only wrangler command in apps/api. Returns { ok, stdout }.
 * Never throws; any failure (missing binary, not logged in, non-zero exit)
 * yields ok:false so the caller reports ⚠️ skipped — never a false ✅.
 */
function runWrangler(args) {
  try {
    const res = spawnSync('npx', ['wrangler', ...args], {
      cwd: join(ROOT, 'apps', 'api'),
      encoding: 'utf8',
      timeout: 60000,
    });
    if (res.error || res.status !== 0) return { ok: false, stdout: '' };
    return { ok: true, stdout: res.stdout || '' };
  } catch {
    return { ok: false, stdout: '' };
  }
}

/**
 * Secret NAMES present for an env (presence only — values never requested).
 * Returns { ok, names }. ok:false → creds/command unavailable → skip.
 */
export function listSecretNames(label, env) {
  const wEnv = wranglerEnvName(label, env);
  // `wrangler secret list` takes --format {json,pretty} — there is no --json.
  // Passing --json makes wrangler print help and exit non-zero, which silently
  // downgraded every api-secrets row to "skipped (no creds)".
  const res = runWrangler(['secret', 'list', '--env', wEnv, '--format', 'json']);
  if (!res.ok) return { ok: false, names: [] };
  try {
    const arr = JSON.parse(res.stdout);
    return { ok: true, names: arr.map((s) => s.name).filter(Boolean) };
  } catch {
    return { ok: false, names: [] };
  }
}

function resourceList(kind) {
  const map = {
    d1: ['d1', 'list', '--json'],
    kv: ['kv', 'namespace', 'list'],
    r2: ['r2', 'bucket', 'list'],
    pagesProject: ['pages', 'project', 'list'],
  };
  const args = map[kind];
  if (!args) return { ok: false, stdout: '' };
  return runWrangler(args);
}

// ════════════════════════════════════════════════════════════════════════════
// SIDE-EFFECTING: subcommands
// ════════════════════════════════════════════════════════════════════════════

function cmdCheck(label, env) {
  const schema = loadSchema();
  const profile = loadProfile(label);
  if (!profile.environments?.[env]) {
    console.error(`Error: profile "${label}" has no "${env}" environment.`);
    return 1;
  }
  const e = profile.environments[env];
  const expected = deriveExpected(profile, env);
  const envBlock = readWranglerEnvBlock(label, env);
  const wranglerVars = envBlock?.vars ?? null;
  const resolved = buildResolved(profile, env, expected, wranglerVars);
  const wEnv = wranglerEnvName(label, env);
  const results = [];

  // ── build keys (brand + NEXT_PUBLIC_API_URL) ──────────────────────────────
  for (const [key, spec] of Object.entries(schema.build)) {
    if (!isActive(spec, resolved)) continue;
    const v = resolved[key];
    if (v === undefined || String(v).trim() === '') {
      results.push({ group: 'build', key, status: 'fail', detail: 'missing build value', fix: `set ${key} in the profile brand block / deploy stanza` });
    } else {
      results.push({ group: 'build', key, status: 'pass', detail: spec.derivedFrom ? `derived from ${spec.derivedFrom}` : 'from brand' });
    }
  }

  // ── api-vars: presence + coherence + policy ───────────────────────────────
  const coherence = checkCoherence(expected, resolved);
  const coherentKeys = new Set(coherence.map((m) => m.key));
  for (const [key, spec] of Object.entries(schema['api-vars'])) {
    if (!isActive(spec, resolved)) continue;
    const v = resolved[key];
    if (v === undefined || String(v).trim() === '') {
      const src = wranglerVars ? `env.${wEnv}.vars` : 'profile';
      results.push({ group: 'api-vars', key, status: 'fail', detail: `missing in ${src}`, fix: key === 'GOOGLE_CLIENT_ID' ? `add GOOGLE_CLIENT_ID to env.${wEnv}.vars (run: make label-scaffold LABEL=${label})` : `set ${key}` });
      continue;
    }
    if (coherentKeys.has(key)) {
      const m = coherence.find((x) => x.key === key);
      results.push({ group: 'api-vars', key, status: 'fail', detail: `incoherent: expected ${m.expected}`, fix: `re-scaffold to re-derive ${key} from anchors` });
      continue;
    }
    if (spec.policy === 'no-wildcard-in-prod-staging') {
      const violations = checkPolicy(v, env);
      if (violations.length) {
        results.push({ group: 'api-vars', key, status: 'fail', detail: `policy: ${violations[0].reason}`, fix: 'remove the wildcard origin (exact-origin only in staging/prod)' });
        continue;
      }
      results.push({ group: 'api-vars', key, status: 'pass', detail: 'coherent, policy ok' });
      continue;
    }
    if (key === 'COOKIE_SAMESITE') {
      const site = checkCookieSite(expected.NEXT_PUBLIC_API_URL, expected.NEXT_PUBLIC_SITE_URL, v);
      if (site.status === 'fail') {
        results.push({ group: 'api-vars', key, status: 'fail', detail: site.reason, fix: 'put apiHost and webOrigin on the same registrable domain (e.g. api.<site> + <site>)' });
        continue;
      }
      if (site.status === 'warn') {
        results.push({ group: 'api-vars', key, status: 'manual', detail: site.reason, fix: 'serve the API from a subdomain of the web origin' });
        continue;
      }
      results.push({ group: 'api-vars', key, status: 'pass', detail: `present, same site (${site.webSite})` });
      continue;
    }
    results.push({ group: 'api-vars', key, status: 'pass', detail: spec.derivedFrom ? `coherent with ${spec.derivedFrom}` : 'present' });
  }

  // ── previews: staging must match its derivation, production must have none ─
  if (envBlock) {
    const problems = checkPreviewsBlock(profile, env, envBlock.previews);
    const fix = env === 'production'
      ? `remove "previews" from env.${wEnv} (previews are staging-only)`
      : `node scripts/label.mjs previews ${label} --write`;
    if (problems.length === 0) {
      results.push({ group: 'previews', key: 'previews', status: 'pass', detail: env === 'production' ? 'absent (production)' : 'coherent with the staging bindings' });
    }
    for (const p of problems) {
      const detail = p.expected === undefined && p.actual === undefined
        ? p.reason
        : `${p.reason}: expected ${JSON.stringify(p.expected)}, got ${JSON.stringify(p.actual)}`;
      results.push({ group: 'previews', key: p.path, status: 'fail', detail, fix });
    }
  }

  // ── api-secrets: presence by NAME (values never read) ─────────────────────
  const secrets = listSecretNames(label, env);
  for (const [key, spec] of Object.entries(schema['api-secrets'])) {
    if (!isActive(spec, resolved)) continue;
    if (!secrets.ok) {
      results.push({ group: 'api-secrets', key, status: 'skip', detail: `skipped (no wrangler creds for --env ${wEnv})`, fix: `${PATHS.createSecrets} ${key} --env ${wEnv}` });
      continue;
    }
    if (secrets.names.includes(key)) {
      results.push({ group: 'api-secrets', key, status: 'pass', detail: 'set' });
    } else {
      results.push({ group: 'api-secrets', key, status: 'fail', detail: 'not set', fix: `${PATHS.createSecrets} ${key} --env ${wEnv}` });
    }
  }

  // ── cf-resources: presence by unique identifier (skip when creds absent) ──
  // Match each resource on its *label-unique* identifier: the concrete name
  // for worker/pages/d1/r2, and the namespace *id* for KV (the binding name
  // "RATE_LIMIT_KV" is shared across tenants and would false-green on a match).
  const isPlaceholder = (v) => !v || String(v).includes('<');
  const resourceTargets = [
    { key: 'worker', name: e.worker, kind: null, match: e.worker, create: `wrangler deploy --env ${wEnv}` },
    { key: 'pagesProject', name: e.pagesProject, kind: 'pagesProject', match: e.pagesProject, create: `wrangler pages project create ${e.pagesProject}` },
    { key: 'd1', name: e.d1?.name, kind: 'd1', match: e.d1?.name, create: `wrangler d1 create ${e.d1?.name}` },
    { key: 'kv', name: `${e.kv?.binding} (${e.kv?.id})`, kind: 'kv', match: e.kv?.id, create: `wrangler kv namespace create ${kvNamespaceName(label, env)}  (then paste the id into the profile)` },
    { key: 'r2', name: e.r2?.bucket, kind: 'r2', match: e.r2?.bucket, create: `wrangler r2 bucket create ${e.r2?.bucket}` },
  ];
  for (const t of resourceTargets) {
    const label0 = `${t.key} ${t.name}`;
    if (!t.kind) {
      results.push({ group: 'cf-resources', key: label0, status: 'skip', detail: 'skipped (verify after first deploy)', fix: t.create });
      continue;
    }
    if (isPlaceholder(t.match)) {
      results.push({ group: 'cf-resources', key: label0, status: 'fail', detail: 'id not set in profile (resource not created yet)', fix: t.create });
      continue;
    }
    const listed = resourceList(t.kind);
    if (!listed.ok) {
      results.push({ group: 'cf-resources', key: label0, status: 'skip', detail: 'skipped (no wrangler creds)', fix: t.create });
      continue;
    }
    if (listed.stdout.includes(t.match)) {
      results.push({ group: 'cf-resources', key: label0, status: 'pass', detail: 'exists' });
    } else {
      results.push({ group: 'cf-resources', key: label0, status: 'fail', detail: 'not found', fix: t.create });
    }
  }

  // ── external: manual confirmations carrying the exact value ───────────────
  for (const { key, detail } of externalConfirmations(schema, profile, env, resolved)) {
    results.push({ group: 'external', key, status: 'manual', detail });
  }

  console.log(formatChecklist(label, env, profile.displayName, results));
  return mapExitCode(results);
}

function cmdCheckSchema() {
  const schema = loadSchema();
  const devVars = readFileSync(PATHS.devVarsExample, 'utf8');
  const webEnv = readFileSync(PATHS.webEnvExample, 'utf8');
  const has = (text, key) => new RegExp(`^\\s*${escapeRegExp(key)}=`, 'm').test(text);

  const missing = [];
  // build (required) ⊆ apps/web/.env.example
  for (const [key, spec] of Object.entries(schema.build)) {
    if (!spec.required) continue;
    if (!has(webEnv, key)) missing.push({ key, file: 'apps/web/.env.example' });
  }
  // api-secrets (required) ⊆ apps/api/.dev.vars.example
  for (const [key, spec] of Object.entries(schema['api-secrets'])) {
    if (!spec.required) continue;
    if (!has(devVars, key)) missing.push({ key, file: 'apps/api/.dev.vars.example' });
  }
  // api-vars (required, .dev.vars surface = not the wrangler-only r2 vars)
  for (const [key, spec] of Object.entries(schema['api-vars'])) {
    if (!spec.required || spec.from === 'r2') continue;
    if (!has(devVars, key)) missing.push({ key, file: 'apps/api/.dev.vars.example' });
  }

  if (missing.length === 0) {
    console.log('check --schema: ✅ every required schema key is present in its *.example template.');
    return 0;
  }
  console.log('check --schema: ❌ required schema keys missing from templates:');
  for (const m of missing) console.log(`  - ${m.key}  (add to ${m.file})`);
  return 1;
}

function cmdNew(label) {
  const p = profilePath(label);
  if (existsSync(p)) {
    console.error(`Error: config/labels/${label}.jsonc already exists — refusing to clobber.`);
    return 1;
  }
  const skeleton = `/**
 * ${label} — label profile (RFC 0007). Edit the two anchors per environment
 * (apiHost, webOrigin) and the brand block; everything else is derived by
 * scripts/label.mjs. Paste resource ids after running the printed
 * \`wrangler … create\` commands (make label-scaffold LABEL=${label}).
 */
{
  "label": "${label}",
  "displayName": "<fill: display name>",
  "brand": {
    "NEXT_PUBLIC_BRAND_SIGLA": "<fill>",
    "NEXT_PUBLIC_BRAND_NAME_PREFIX": "<fill>",
    "NEXT_PUBLIC_BRAND_NAME_ACCENT": "<fill or empty>",
    "NEXT_PUBLIC_BRAND_POWERED_BY": "",
    "NEXT_PUBLIC_BRAND_ACCENT": "",
    "NEXT_PUBLIC_BRAND_WHATSAPP": ""
  },
  "environments": {
    "staging": {
      "apiHost":      "<fill: api host, e.g. api-${label}-staging.<acct>.workers.dev>",
      "webOrigin":    "<fill: web origin, e.g. ${label}-web-staging.pages.dev>",
      "worker":       "api-${label}-staging",
      "pagesProject": "${label}-web-staging",
      "d1":   { "name": "${label}-db-staging", "id": "<fill after create>" },
      "kv":   { "binding": "RATE_LIMIT_KV", "id": "<fill after create>" },
      "r2":   { "bucket": "${label}-media-staging", "s3Endpoint": "https://<acct>.r2.cloudflarestorage.com" },
      "cookieSameSite": "None",
      "mail": { "driver": "resend", "from": "<fill: Display Name <noreply@example.com>>" }
    },
    "production": {
      "apiHost":      "<fill: production api host>",
      "webOrigin":    "<fill: production web origin>",
      "worker":       "api-${label}",
      "pagesProject": "${label}-web",
      "d1":   { "name": "${label}-db", "id": "<fill after create>" },
      "kv":   { "binding": "RATE_LIMIT_KV", "id": "<fill after create>" },
      "r2":   { "bucket": "${label}-media", "s3Endpoint": "https://<acct>.r2.cloudflarestorage.com" },
      "cookieSameSite": "Strict",
      "mail": { "driver": "resend", "from": "<fill: Display Name <noreply@example.com>>" }
    }
  }
}
`;
  writeFileSync(p, skeleton);
  console.log(`Created config/labels/${label}.jsonc — edit the two anchors per env + the brand block, then: make label-scaffold LABEL=${label}`);
  return 0;
}

function cmdScaffold(label, outPath) {
  const schema = loadSchema();
  const profile = loadProfile(label);
  const target = outPath || PATHS.wrangler;
  if (!existsSync(target)) {
    console.error(`Error: wrangler target not found: ${target}`);
    return 1;
  }
  const before = readFileSync(target, 'utf8');
  const after = scaffoldWranglerText(before, label, profile);
  writeFileSync(target, after);
  console.log(`Wrote env.${label}-staging / env.${label} block to ${target} (delimited, idempotent).`);
  console.log('');
  console.log('── Deploy-workflow stanzas (paste into .github/workflows/* — not auto-written) ──');
  console.log(workflowStanza(profile, 'staging'));
  console.log('');
  console.log(workflowStanza(profile, 'production'));
  console.log('');
  console.log('── Provisioning commands (run by hand — nothing below is executed) ──');
  const written = parseJsonc(after).env ?? {};
  console.log(provisioningCommands(profile, schema, 'staging', written[`${label}-staging`]?.vars ?? null));
  console.log('');
  console.log(provisioningCommands(profile, schema, 'production', written[label]?.vars ?? null));
  return 0;
}

function cmdPreviews(label, write, outPath) {
  const profile = loadProfile(label);
  const target = outPath || PATHS.wrangler;
  if (!existsSync(target)) {
    console.error(`Error: wrangler target not found: ${target}`);
    return 1;
  }
  const before = readFileSync(target, 'utf8');
  const { text, changed, existed } = setPreviewsBlockText(before, label, profile);
  const where = `env.${label}-staging.previews`;
  if (!changed) {
    console.log(`${where} is already up to date in ${target} — nothing to do.`);
    return 0;
  }
  console.log(`${where} would be ${existed ? 'replaced' : 'inserted'} with:`);
  console.log(JSON.stringify(derivePreviewsBlock(profile, 'staging'), null, 2));
  if (!write) {
    console.log('\nDry run — re-run with --write to apply (only that member changes).');
    return 0;
  }
  writeFileSync(target, text);
  console.log(`\nWrote ${where} to ${target} (every other byte preserved).`);
  return 0;
}

// ════════════════════════════════════════════════════════════════════════════
// CLI dispatch
// ════════════════════════════════════════════════════════════════════════════

function getFlag(argv, name) {
  const i = argv.indexOf(name);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : null;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case 'new': {
      if (!rest[0]) { console.error('Usage: label.mjs new <label>'); return 1; }
      return cmdNew(rest[0]);
    }
    case 'scaffold': {
      if (!rest[0]) { console.error('Usage: label.mjs scaffold <label> [--out <path>]'); return 1; }
      return cmdScaffold(rest[0], getFlag(rest, '--out'));
    }
    case 'check': {
      if (rest.includes('--schema')) return cmdCheckSchema();
      if (!rest[0] || rest[0].startsWith('--')) { console.error('Usage: label.mjs check <label> --env <staging|production>'); return 1; }
      const env = getFlag(rest, '--env') || 'staging';
      if (env !== 'staging' && env !== 'production') { console.error('--env must be staging or production'); return 1; }
      return cmdCheck(rest[0], env);
    }
    case 'previews': {
      if (!rest[0] || rest[0].startsWith('--')) { console.error('Usage: label.mjs previews <label> [--write] [--out <path>]'); return 1; }
      return cmdPreviews(rest[0], rest.includes('--write'), getFlag(rest, '--out'));
    }
    default:
      console.error('Usage: label.mjs <new|scaffold|check|previews> …');
      return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  let code = 1;
  try {
    code = main(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    code = 1;
  }
  process.exit(code);
}
