#!/usr/bin/env node
/**
 * Provision Cloudflare resources for a white-label profile.
 *
 * Staging is the default. Production is opt-in and has its own confirmation
 * gate, so a normal `make set-new-label LABEL=x` cannot create production
 * resources accidentally.
 *
 * The script deliberately does not use Wrangler's --update-config option.
 * Resource IDs belong in config/labels/<label>.jsonc, which is the profile
 * source of truth; apps/api/wrangler.jsonc is regenerated from that profile.
 *
 * Both the data plane and the backend are provisioned, so a new label comes up
 * with a Worker that actually serves authenticated traffic:
 *
 *   d1 → kv → r2 → subdomain → write profile+wrangler → cors → pages
 *      → secrets → worker → [domain] → report
 *
 * Two ordering constraints carry the design:
 *   1. The profile/wrangler write MUST precede every `--env <wranglerEnv>`
 *      command — wrangler resolves the target script name from the generated
 *      env block, and without it `secret put --env x` fails or (worse) targets
 *      the top-level `api` Worker.
 *   2. Secrets MUST precede the first deploy. `wrangler secret put` creates a
 *      draft Worker when none exists and deploys never delete secrets, so
 *      setting JWT_SECRET first means the first real deploy boots with a valid
 *      signing key. The reverse order leaves a live Worker returning 500 on
 *      every authenticated route (JwtAuthAdapter throws without it).
 *
 * Secret hygiene: JWT_SECRET is generated here and handed to wrangler over
 * stdin. Secret VALUES are never logged, never placed in argv, and never
 * written to disk. Externally-valued secrets (R2_*, GOOGLE_CLIENT_SECRET,
 * RESEND_API_KEY, and the `PAYMENTS_<PROVIDER>_SECRET_KEY` /
 * `PAYMENTS_<PROVIDER>_WEBHOOK_SECRET` pair of every provider the env's
 * PAYMENTS_PROVIDERS names — RFC 0026 section 8) are only ever *detected* by
 * name and reported. JWT_SECRET stays the only secret this script generates.
 *
 * Workers Previews (RFC 0021): for a STAGING env the `secrets` group also
 * covers the Preview base config (`wrangler preview base-config secret …
 * --env <label>-staging`), which previews inherit instead of the staging
 * Worker's own secrets. Same contract: JWT_SECRET generated here, piped over
 * stdin, set only when absent; the external ones detected by name and reported.
 * Production has no previews, so its secrets group never touches them.
 *
 * Backups (RFC 0025): a PRODUCTION env also gets its backup bucket
 * (`environments.production.backup.bucket`) with two lifecycle rules derived
 * from the profile's `retention` block (daily dumps, monthly dumps). Staging
 * is disposable (RFC 0021 §4) and gets none — the dry run says so.
 *
 * `--check` is the read-only twin of a provisioning run: it walks the SAME
 * plan, executes only each step's probe (`… list`) and reports every resource
 * as present / missing / unknown and every secret by NAME, each gap with its
 * fix command. No create / put / set / deploy command is reachable from it.
 */

import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  PATHS,
  parseJsonc,
  scaffoldWranglerText,
  deriveCorsRules,
  renderCorsFile,
  workersDevHost,
  kvNamespaceName,
  isActive,
  resolveEnvVars,
  externalConfirmations,
  readWranglerEnvBlock,
  PAYMENT_WEBHOOK_CONFIRMATION_PREFIX,
  backupBucketName, backupPrefix,
  validateProfile,
  formatChecklist,
  mapExitCode,
} from '../label.mjs';
import { confirmProduction } from '../deploy/core.mjs';
import log from '../lib/log.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const PROFILE_DIR = join(ROOT, 'config', 'labels');
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
const ACCOUNT_RESOURCE_ID_RE = /\b[0-9a-f]{32}\b/i;
const CF_API = 'https://api.cloudflare.com/client/v4';

/** `--only` groups. `all` runs the full pipeline. */
export const ONLY_STEPS = ['all', 'backup', 'cors', 'secrets', 'worker', 'domain'];

const ENVIRONMENTS = ['staging', 'production'];

function usage() {
  console.log(`Usage: node scripts/cloudflare/provision-label.mjs <label> [options]
       node scripts/cloudflare/provision-label.mjs --label <label> -e <env> --check [--json]

Options:
  --label <label> The label (alias of the positional argument)
  --production    Provision production after staging and a second confirmation
  -e, --env <env> Target ONE environment (staging | production) instead of the default
  --yes           Bypass the production prompt (or use CONFIRM=1)
  --with-domain   Attach the apiHost custom domain when its zone is in the account
  --only <step>   Run one group only: ${ONLY_STEPS.join(' | ')} (default: all)
  --dry-run       Print the planned commands without changing Cloudflare or files
  --check         Read-only: report which resources exist and which secrets are set
                  (by name) for one environment, each gap with its fix command
  --json          With --check: print the report as JSON instead of the checklist`);
}

export function parseArgs(argv) {
  const args = {
    label: null,
    production: false,
    yes: false,
    dryRun: false,
    withDomain: false,
    only: 'all',
    env: null,
    check: false,
    json: false,
  };
  const seen = new Set();

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--production' || arg === '-p') args.production = true;
    else if (arg === '--yes') args.yes = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--with-domain') args.withDomain = true;
    else if (arg === '--check') args.check = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--only') {
      const value = argv[++i];
      if (!ONLY_STEPS.includes(value)) {
        throw new Error(`--only must be one of: ${ONLY_STEPS.join(', ')}`);
      }
      args.only = value;
    } else if (arg === '--env' || arg === '-e') {
      const value = argv[++i];
      if (!ENVIRONMENTS.includes(value)) {
        throw new Error(`${arg} must be one of: ${ENVIRONMENTS.join(', ')}`);
      }
      args.env = value;
    } else if (arg === '--label') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) throw new Error('--label needs a value');
      if (args.label) throw new Error(`unexpected argument: ${value}`);
      args.label = value;
    } else if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
    else if (args.label) throw new Error(`unexpected argument: ${arg}`);
    else args.label = arg;
    seen.add(arg);
  }

  if (args.help) return args;
  if (!args.label) throw new Error('label is required');
  if (args.env && args.production) {
    throw new Error('--env and --production are mutually exclusive (use -e production)');
  }
  if (args.check) {
    // --check is read-only by construction: none of the provisioning knobs may
    // reach it, so a typo cannot turn a report into a write.
    const incompatible = ['--dry-run', '--only', '--with-domain', '--yes', '--production', '-p']
      .filter((flag) => seen.has(flag));
    if (incompatible.length) {
      throw new Error(`--check is read-only and cannot be combined with ${incompatible.join(', ')}`);
    }
  } else if (args.json) {
    throw new Error('--json is only valid together with --check');
  }
  return args;
}

// ════════════════════════════════════════════════════════════════════════════
// Command plumbing
// ════════════════════════════════════════════════════════════════════════════

/** Full argv for a wrangler invocation through the repo pin. */
function wranglerArgv(scope, ...args) {
  return ['pnpm', '--filter', scope, 'exec', 'wrangler', ...args];
}

export function renderCommand(argv) {
  return argv.join(' ');
}

function childEnv() {
  const env = { ...process.env };
  if (env.CF_ACCOUNT_ID && !env.CLOUDFLARE_ACCOUNT_ID) env.CLOUDFLARE_ACCOUNT_ID = env.CF_ACCOUNT_ID;
  if (env.CF_API_TOKEN && !env.CLOUDFLARE_API_TOKEN) env.CLOUDFLARE_API_TOKEN = env.CF_API_TOKEN;
  return env;
}

function runCommand(argv, { allowFailure = false, quiet = false } = {}) {
  if (!quiet) log.cmd(renderCommand(argv));
  const result = spawnSync(argv[0], argv.slice(1), {
    cwd: ROOT,
    encoding: 'utf8',
    env: childEnv(),
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`command failed (exit ${result.status ?? 'signal'}): ${renderCommand(argv)}\n${output.trim()}`);
  }
  return { ...result, output };
}

function resourceId(value) {
  const text = String(value || '');
  return text.match(UUID_RE)?.[0] || text.match(ACCOUNT_RESOURCE_ID_RE)?.[0] || null;
}

function parseJsonOutput(output) {
  const text = String(output || '').trim();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function findJsonResource(value, name, idKeys) {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findJsonResource(item, name, idKeys);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== 'object') return null;

  const names = [value.name, value.title, value.project_name, value.projectName, value['Project Name']];
  if (names.includes(name)) {
    for (const key of idKeys) {
      const id = resourceId(value[key]);
      if (id) return id;
    }
  }
  for (const child of Object.values(value)) {
    const found = findJsonResource(child, name, idKeys);
    if (found) return found;
  }
  return null;
}

function hasJsonResource(value, name) {
  if (Array.isArray(value)) return value.some((item) => hasJsonResource(item, name));
  if (!value || typeof value !== 'object') return false;
  const names = [value.name, value.title, value.project_name, value.projectName, value['Project Name']];
  if (names.includes(name)) return true;
  return Object.values(value).some((child) => hasJsonResource(child, name));
}

function findTextResource(output, names) {
  const lines = String(output || '').split(/\r?\n/);
  for (const name of names) {
    const line = lines.find((candidate) => candidate.includes(name));
    const id = resourceId(line);
    if (line && id) return id;
  }
  return null;
}

export function isPlaceholder(value) {
  return !value || /<[^>]+>/.test(String(value));
}

function accountId() {
  const id = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!id) {
    throw new Error('Cloudflare account ID is missing; export CF_ACCOUNT_ID or CLOUDFLARE_ACCOUNT_ID first.');
  }
  if (!ACCOUNT_RESOURCE_ID_RE.test(id)) {
    throw new Error('Cloudflare account ID must be a 32-character hexadecimal ID.');
  }
  return id;
}

function profilePath(label) {
  return join(PROFILE_DIR, `${label}.jsonc`);
}

function loadProfile(label) {
  const path = profilePath(label);
  if (!existsSync(path)) throw new Error(`profile not found: config/labels/${label}.jsonc`);
  const text = readFileSync(path, 'utf8');
  const profile = parseJsonc(text);
  if (profile.label !== label) throw new Error(`profile label mismatch: expected ${label}`);
  for (const env of ENVIRONMENTS) {
    if (!profile.environments?.[env]) throw new Error(`profile has no ${env} environment`);
  }
  validateProfile(profile, loadSchema());
  return { path, text, profile };
}

function loadSchema() {
  return parseJsonc(readFileSync(PATHS.schema, 'utf8'));
}

export function wranglerEnvName(label, env) {
  return env === 'production' ? label : `${label}-staging`;
}

export function pagesProductionBranch() {
  // `main` is the only long-lived branch: staging and production both deploy from
  // it. A staging project created with `develop` (the former trunk) serves a
  // deploy from `main` only on the alias main.<project>.pages.dev.
  return 'main';
}

/**
 * True when `id` is one of the D1 databases `wrangler d1 list --json` returned.
 * A profile can carry the id of a database that was since deleted; trusting it
 * skips the create and leaves every later step pointing at nothing.
 */
export function d1IdInList(listOutput, id) {
  let parsed;
  try { parsed = JSON.parse(listOutput); } catch { return false; }
  return Array.isArray(parsed) && parsed.some((db) => db && (db.uuid === id || db.id === id));
}

/**
 * Deterministic temp path for the derived CORS document, so the command the
 * plan PRINTS is byte-identical to the one it RUNS. Absolute, because wrangler
 * runs with cwd=apps/api under `pnpm --filter api exec`.
 */
function corsFilePath(label, env) {
  return join(tmpdir(), `aq-cors-${label}-${env}.json`);
}

/** Same contract as corsFilePath, for the backup bucket's lifecycle document. */
function backupLifecycleFilePath(label, env) {
  return join(tmpdir(), `aq-backup-lifecycle-${label}-${env}.json`);
}

const DAY_SECONDS = 86_400;

/**
 * The lifecycle rules of the backup bucket, derived from the profile's
 * `backup.retention` block (RFC 0025 §4). Pure. Empty for an env with no
 * backup bucket (staging).
 *
 * Key layout: daily dumps live under `d1/<env>/daily/` and expire after
 * `dailyDays`; the monthly keeper copies live under `d1/<env>/monthly/` and
 * expire after `monthlyMonths` months (365/12 days each). The two prefixes are
 * disjoint, so the daily rule can never reap a monthly object. Tasks 02/03
 * read the retention values from the profile, not from here.
 */
export function backupLifecycleRules(profile, env) {
  const bucket = backupBucketName(profile, env);
  if (!bucket) return [];
  const { dailyDays, monthlyMonths } = profile.environments[env].backup.retention;
  const monthlyDays = Math.round((monthlyMonths * 365) / 12);
  const expireAfter = (days) => ({ condition: { type: 'Age', maxAge: days * DAY_SECONDS } });
  // In a shared bucket the label's folder scopes both the keys and the rule ids,
  // so one label's rules never match — or replace — another label's.
  const folder = backupPrefix(profile, env);
  const root = folder ? `${folder}/` : '';
  const idOf = (name) => (folder ? `${folder}-${name}` : name);
  return [
    {
      id: idOf('d1-daily'),
      enabled: true,
      conditions: { prefix: `${root}d1/${env}/daily/` },
      deleteObjectsTransition: expireAfter(dailyDays),
    },
    {
      id: idOf('d1-monthly'),
      enabled: true,
      conditions: { prefix: `${root}d1/${env}/monthly/` },
      deleteObjectsTransition: expireAfter(monthlyDays),
    },
  ];
}

/** `wrangler r2 bucket lifecycle add` for one derived rule — touches that rule only. */
export function lifecycleAddCommand(bucket, rule) {
  const days = rule.deleteObjectsTransition.condition.maxAge / DAY_SECONDS;
  return wranglerArgv('api', 'r2', 'bucket', 'lifecycle', 'add', bucket, rule.id, rule.conditions.prefix,
    '--expire-days', String(days), '-y');
}

/** The document `wrangler r2 bucket lifecycle set --file` reads. */
export function renderLifecycleFile(rules) {
  return `${JSON.stringify({ rules }, null, 2)}\n`;
}

function describeLifecycleRule(rule) {
  const days = rule.deleteObjectsTransition.condition.maxAge / DAY_SECONDS;
  return `${rule.id}: ${rule.conditions.prefix} expires after ${days} days`;
}

/**
 * Names of the externally-valued secrets an env needs (schema `api-secrets`
 * minus JWT_SECRET, which provisioning generates). A conditional secret counts
 * only while its `requiredWhen` holds against the env's RESOLVED vars — the
 * profile plus `wranglerVars`, the `vars` of the committed Worker block:
 * RESEND_API_KEY when MAIL_DRIVER is resend, and the two
 * `PAYMENTS_<PROVIDER>_*` secrets of every provider PAYMENTS_PROVIDERS names
 * (RFC 0026 section 8). With no block (`null`) the profile alone decides, so
 * no payment secret is named. Pure: schema and vars are passed in.
 */
export function externalSecretNames(schema, profile, env, wranglerVars = null) {
  const section = schema?.['api-secrets'] || {};
  const resolved = resolveEnvVars(profile, env, wranglerVars);
  return Object.entries(section)
    .filter(([name]) => name !== 'JWT_SECRET')
    .filter(([, spec]) => isActive(spec, resolved))
    .map(([name]) => name);
}

/**
 * The committed vars `requiredWhen` conditions are evaluated against, read from
 * apps/api/wrangler.jsonc: `worker` is `env.<wEnv>.vars`, `preview` is
 * `env.<wEnv>.previews.vars` (staging only). Either is null when absent. A
 * preview block carries no PAYMENTS_PROVIDERS by design (RFC 0026 section 8),
 * so no payment secret is ever expected on the Preview base config.
 * Read-only; `path` is injectable for tests.
 */
export function committedEnvVars(label, env, path = PATHS.wrangler) {
  const block = readWranglerEnvBlock(label, env, path);
  return { worker: block?.vars ?? null, preview: block?.previews?.vars ?? null };
}

/**
 * The webhook reminders of an env: one `{ key, detail }` per provider
 * PAYMENTS_PROVIDERS names, the detail carrying the notification URL
 * (`https://<apiHost>/v1/webhooks/payments/<provider>`) and what the operator
 * confirms at that provider. Empty for a label on `none`. Nothing can probe
 * the provider's side, so these are statements for the operator, never a
 * present/missing verdict. Pure.
 */
export function paymentWebhookReminders(schema, profile, env, wranglerVars = null) {
  const resolved = resolveEnvVars(profile, env, wranglerVars);
  return externalConfirmations(schema, profile, env, resolved)
    .filter((c) => c.key.startsWith(PAYMENT_WEBHOOK_CONFIRMATION_PREFIX))
    .map(({ key, detail }) => ({ key, detail }));
}

/**
 * The key mode an env declares — `PAYMENTS_KEY_MODE` of its committed Worker
 * block, `test` when absent (what the Worker assumes) — or `null` when no
 * provider is bound, so a label on `none` reports nothing. The value is given
 * back as written: it is a declaration the integrator owns, and nothing here
 * (or in the Worker) reads a key to check it. Pure.
 */
export function declaredPaymentsKeyMode(schema, profile, env, wranglerVars = null) {
  if (paymentWebhookReminders(schema, profile, env, wranglerVars).length === 0) return null;
  const raw = wranglerVars?.PAYMENTS_KEY_MODE;
  return raw === undefined || raw === null || String(raw).trim() === '' ? 'test' : String(raw).trim();
}

/**
 * What to do with a generated secret given the names already set:
 *   'unknown' — the list failed (null): do nothing, never read it as absent;
 *   'keep'    — already set: never overwritten;
 *   'put'     — absent: generate and pipe over stdin.
 */
export function secretAction(names, name) {
  if (names === null) return 'unknown';
  return names.includes(name) ? 'keep' : 'put';
}

/** The fix command for a missing Preview base-config secret (value typed interactively). */
export function previewSecretFixCommand(name, wranglerEnv) {
  return renderCommand(wranglerArgv('api', 'preview', 'base-config', 'secret', 'put', name, '--env', wranglerEnv));
}

// ════════════════════════════════════════════════════════════════════════════
// PURE: the provisioning plan
// ════════════════════════════════════════════════════════════════════════════

/**
 * The ordered list of steps for one label/environment.
 *
 * Both `--dry-run` (which prints it) and the executor (which walks it) consume
 * this one array, so a step can never be executed without appearing in the
 * dry run. Commands are the *planned* ones — an `ensure*` step skips its
 * create command when the resource already exists.
 */
export function buildProvisionPlan(profile, env, options = {}) {
  const { withDomain = false, only = 'all', schema = null, vars = null } = options;
  const label = profile.label;
  const externalNames = schema ? externalSecretNames(schema, profile, env, vars?.worker ?? null) : [];
  const previewExternalNames = schema ? externalSecretNames(schema, profile, env, vars?.preview ?? null) : [];
  const e = profile.environments[env];
  const wEnv = wranglerEnvName(label, env);
  const origins = deriveCorsRules(profile, env)[0].allowed.origins;
  const backupBucket = backupBucketName(profile, env);

  const all = [
    {
      id: 'd1',
      title: `D1 database ${e.d1.name}`,
      commands: [
        wranglerArgv('api', 'd1', 'list', '--json'),
        wranglerArgv('api', 'd1', 'create', e.d1.name),
      ],
    },
    {
      id: 'kv',
      title: `KV namespace ${kvNamespaceName(label, env)}`,
      commands: [
        wranglerArgv('api', 'kv', 'namespace', 'list'),
        wranglerArgv('api', 'kv', 'namespace', 'create', kvNamespaceName(label, env)),
      ],
    },
    {
      id: 'r2',
      title: `R2 bucket ${e.r2.bucket}`,
      commands: [
        wranglerArgv('api', 'r2', 'bucket', 'list'),
        wranglerArgv('api', 'r2', 'bucket', 'create', e.r2.bucket),
      ],
    },
    // Production only: backupBucketName() is null for staging, which is
    // disposable (RFC 0021 §4) — printPlan prints that as a one-line hint.
    ...(backupBucket
      ? [{
        id: 'backup',
        title: `Backup bucket ${backupBucket} + lifecycle rules`,
        commands: [
          wranglerArgv('api', 'r2', 'bucket', 'list'),
          wranglerArgv('api', 'r2', 'bucket', 'create', backupBucket),
          wranglerArgv('api', 'r2', 'bucket', 'lifecycle', 'list', backupBucket),
          // A shared bucket gets one `add` per rule (other labels' rules are left
          // alone); a bucket the label owns gets the whole document with `set`.
          ...(backupPrefix(profile, env)
            ? backupLifecycleRules(profile, env).map((rule) => lifecycleAddCommand(backupBucket, rule))
            : [wranglerArgv('api', 'r2', 'bucket', 'lifecycle', 'set', backupBucket,
              '--file', backupLifecycleFilePath(label, env), '-y')]),
        ],
        note: [
          'production only — staging is disposable (RFC 0021 §4) and gets no backup bucket',
          `rules (from backup.retention): ${backupLifecycleRules(profile, env).map(describeLifecycleRule).join('; ')}`,
        ].join('\n'),
      }]
      : []),
    {
      id: 'subdomain',
      title: 'Resolve the account workers.dev subdomain',
      commands: [],
      note: `GET ${CF_API}/accounts/<account>/workers/subdomain (resolves the <acct> placeholder in apiHost)`,
    },
    {
      id: 'profile',
      title: 'Write resource ids back to the profile and regenerate wrangler.jsonc',
      commands: [],
      note: `config/labels/${label}.jsonc + apps/api/wrangler.jsonc (env.${wEnv})`,
    },
    {
      id: 'cors',
      title: `R2 CORS for ${e.r2.bucket}`,
      commands: [
        wranglerArgv('api', 'r2', 'bucket', 'cors', 'list', e.r2.bucket),
        wranglerArgv('api', 'r2', 'bucket', 'cors', 'set', e.r2.bucket, '--file', corsFilePath(label, env), '-y'),
      ],
      note: `rules derived from webOrigin — origins: ${origins.join(', ')}`,
    },
    {
      id: 'pages',
      title: `Pages project ${e.pagesProject}`,
      commands: [
        wranglerArgv('web', 'pages', 'project', 'list', '--json'),
        wranglerArgv('web', 'pages', 'project', 'create', e.pagesProject,
          '--production-branch', pagesProductionBranch(env)),
      ],
    },
    {
      id: 'secrets',
      title: env === 'staging'
        ? `Worker + Preview base-config secrets for env.${wEnv}`
        : `Worker secrets for env.${wEnv}`,
      commands: [
        wranglerArgv('api', 'secret', 'list', '--env', wEnv, '--format', 'json'),
        wranglerArgv('api', 'secret', 'put', 'JWT_SECRET', '--env', wEnv),
        // Workers Previews inherit the Preview base config, not the Worker's
        // secrets — staging only (production has no previews block).
        ...(env === 'staging'
          ? [
            wranglerArgv('api', 'preview', 'base-config', 'secret', 'list', '--env', wEnv, '--json'),
            wranglerArgv('api', 'preview', 'base-config', 'secret', 'put', 'JWT_SECRET', '--env', wEnv),
          ]
          : []),
      ],
      note: [
        'JWT_SECRET generated here (32 random bytes) and piped over stdin — never logged, never on disk. Set only when absent.',
        ...(env === 'staging'
          ? ['Preview base config: its own JWT_SECRET, same contract (generated, stdin, set only when absent).']
          : []),
        ...(schema
          ? [`External secrets reported by name, never written: ${externalNames.join(', ')}` +
            (env !== 'staging'
              ? '.'
              : externalNames.join() === previewExternalNames.join()
                ? ' (on the Worker and on the Preview base config).'
                : ` (on the Worker; on the Preview base config only: ${previewExternalNames.join(', ')}).`)]
          : []),
      ].join('\n'),
    },
    {
      id: 'worker',
      title: `Deploy the Worker for ${label}/${env}`,
      commands: [
        ['node', 'scripts/cloudflare/deploy.mjs', '--label', label, '-e', env, '--scope', 'api', '--yes'],
      ],
      note: 'the deploy CLI runs guard-no-dev-seed → d1 migrations apply → wrangler deploy, in that order',
    },
  ];

  if (withDomain) {
    all.push({
      id: 'domain',
      title: `Custom domain ${e.apiHost}`,
      commands: [
        wranglerArgv('api', 'deploy', '--env', wEnv, '--domain', e.apiHost),
      ],
      note: `only when a zone matching ${e.apiHost} exists in the account; otherwise skipped with a follow-up`,
    });
  }

  if (only === 'all') return all;
  return all.filter((step) => step.id === only);
}

// ════════════════════════════════════════════════════════════════════════════
// PURE: profile text surgery
// ════════════════════════════════════════════════════════════════════════════

function findObjectRange(text, property, start = 0) {
  const propertyRe = new RegExp(`(["']${property}["']\\s*:\\s*\\{)`);
  const match = propertyRe.exec(text.slice(start));
  if (!match) return null;
  const open = start + match.index + match[0].lastIndexOf('{');
  let depth = 0;
  let inString = false;
  let quote = '';
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i++; }
      continue;
    }
    if (inString) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) inString = false;
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
    if (ch === '"' || ch === "'") { inString = true; quote = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) return { start: open, end: i + 1 };
  }
  throw new Error(`unclosed object: ${property}`);
}

/**
 * Rewrite the resolved resource identifiers inside ONE environment object of a
 * profile jsonc, leaving comments, formatting and the sibling environment
 * untouched.
 *
 * `apiHost` is a scalar on the environment itself rather than a field of a
 * nested object, so it takes the `objectName === null` branch.
 */
export function updateProfileResourceIds(text, env, { d1Id, kvId, s3Endpoint, apiHost } = {}) {
  const envRange = findObjectRange(text, env);
  if (!envRange) throw new Error(`could not locate profile environment: ${env}`);
  let body = text.slice(envRange.start, envRange.end);

  const replacements = [
    ['d1', 'id', d1Id],
    ['kv', 'id', kvId],
    ['r2', 's3Endpoint', s3Endpoint],
    [null, 'apiHost', apiHost],
  ];
  for (const [objectName, field, value] of replacements) {
    if (!value) continue;
    const fieldRe = new RegExp(`(["']${field}["']\\s*:\\s*)["'][^"']*["']`);

    if (objectName === null) {
      if (!fieldRe.test(body)) throw new Error(`could not locate ${env}.${field}`);
      body = body.replace(fieldRe, `$1"${value}"`);
      continue;
    }

    const objectRange = findObjectRange(body, objectName);
    if (!objectRange) throw new Error(`could not locate ${env}.${objectName}`);
    const objectText = body.slice(objectRange.start, objectRange.end);
    if (!fieldRe.test(objectText)) throw new Error(`could not locate ${env}.${objectName}.${field}`);
    const nextObjectText = objectText.replace(fieldRe, `$1"${value}"`);
    body = body.slice(0, objectRange.start) + nextObjectText + body.slice(objectRange.end);
  }
  return text.slice(0, envRange.start) + body + text.slice(envRange.end);
}

/**
 * Record that a custom domain is attached for one environment. The flag lives
 * in the profile because `scaffoldWranglerText` regenerates the whole env block
 * on every run — a `routes` key not derivable from the profile would be silently
 * stripped on the next provision.
 */
export function setProfileCustomDomain(text, env, value = true) {
  const envRange = findObjectRange(text, env);
  if (!envRange) throw new Error(`could not locate profile environment: ${env}`);
  let body = text.slice(envRange.start, envRange.end);

  const existingRe = /(["']customDomain["']\s*:\s*)(true|false)/;
  if (existingRe.test(body)) {
    body = body.replace(existingRe, `$1${value}`);
  } else {
    const apiHostRe = /(^[ \t]*["']apiHost["']\s*:\s*["'][^"']*["'],?[ \t]*$)/m;
    if (!apiHostRe.test(body)) throw new Error(`could not locate ${env}.apiHost to anchor customDomain`);
    body = body.replace(apiHostRe, (line) => {
      const indent = line.match(/^[ \t]*/)[0];
      const withComma = line.trimEnd().endsWith(',') ? line : `${line.trimEnd()},`;
      return `${withComma}\n${indent}"customDomain": ${value},`;
    });
  }
  return text.slice(0, envRange.start) + body + text.slice(envRange.end);
}

// ════════════════════════════════════════════════════════════════════════════
// Cloudflare API probes (no wrangler equivalent exists for these)
// ════════════════════════════════════════════════════════════════════════════

/**
 * Call the Cloudflare REST API with the env token. Returns null when no token
 * is available — an OAuth `wrangler login` session exposes no bearer token, so
 * these probes degrade to a printed follow-up rather than failing the run.
 */
async function cfApi(path) {
  const token = process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN;
  if (!token) return null;
  try {
    const res = await fetch(`${CF_API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.success ? body.result : null;
  } catch {
    return null;
  }
}

/** The account's workers.dev subdomain, or null when undeterminable. */
async function resolveWorkersSubdomain() {
  const result = await cfApi(`/accounts/${accountId()}/workers/subdomain`);
  return result?.subdomain || null;
}

/** The zone whose name is the longest matching suffix of `host`, or null. */
async function findZoneForHost(host) {
  const zones = await cfApi(`/zones?account.id=${accountId()}&per_page=50`);
  if (!Array.isArray(zones)) return null;
  const matches = zones.filter((z) => z.name && (host === z.name || host.endsWith(`.${z.name}`)));
  matches.sort((a, b) => b.name.length - a.name.length);
  return matches[0] || null;
}

// ════════════════════════════════════════════════════════════════════════════
// Steps: data-plane resources (unchanged behaviour)
// ════════════════════════════════════════════════════════════════════════════

// Pure readers of a `… list` result, shared by the ensure* steps and --check
// so both answer "does it exist?" from the same parsing.

function d1IdFrom(result, name) {
  return findJsonResource(parseJsonOutput(result.stdout || result.output), name, ['uuid', 'id']);
}

function kvIdFrom(result, names) {
  const parsed = parseJsonOutput(result.stdout);
  for (const name of names) {
    const existing = findJsonResource(parsed, name, ['id', 'namespace_id', 'namespaceId']);
    if (existing) return existing;
  }
  return findTextResource(result.output, names);
}

function r2PresentIn(result, name) {
  return hasJsonResource(parseJsonOutput(result.stdout), name) || Boolean(
    String(result.output).split(/\r?\n/).some((line) => {
      const trimmed = line.trim();
      return trimmed === name || trimmed.replace(/^name:\s*/, '') === name;
    }),
  );
}

function pagesPresentIn(result, name) {
  return hasJsonResource(parseJsonOutput(result.stdout || result.output), name);
}

function listD1(name) {
  return d1IdFrom(runCommand(wranglerArgv('api', 'd1', 'list', '--json')), name);
}

function listKv(names) {
  return kvIdFrom(runCommand(wranglerArgv('api', 'kv', 'namespace', 'list')), names);
}

function listR2(name, run = runCommand) {
  return r2PresentIn(run(wranglerArgv('api', 'r2', 'bucket', 'list')), name);
}

function listPages(name) {
  return pagesPresentIn(runCommand(wranglerArgv('web', 'pages', 'project', 'list', '--json')), name);
}

function ensureD1(profileEnv) {
  const list = runCommand(wranglerArgv('api', 'd1', 'list', '--json'));
  if (!isPlaceholder(profileEnv.d1?.id)) {
    if (d1IdInList(list.stdout || list.output, profileEnv.d1.id)) return profileEnv.d1.id;
    log.warn(`D1 ${profileEnv.d1.name}: the profile id ${profileEnv.d1.id} is not in this account — recreating`);
  }

  const existing = d1IdFrom(list, profileEnv.d1.name);
  if (existing) {
    log.ok(`D1 ${profileEnv.d1.name} already exists`);
    return existing;
  }

  const created = runCommand(wranglerArgv('api', 'd1', 'create', profileEnv.d1.name));
  const id = resourceId(created.output) || listD1(profileEnv.d1.name);
  if (!id) throw new Error(`could not determine the ID of D1 ${profileEnv.d1.name}`);
  log.ok(`D1 ${profileEnv.d1.name} provisioned`);
  return id;
}

function ensureKv(label, env, profileEnv) {
  if (!isPlaceholder(profileEnv.kv?.id)) return profileEnv.kv.id;

  const namespace = kvNamespaceName(label, env);
  const existing = listKv([namespace]);
  if (existing) {
    log.ok(`KV ${namespace} already exists`);
    return existing;
  }

  const created = runCommand(wranglerArgv('api', 'kv', 'namespace', 'create', namespace));
  const id = resourceId(created.output) || listKv([namespace]);
  if (!id) throw new Error(`could not determine the ID of KV ${namespace}`);
  log.ok(`KV ${namespace} provisioned`);
  return id;
}

function ensureR2(profileEnv) {
  const bucket = profileEnv.r2.bucket;
  if (listR2(bucket)) {
    log.ok(`R2 ${bucket} already exists`);
    return;
  }
  runCommand(wranglerArgv('api', 'r2', 'bucket', 'create', bucket));
  log.ok(`R2 ${bucket} provisioned`);
}

/**
 * The backup bucket (production only — the plan carries no `backup` step for
 * staging, so this is never reached for it). Create when absent, like ensureR2.
 * `run` is injectable so the idempotency contract is unit-tested without
 * wrangler.
 */
export function ensureBackupBucket(profile, env, { run = runCommand } = {}) {
  const bucket = backupBucketName(profile, env);
  if (!bucket) throw new Error(`no backup bucket is declared for ${profile.label}/${env}`);
  if (listR2(bucket, run)) {
    log.ok(`Backup bucket ${bucket} already exists`);
    return;
  }
  run(wranglerArgv('api', 'r2', 'bucket', 'create', bucket));
  log.ok(`Backup bucket ${bucket} provisioned`);
}

/**
 * Parse `wrangler r2 bucket lifecycle list` output back into rule objects.
 * wrangler prints one labelled block per rule (name / enabled / prefix /
 * action, "Expire objects after N days"); a JSON `rules` array — should a
 * future wrangler print one — is taken as is.
 */
export function parseLifecycleList(output) {
  const parsed = parseJsonOutput(output);
  if (Array.isArray(parsed?.rules)) return parsed.rules;
  if (Array.isArray(parsed)) return parsed;

  const rules = [];
  for (const block of String(output || '').split(/\r?\n\s*\r?\n/)) {
    const fields = {};
    for (const line of block.split(/\r?\n/)) {
      const m = line.match(/^\s*(name|enabled|prefix|action):\s*(.*)$/);
      if (m) fields[m[1]] = m[2].trim();
    }
    if (!fields.name) continue;
    const days = fields.action?.match(/Expire objects after (\d+) days/);
    rules.push({
      id: fields.name,
      enabled: fields.enabled !== 'No',
      conditions: { prefix: fields.prefix === '(all prefixes)' ? '' : (fields.prefix ?? '') },
      ...(days
        ? { deleteObjectsTransition: { condition: { type: 'Age', maxAge: Number(days[1]) * DAY_SECONDS } } }
        : {}),
    });
  }
  return rules;
}

/** Do the bucket's current lifecycle rules already equal the derived set? */
export function lifecycleMatches(output, rules) {
  const key = (r) => [
    r.id,
    r.enabled !== false,
    r.conditions?.prefix ?? '',
    r.deleteObjectsTransition?.condition?.maxAge ?? '',
  ].join('|');
  const current = parseLifecycleList(output).map(key).sort();
  const wanted = rules.map(key).sort();
  return current.length === wanted.length && current.every((k, i) => k === wanted[i]);
}

/**
 * Apply the derived lifecycle rules to the backup bucket, mirroring
 * ensureR2Cors: `lifecycle set` replaces the whole configuration, so the
 * `list` pre-check is what makes a re-run write nothing when the rules are
 * already in place.
 */
export function ensureBackupLifecycle(profile, env, { run = runCommand } = {}) {
  const bucket = backupBucketName(profile, env);
  const rules = backupLifecycleRules(profile, env);
  if (!bucket || rules.length === 0) throw new Error(`no backup bucket is declared for ${profile.label}/${env}`);

  const current = run(wranglerArgv('api', 'r2', 'bucket', 'lifecycle', 'list', bucket), { allowFailure: true });

  // Shared bucket: only this label's rules are ours to write. Each one is added
  // on its own (removed first when it exists with other values), so the rules of
  // the other labels — and the bucket's default rule — are never replaced.
  if (backupPrefix(profile, env)) {
    if (current.status !== 0) throw new Error(`could not list the lifecycle rules of ${bucket} — not touching a shared bucket blind`);
    const existing = parseLifecycleList(current.output);
    const same = (a, b) => a.conditions?.prefix === b.conditions?.prefix && a.enabled !== false
      && a.deleteObjectsTransition?.condition?.maxAge === b.deleteObjectsTransition?.condition?.maxAge;
    let written = 0;
    for (const rule of rules) {
      const found = existing.find((r) => r.id === rule.id);
      if (found && same(found, rule)) continue;
      if (found) run(wranglerArgv('api', 'r2', 'bucket', 'lifecycle', 'remove', bucket, '--name', rule.id));
      run(lifecycleAddCommand(bucket, rule));
      written += 1;
    }
    if (written === 0) log.ok(`Backup lifecycle rules of ${profile.label} in ${bucket} already correct`);
    else log.ok(`Backup lifecycle rules of ${profile.label} applied to ${bucket} (${rules.map(describeLifecycleRule).join('; ')})`);
    return;
  }

  if (current.status === 0 && lifecycleMatches(current.output, rules)) {
    log.ok(`Backup lifecycle rules for ${bucket} already correct`);
    return;
  }

  const file = backupLifecycleFilePath(profile.label, env);
  writeFileSync(file, renderLifecycleFile(rules), { mode: 0o600 });
  try {
    run(wranglerArgv('api', 'r2', 'bucket', 'lifecycle', 'set', bucket, '--file', file, '-y'));
  } finally {
    rmSync(file, { force: true });
  }
  log.ok(`Backup lifecycle rules applied to ${bucket} (${rules.map(describeLifecycleRule).join('; ')})`);
}

function ensurePages(profileEnv, env) {
  const project = profileEnv.pagesProject;
  if (listPages(project)) {
    log.ok(`Pages ${project} already exists`);
    return;
  }
  runCommand(wranglerArgv(
    'web', 'pages', 'project', 'create', project,
    '--production-branch', pagesProductionBranch(env),
  ));
  log.ok(`Pages ${project} provisioned`);
}

// ════════════════════════════════════════════════════════════════════════════
// Steps: backend
// ════════════════════════════════════════════════════════════════════════════

/** Do the bucket's current CORS origins already match the derived set? */
function corsMatches(output, rules) {
  const parsed = parseJsonOutput(output);
  const current = parsed?.rules ?? parsed;
  if (!Array.isArray(current)) return false;
  const flatten = (list) => list
    .flatMap((r) => r?.allowed?.origins ?? [])
    .map(String)
    .sort()
    .join(',');
  return flatten(current) === flatten(rules);
}

/**
 * Apply the derived CORS rules to the label's bucket.
 *
 * `cors set` replaces the whole configuration, so re-applying is a no-op in
 * effect; the `cors list` pre-check only saves the write and gives an honest
 * "already correct" line.
 */
function ensureR2Cors(profile, env) {
  const profileEnv = profile.environments[env];
  const bucket = profileEnv.r2.bucket;
  const rules = deriveCorsRules(profile, env);

  const current = runCommand(
    wranglerArgv('api', 'r2', 'bucket', 'cors', 'list', bucket),
    { allowFailure: true },
  );
  if (current.status === 0 && corsMatches(current.stdout, rules)) {
    log.ok(`R2 CORS for ${bucket} already correct`);
    return;
  }

  const file = corsFilePath(profile.label, env);
  writeFileSync(file, renderCorsFile(rules), { mode: 0o600 });
  try {
    runCommand(wranglerArgv('api', 'r2', 'bucket', 'cors', 'set', bucket, '--file', file, '-y'));
  } finally {
    rmSync(file, { force: true });
  }
  log.ok(`R2 CORS applied to ${bucket} (${rules[0].allowed.origins.length} origin(s))`);
}

/** A 32-byte random secret, hex-encoded — the same shape scripts/setup-local.sh generates. */
export function generateSecretValue(bytes = 32) {
  return randomBytes(bytes).toString('hex');
}

/**
 * Secret NAMES set on a Worker env, or null when they cannot be determined.
 *
 * null is deliberately distinct from []: a failed list must never be read as
 * "absent", or a re-run would overwrite a perfectly good JWT_SECRET.
 */
function listSecretNames(wranglerEnv, { preview = false } = {}) {
  // `wrangler secret list` takes --format json; `preview base-config secret
  // list` takes --json. Both print [{ name, type }].
  const argv = preview
    ? wranglerArgv('api', 'preview', 'base-config', 'secret', 'list', '--env', wranglerEnv, '--json')
    : wranglerArgv('api', 'secret', 'list', '--env', wranglerEnv, '--format', 'json');
  const res = runCommand(argv, { allowFailure: true });
  if (res.status !== 0) return null;
  const parsed = parseJsonOutput(res.stdout);
  if (!Array.isArray(parsed)) return null;
  return parsed.map((s) => s?.name).filter(Boolean);
}

/**
 * Hand a secret value to wrangler over stdin.
 *
 * Deliberately not routed through `runCommand`: that helper echoes the command
 * line and interpolates captured output into its error message. Nothing here
 * may carry the value.
 */
function putSecret(wranglerEnv, name, value, { preview = false } = {}) {
  const argv = preview
    ? wranglerArgv('api', 'preview', 'base-config', 'secret', 'put', name, '--env', wranglerEnv)
    : wranglerArgv('api', 'secret', 'put', name, '--env', wranglerEnv);
  log.cmd(`${renderCommand(argv)}   # value generated, read from stdin`);
  const res = spawnSync(argv[0], argv.slice(1), {
    cwd: ROOT,
    input: `${value}\n`,
    encoding: 'utf8',
    env: childEnv(),
  });
  if (res.status !== 0) {
    const where = preview ? `the Preview base config of env.${wranglerEnv}` : `env.${wranglerEnv}`;
    throw new Error(`failed to set ${name} for ${where} (exit ${res.status ?? 'signal'})`);
  }
}

/**
 * Generate and set JWT_SECRET when the Worker env does not already have one.
 *
 * The value is per label AND per env by construction — `<label>` and
 * `<label>-staging` are two different Workers with two different secret lists,
 * so no two tenants can share a signing key. That matters: a shared JWT_SECRET
 * means an access token minted for tenant A verifies on tenant B.
 *
 * `wrangler secret put` creates a draft Worker when none exists, so this may
 * (and should) run before the first deploy.
 */
function ensureWorkerSecrets(wranglerEnv) {
  const action = secretAction(listSecretNames(wranglerEnv), 'JWT_SECRET');
  if (action === 'unknown') {
    log.warn(`Could not list secrets for env.${wranglerEnv} — skipping JWT_SECRET rather than risk overwriting one.`);
    log.hint(`Check it by hand: pnpm --filter api exec wrangler secret list --env ${wranglerEnv} --format json`);
    return;
  }
  if (action === 'keep') {
    log.ok(`JWT_SECRET already set for env.${wranglerEnv}`);
    return;
  }
  putSecret(wranglerEnv, 'JWT_SECRET', generateSecretValue());
  log.ok(`JWT_SECRET generated and set for env.${wranglerEnv} (32 random bytes)`);
}

/**
 * The Preview base-config counterpart of ensureWorkerSecrets (staging only).
 *
 * Previews do not read the staging Worker's secrets, so without this a preview
 * boots with no JWT_SECRET and 500s on every authenticated route. The value is
 * freshly generated — never copied from staging, whose value is unreadable by
 * design — so a token minted by staging does not verify on a preview.
 * A failed list is "unknown", never "absent": nothing is overwritten.
 */
function ensurePreviewSecrets(wranglerEnv) {
  const action = secretAction(listSecretNames(wranglerEnv, { preview: true }), 'JWT_SECRET');
  if (action === 'unknown') {
    log.warn(`Could not list Preview base-config secrets for env.${wranglerEnv} — skipping JWT_SECRET rather than risk overwriting one.`);
    log.hint(`Check it by hand: pnpm --filter api exec wrangler preview base-config secret list --env ${wranglerEnv} --json`);
    return;
  }
  if (action === 'keep') {
    log.ok(`JWT_SECRET already set on the Preview base config of env.${wranglerEnv}`);
    return;
  }
  putSecret(wranglerEnv, 'JWT_SECRET', generateSecretValue(), { preview: true });
  log.ok(`JWT_SECRET generated and set on the Preview base config of env.${wranglerEnv} (32 random bytes)`);
}

/** Report — never write — the external secrets on the Preview base config (staging only). */
function reportExternalPreviewSecrets(profile, env, wranglerEnv) {
  const schema = loadSchema();
  const names = listSecretNames(wranglerEnv, { preview: true });
  if (names === null) {
    log.warn(`Could not list Preview base-config secrets for env.${wranglerEnv} — external secret status unknown.`);
    return;
  }
  const vars = committedEnvVars(profile.label, env).preview;
  for (const name of externalSecretNames(schema, profile, env, vars)) {
    if (names.includes(name)) {
      log.ok(`${name} set on the Preview base config of env.${wranglerEnv}`);
    } else {
      log.warn(`${name} not set on the Preview base config of env.${wranglerEnv}`);
      log.hint(previewSecretFixCommand(name, wranglerEnv));
    }
  }
}

/**
 * Report — never write — the secrets whose values come from outside the system.
 * A missing one is a warning here (this is bootstrap: the values come from
 * outside and cannot exist yet), but it is NOT harmless.
 *
 * JWT_SECRET is not the only load-bearing one. `buildContainer()` constructs
 * R2StorageAdapter eagerly on every request, and its constructor throws when
 * R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY are absent — so a Worker provisioned
 * without them answers 500 on EVERY route, not just the media ones. Treat the
 * warnings below as release-blocking follow-ups, not optional polish.
 */
function reportExternalSecrets(profile, env, wranglerEnv) {
  const schema = loadSchema();
  const names = listSecretNames(wranglerEnv);

  if (names === null) {
    log.warn(`Could not list secrets for env.${wranglerEnv} — external secret status unknown.`);
    return;
  }

  const vars = committedEnvVars(profile.label, env).worker;
  for (const name of externalSecretNames(schema, profile, env, vars)) {
    if (names.includes(name)) {
      log.ok(`${name} set for env.${wranglerEnv}`);
    } else {
      log.warn(`${name} not set for env.${wranglerEnv}`);
      log.hint(`bash ${PATHS.createSecrets} ${name} --env ${wranglerEnv}`);
    }
  }
}

/**
 * Bring the Worker into existence by running the real deploy CLI.
 *
 * Spawned, not imported: deploy.mjs calls process.exit() on its failure paths
 * and is written as an entrypoint, not a library. Going through it (rather than
 * calling `wrangler deploy` here) keeps a single release code path and inherits
 * its fail-closed preflight, the no-dev-seed guard, and — crucially — the
 * `migrate` step that runs before `deploy-worker`.
 *
 * `--yes` is safe here only because provisionEnvironment() already passed
 * confirmProduction() before reaching a production environment.
 *
 * `--skip-secret-check` is the bootstrap exemption: the deploy CLI hard-gaps on
 * a missing `api-secrets` entry, but at first provisioning the externally-valued
 * secrets legitimately do not exist yet — this run is what creates the Worker
 * they will be attached to. reportExternalSecrets() below names every one that
 * is still missing. Regular deploys do NOT pass this flag and do hard-gap.
 */
function ensureWorker(label, env) {
  const argv = ['node', 'scripts/cloudflare/deploy.mjs',
    '--label', label, '-e', env, '--scope', 'api', '--yes', '--skip-secret-check'];
  log.cmd(renderCommand(argv));
  const res = spawnSync(process.execPath, argv.slice(1), {
    cwd: ROOT,
    stdio: 'inherit',
    env: childEnv(),
  });
  if (res.status !== 0) {
    throw new Error(`initial Worker deploy failed for ${label}/${env} (exit ${res.status ?? 'signal'})`);
  }
  log.ok(`Worker deployed for ${label}/${env}`);
}

/**
 * Attach the apiHost custom domain when its zone is already in the account.
 *
 * Opt-in and fail-soft by design: the fallback (keep the workers.dev host and
 * print a follow-up) is the path every default run exercises, so it is the
 * well-tested one.
 */
async function ensureCustomDomain(state, env) {
  const profileEnv = state.profile.environments[env];
  const host = profileEnv.apiHost;
  const wEnv = wranglerEnvName(state.profile.label, env);

  if (isPlaceholder(host)) {
    log.warn(`apiHost is still a placeholder for ${env} — cannot attach a custom domain.`);
    return;
  }
  if (host.endsWith('.workers.dev')) {
    log.warn(`apiHost ${host} is a workers.dev host — nothing to attach.`);
    log.hint('Set a real apiHost in the profile first, then re-run with --with-domain.');
    return;
  }

  const zone = await findZoneForHost(host);
  if (!zone) {
    log.warn(`No Cloudflare zone in this account matches ${host} — skipping custom domain.`);
    log.hint(`Add the zone in the dashboard and delegate its nameservers, then re-run with --with-domain.`);
    return;
  }
  if (zone.status && zone.status !== 'active') {
    log.warn(`Zone ${zone.name} is "${zone.status}", not active — skipping custom domain.`);
    log.hint('Complete the nameserver delegation, then re-run with --with-domain.');
    return;
  }

  try {
    runCommand(wranglerArgv('api', 'deploy', '--env', wEnv, '--domain', host));
  } catch (error) {
    log.warn(`Could not attach ${host}: ${error.message.split('\n')[0]}`);
    log.hint('Attach it by hand: Workers → the Worker → Settings → Domains & Routes.');
    return;
  }

  state.text = setProfileCustomDomain(state.text, env, true);
  state.profile = parseJsonc(state.text);
  writeProfileAndWrangler(state, state.profile);
  log.ok(`Custom domain ${host} attached and recorded in the profile`);
  log.warn(`apiHost is now ${host} — re-register the Google redirect URI or OAuth login will fail silently.`);
  log.hint(`https://${host}/auth/google/callback`);
}

// ════════════════════════════════════════════════════════════════════════════
// --check: the read-only twin of a provisioning run
// ════════════════════════════════════════════════════════════════════════════

const isListCommand = (argv) => argv.includes('list');
const isCreateCommand = (argv) => argv.includes('create');

/**
 * What `--check` probes and how each gap is fixed, derived from
 * buildProvisionPlan so there is no second list of what a label needs: a
 * resource's probe is its step's `list` command and its fix the step's
 * `create` command; the secret names come from externalSecretNames plus the
 * generated JWT_SECRET; the backup bucket is the `backup` step (production).
 *
 * The one probe the plan does not carry is the Worker's, whose step IS the
 * deploy: `wrangler deployments list --env <wEnv>` stands in (read-only).
 *
 * `vars` is `{ worker, preview }` — the committed vars of the env's Worker
 * block and of its previews block (committedEnvVars). They decide which
 * conditional secrets are expected: a provider named by PAYMENTS_PROVIDERS adds
 * its two secrets to the Worker's list, and never to the Preview base config's.
 *
 * Returns { label, env, resources: [{ id, kind, name, probe }], secrets:
 * { worker: [names], preview: [names] }, probes: { worker, preview }, fixes,
 * reminders: [{ key, detail }], keyMode }.
 * Every argv under `resources[].probe` and `probes` is a list; `fixes` are
 * rendered strings and never executed; `reminders` are the webhook statements
 * for each bound provider, which nothing here can verify; `keyMode` is the
 * declared PAYMENTS_KEY_MODE (null on `none`) — information, never a gap.
 */
export function buildCheckPlan(profile, env, schema, vars = null) {
  const label = profile.label;
  const e = profile.environments[env];
  const wEnv = wranglerEnvName(label, env);
  const plan = buildProvisionPlan(profile, env, { schema, vars });
  const step = (id) => plan.find((s) => s.id === id);

  const resources = [];
  const fixes = {};
  const fromStep = (id, kind, name) => {
    const s = step(id);
    if (!s) return;
    resources.push({ id, kind, name, probe: s.commands.find(isListCommand) });
    fixes[id] = renderCommand(s.commands.find(isCreateCommand));
  };
  fromStep('d1', 'd1', e.d1.name);
  fromStep('kv', 'kv', kvNamespaceName(label, env));
  fromStep('r2', 'r2', e.r2.bucket);
  fromStep('backup', 'r2', backupBucketName(profile, env));
  fromStep('pages', 'pages', e.pagesProject);
  resources.push({
    id: 'worker',
    kind: 'worker',
    name: e.worker,
    probe: wranglerArgv('api', 'deployments', 'list', '--env', wEnv),
  });
  fixes.worker = renderCommand(step('worker').commands[0]);

  const names = ['JWT_SECRET', ...externalSecretNames(schema, profile, env, vars?.worker ?? null)];
  const previewNames = ['JWT_SECRET', ...externalSecretNames(schema, profile, env, vars?.preview ?? null)];
  const secretCommands = step('secrets').commands.filter(isListCommand);
  const probes = {
    worker: secretCommands.find((argv) => !argv.includes('preview')),
    preview: secretCommands.find((argv) => argv.includes('preview')) ?? null,
  };
  const secrets = { worker: names, preview: probes.preview ? previewNames : [] };
  const provisionSecrets = `make set-new-label LABEL=${label} ONLY=secrets${env === 'production' ? ' PRODUCTION=1' : ''}`;
  for (const name of names) {
    fixes[name] = name === 'JWT_SECRET'
      ? provisionSecrets
      : `bash ${PATHS.createSecrets} ${name} --env ${wEnv}`;
  }
  for (const name of secrets.preview) {
    fixes[`preview:${name}`] = name === 'JWT_SECRET'
      ? provisionSecrets
      : previewSecretFixCommand(name, wEnv);
  }
  const reminders = paymentWebhookReminders(schema, profile, env, vars?.worker ?? null);
  const keyMode = declaredPaymentsKeyMode(schema, profile, env, vars?.worker ?? null);

  return { label, env, resources, secrets, probes, fixes, reminders, keyMode };
}

/** Every argv a --check run may execute — the surface the read-only test pins. */
export function checkProbes(checkPlan) {
  return [
    ...checkPlan.resources.map((r) => r.probe),
    checkPlan.probes.worker,
    checkPlan.probes.preview,
  ].filter(Boolean);
}

/** Presence from a successful probe result; the Worker's is its exit status. */
function presenceFrom(kind, result, name) {
  if (kind === 'worker') {
    if (result.status === 0) return true;
    // A missing script is a definite answer; anything else (no creds, network)
    // is unknown and must never be reported as missing.
    return /script_not_found|\b10007\b|could not find|not found/i.test(String(result.output)) ? false : null;
  }
  if (result.status !== 0) return null;
  switch (kind) {
    case 'd1': return d1IdFrom(result, name) !== null;
    case 'kv': return kvIdFrom(result, [name]) !== null;
    case 'r2': return r2PresentIn(result, name);
    case 'pages': return pagesPresentIn(result, name);
    default: return null;
  }
}

/** Secret NAMES from a `secret list` result, or null when the list failed. */
function secretNamesFrom(result) {
  if (result.status !== 0) return null;
  const parsed = parseJsonOutput(result.stdout);
  if (!Array.isArray(parsed)) return null;
  return parsed.map((s) => s?.name).filter(Boolean);
}

/**
 * Execute the probes of buildCheckPlan — list commands only — and report.
 *
 * present: true | false | null, where null means the probe failed ("unknown"):
 * a failed list is never read as absent, the same rule secretAction applies.
 * Secret values are never captured: `list` prints names only.
 */
export function runCheck(profile, env, schema, { run = runCommand, vars = null } = {}) {
  const plan = buildCheckPlan(profile, env, schema, vars);
  const probe = (argv) => run(argv, { allowFailure: true });

  const resources = plan.resources.map((r) => {
    const present = presenceFrom(r.kind, probe(r.probe), r.name);
    return { id: r.id, kind: r.kind, name: r.name, present, fix: present === true ? null : plan.fixes[r.id] };
  });

  const secrets = [];
  const report = (scope, names, available) => {
    for (const name of names) {
      const present = available === null ? null : available.includes(name);
      const fixKey = scope === 'preview' ? `preview:${name}` : name;
      secrets.push({ name, scope, present, fix: present === true ? null : plan.fixes[fixKey] });
    }
  };
  report('worker', plan.secrets.worker, secretNamesFrom(probe(plan.probes.worker)));
  if (plan.probes.preview) report('preview', plan.secrets.preview, secretNamesFrom(probe(plan.probes.preview)));

  return { label: plan.label, env, resources, secrets, reminders: plan.reminders, keyMode: plan.keyMode };
}

/**
 * The lines printed under the checklist for a report's webhook reminders —
 * outside the checklist on purpose: a reminder is not a present/missing
 * verdict and must not change the exit code. Empty for a label on `none`.
 */
export function formatReminders(report) {
  if (!report.reminders?.length) return [];
  return [
    'Not verifiable from here — confirm at each bound provider:',
    ...report.reminders.map((r) => `  - ${r.detail}`),
  ];
}

/**
 * The informational line for the declared key mode — printed with the
 * reminders, outside the checklist: it is never a gap and never changes the
 * exit code. Empty for a label on `none`.
 */
export function formatKeyMode(report) {
  if (!report.keyMode) return [];
  return [
    `Declared, not verified: PAYMENTS_KEY_MODE = ${report.keyMode} — installing the matching provider credentials in this environment is the integrator's responsibility.`,
  ];
}

const PRESENCE_STATUS = { true: 'pass', false: 'fail', null: 'skip' };
const PRESENCE_DETAIL = { true: 'present', false: 'missing', null: 'unknown (probe failed — no creds?)' };

/** The runCheck report as formatChecklist / mapExitCode items (0 ok · 1 missing · 2 unknown). */
export function checkResults(report) {
  const wEnv = wranglerEnvName(report.label, report.env);
  return [
    ...report.resources.map((r) => ({
      group: 'cf-resources',
      key: `${r.id} ${r.name}`,
      status: PRESENCE_STATUS[r.present],
      detail: PRESENCE_DETAIL[r.present],
      fix: r.fix ?? undefined,
    })),
    ...report.secrets.map((s) => ({
      group: s.scope === 'preview' ? 'previews' : 'api-secrets',
      key: s.name,
      status: PRESENCE_STATUS[s.present],
      detail: s.scope === 'preview'
        ? `${s.present === true ? 'set' : s.present === false ? 'not set' : 'unknown'} on the Preview base config of env.${wEnv}`
        : `${s.present === true ? 'set' : s.present === false ? 'not set' : 'unknown'} for env.${wEnv}`,
      fix: s.fix ?? undefined,
    })),
  ];
}

// ════════════════════════════════════════════════════════════════════════════
// Orchestration
// ════════════════════════════════════════════════════════════════════════════

function writeProfileAndWrangler(state, profile) {
  writeFileSync(state.path, state.text);
  const wranglerText = readFileSync(PATHS.wrangler, 'utf8');
  writeFileSync(PATHS.wrangler, scaffoldWranglerText(wranglerText, profile.label, profile));
}

/**
 * Resolve the account workers.dev subdomain and substitute it into a
 * placeholder apiHost. An operator-chosen host (api.budo.app) is never touched.
 */
async function resolveApiHost(profile, env) {
  const e = profile.environments[env];
  if (!isPlaceholder(e.apiHost)) return null;

  const subdomain = await resolveWorkersSubdomain();
  if (!subdomain) {
    log.warn(`Could not resolve the account workers.dev subdomain — apiHost keeps its placeholder for ${env}.`);
    log.hint('Set CF_API_TOKEN (an OAuth session carries no bearer token), or edit apiHost by hand.');
    return null;
  }
  const host = workersDevHost(e.worker, subdomain);
  log.ok(`apiHost for ${env} resolved to ${host}`);
  log.warn('apiHost changed — register the Google redirect URI for the new host before enabling OAuth login.');
  log.hint(`https://${host}/auth/google/callback`);
  return host;
}

function printManualFollowups(profile, environments) {
  log.heading('Manual follow-up items');
  for (const env of environments) {
    const e = profile.environments[env];
    const wranglerEnv = wranglerEnvName(profile.label, env);
    log.info(`${env}: ${e.apiHost}`);
    log.hint(`Register the Google redirect: https://${e.apiHost}/auth/google/callback`);
    log.hint(`Set GOOGLE_CLIENT_ID in env.${wranglerEnv}.vars`);
    if (!e.customDomain) log.hint(`Attach DNS/custom domains for ${e.apiHost} and ${e.webOrigin}`);
    else log.hint(`Attach the Pages custom domain for ${e.webOrigin} (separate from the Worker domain)`);
    if (e.mail?.driver === 'resend') log.hint(`Verify the Resend sender domain used by ${e.mail.from}`);
    const vars = committedEnvVars(profile.label, env).worker;
    for (const { detail } of paymentWebhookReminders(loadSchema(), profile, env, vars)) log.hint(detail);
  }
}

function printPlan(profile, env, options) {
  log.info(`${env} plan`);
  const schema = loadSchema();
  const vars = committedEnvVars(profile.label, env);
  for (const step of buildProvisionPlan(profile, env, { ...options, schema, vars })) {
    log.ok(step.title);
    for (const argv of step.commands) log.cmd(renderCommand(argv));
    if (step.note) for (const line of step.note.split('\n')) log.hint(line);
  }
  if (!backupBucketName(profile, env)) log.hint('backup bucket: none for staging (disposable — RFC 0021 §4)');
}

async function provisionEnvironment(state, env, options) {
  const { withDomain, only } = options;
  const label = state.profile.label;
  const wEnv = wranglerEnvName(label, env);
  const plan = buildProvisionPlan(state.profile, env, options);
  const has = (id) => plan.some((step) => step.id === id);

  log.heading(`Provision ${label} → ${env}${only === 'all' ? '' : `  [only: ${only}]`}`);

  if (has('d1') || has('kv') || has('r2') || has('subdomain') || has('profile')) {
    const e = state.profile.environments[env];
    const d1Id = ensureD1(e);
    const kvId = ensureKv(label, env, e);
    ensureR2(e);

    const apiHost = await resolveApiHost(state.profile, env);
    const s3Endpoint = isPlaceholder(e.r2.s3Endpoint)
      ? `https://${accountId()}.r2.cloudflarestorage.com`
      : e.r2.s3Endpoint;

    state.text = updateProfileResourceIds(state.text, env, { d1Id, kvId, s3Endpoint, apiHost });
    state.profile = parseJsonc(state.text);
    writeProfileAndWrangler(state, state.profile);
    log.ok(`Profile and wrangler.jsonc updated for ${env}`);
  }

  if (has('backup')) {
    ensureBackupBucket(state.profile, env);
    ensureBackupLifecycle(state.profile, env);
  }
  if (has('cors')) ensureR2Cors(state.profile, env);
  if (has('pages')) ensurePages(state.profile.environments[env], env);
  if (has('secrets')) {
    ensureWorkerSecrets(wEnv);
    if (env === 'staging') ensurePreviewSecrets(wEnv);
  }
  if (has('worker')) ensureWorker(label, env);
  if (has('domain') && withDomain) await ensureCustomDomain(state, env);
  if (has('secrets') || has('worker')) reportExternalSecrets(state.profile, env, wEnv);
  if (has('secrets') && env === 'staging') reportExternalPreviewSecrets(state.profile, env, wEnv);
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) { usage(); return 0; }
  const state = loadProfile(args.label);
  const options = { withDomain: args.withDomain, only: args.only };

  if (args.check) {
    // Read-only: no confirmation gate, no account id, no file written. The
    // probes run through the same spawner; in --json mode it stays quiet so
    // stdout carries the report alone.
    const env = args.env ?? 'staging';
    const run = (argv, opts) => runCommand(argv, { ...opts, quiet: args.json });
    if (!args.json) log.heading(`Check ${args.label} → ${env}  (read-only)`);
    const vars = committedEnvVars(args.label, env);
    const report = runCheck(state.profile, env, loadSchema(), { run, vars });
    const results = checkResults(report);
    const code = mapExitCode(results);
    if (args.json) console.log(JSON.stringify({ ...report, exitCode: code }, null, 2));
    else {
      console.log(formatChecklist(args.label, env, state.profile.displayName, results));
      for (const line of formatReminders(report)) console.log(line);
      for (const line of formatKeyMode(report)) console.log(line);
    }
    return code;
  }

  // A full run is a bring-up: staging first, then production behind its gate.
  // A `--only` run is a targeted repair of ONE environment, so `--production`
  // there means production *instead of* staging — otherwise `make r2-cors-prod`
  // would quietly rewrite staging too, against the Makefile's naming rule.
  // `-e <env>` always names exactly one environment.
  const environments = args.env
    ? [args.env]
    : args.only === 'all'
      ? (args.production ? ['staging', 'production'] : ['staging'])
      : (args.production ? ['production'] : ['staging']);

  if (args.dryRun) {
    log.heading(`Dry run: ${args.label}`);
    for (const env of environments) printPlan(state.profile, env, options);
    log.info('Nothing was executed and no file was changed.');
    return 0;
  }

  accountId();

  for (const env of environments) {
    if (env === 'production') {
      await confirmProduction({ env, label: args.label, yes: args.yes });
    }
    await provisionEnvironment(state, env, options);
  }

  printManualFollowups(state.profile, environments);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main()
    .then((code) => { process.exitCode = code; })
    .catch((error) => {
      log.fail(error.message);
      process.exitCode = 1;
    });
}
