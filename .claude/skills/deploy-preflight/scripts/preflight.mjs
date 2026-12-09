#!/usr/bin/env node
/**
 * preflight.mjs — read-only GO / NO-GO before a staging deploy, a candidate
 * preview or a production release.
 *
 *   node .claude/skills/deploy-preflight/scripts/preflight.mjs \
 *        --label <label> --target staging|preview|production [--json]
 *
 * It only reads: git, `gh`, the provisioner's `--check`, the deploy CLI's
 * `--dry-run`, `wrangler d1 migrations list` and two Cloudflare GET endpoints.
 * It deploys nothing, writes no secret and prints no secret value.
 *
 * Every check ends as  pass · warn · fail · skip  (skip = could not be evaluated,
 * with the reason). Exit code: 0 GO (no fail) · 1 NO-GO (a fail) · 2 bad usage.
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const TARGETS = ['staging', 'preview', 'production'];

export function parseArgs(argv) {
  const out = { label: null, target: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--label') out.label = argv[++i];
    else if (a === '--target') out.target = argv[++i];
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!out.label || !/^[a-z0-9-]+$/.test(out.label) || !TARGETS.includes(out.target)) {
    throw new Error('usage: preflight.mjs --label <label> --target staging|preview|production [--json]');
  }
  return out;
}

/** The Cloudflare environment a target reads: a preview lives on staging. */
export const envOf = (target) => (target === 'production' ? 'production' : 'staging');

/**
 * Git rules per target. Production is released from a clean `main` that equals
 * `origin/main`; staging and previews need a clean tree whose commits are pushed
 * (the deploy is built from the checkout — an unpushed commit cannot be reviewed).
 */
export function gitChecks(target, git) {
  const checks = [];
  checks.push(git.dirty
    ? { id: 'git-clean', status: 'fail', detail: 'the working tree has uncommitted changes' }
    : { id: 'git-clean', status: 'pass', detail: 'clean tree' });
  if (target === 'production') {
    checks.push(git.branch === 'main' && git.head === git.originMain
      ? { id: 'git-ref', status: 'pass', detail: `main at ${git.head.slice(0, 7)} = origin/main` }
      : { id: 'git-ref', status: 'fail', detail: `production is released from main at origin/main; this is ${git.branch} at ${git.head.slice(0, 7)}` });
  } else if (target === 'preview' && git.branch === 'main') {
    checks.push({ id: 'git-ref', status: 'fail', detail: 'a preview is built from a candidate branch, never from main' });
  } else {
    checks.push(git.unpushed === 0
      ? { id: 'git-ref', status: 'pass', detail: `${git.branch} at ${git.head.slice(0, 7)}, pushed` }
      : { id: 'git-ref', status: git.unpushed === null ? 'fail' : 'warn', detail: git.unpushed === null ? `${git.branch} has no upstream — push it first` : `${git.unpushed} commit(s) not pushed` });
  }
  return checks;
}

/** CI on the exact commit. Red blocks everything; "no run" blocks production only. */
export function ciCheck(target, runs) {
  const decided = runs.find((r) => r.status === 'completed' && (r.conclusion === 'success' || r.conclusion === 'failure'));
  if (decided?.conclusion === 'success') return { id: 'ci', status: 'pass', detail: 'CI passed on this commit' };
  if (decided) return { id: 'ci', status: 'fail', detail: `CI failed on this commit — ${decided.url}` };
  const running = runs.some((r) => r.status !== 'completed');
  const detail = running ? 'CI is still running on this commit' : 'no CI run for this commit';
  return { id: 'ci', status: target === 'production' ? 'fail' : 'warn', detail };
}

/**
 * The provisioner's `--check --json` report → checks. A missing resource always
 * blocks. A missing Worker secret blocks; a missing Preview base-config secret
 * never does (a preview gets its secrets from the deploy CLI's --secrets-file).
 * A KV reported missing while the profile holds an id is a naming mismatch, not
 * an absence — the check looks the namespace up by its canonical name.
 */
export function infraChecks(report, { kvIdInProfile = false } = {}) {
  const checks = [];
  for (const r of report.resources) {
    if (r.present === true) continue;
    if (r.id === 'backup') {
      // No backup bucket is a real gap, but not one a deploy depends on.
      checks.push({ id: 'infra-backup', status: 'warn', detail: `backup bucket ${r.name} missing — production has no automated backup${r.fix ? ` → ${r.fix}` : ''}` });
    } else if (r.kind === 'kv' && kvIdInProfile) {
      checks.push({ id: `infra-${r.id}`, status: 'warn', detail: `${r.name} not found by name; the profile binds a namespace by id (legacy name?)` });
    } else {
      checks.push({ id: `infra-${r.id}`, status: r.present === false ? 'fail' : 'skip', detail: `${r.kind} ${r.name} ${r.present === false ? 'missing' : 'unknown'}${r.fix ? ` → ${r.fix}` : ''}` });
    }
  }
  const missing = (scope) => report.secrets.filter((s) => s.scope === scope && s.present === false).map((s) => s.name);
  const worker = missing('worker');
  if (worker.length) checks.push({ id: 'secrets-worker', status: 'fail', detail: `not set on the Worker: ${worker.join(', ')}` });
  const preview = missing('preview');
  if (preview.length) checks.push({ id: 'secrets-preview', status: 'warn', detail: `not on the Preview base config: ${preview.join(', ')} (previews take theirs from AQ_PREVIEW_* via --secrets-file)` });
  if (checks.length === 0) checks.push({ id: 'infra', status: 'pass', detail: 'every resource present, every Worker secret set' });
  return checks;
}

/** GO unless a check failed. */
export function verdict(checks) {
  return checks.some((c) => c.status === 'fail') ? 'NO-GO' : 'GO';
}

// ── impure part ─────────────────────────────────────────────────────────────

function sh(cmd, args, extraEnv = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...extraEnv } });
  return { status: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function readGit() {
  const out = (args) => sh('git', args).stdout.trim();
  sh('git', ['fetch', '--quiet', 'origin', 'main']);
  const upstream = sh('git', ['rev-parse', '--abbrev-ref', '@{u}']);
  return {
    dirty: out(['status', '--porcelain']) !== '',
    branch: out(['rev-parse', '--abbrev-ref', 'HEAD']),
    head: out(['rev-parse', 'HEAD']),
    originMain: out(['rev-parse', 'origin/main']),
    unpushed: upstream.status === 0 ? Number(out(['rev-list', '--count', '@{u}..HEAD'])) : null,
  };
}

function cfToken() { return process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || null; }
function cfAccount() { return process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || null; }

async function cfGet(path) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cfAccount()}${path}`, {
    headers: { Authorization: `Bearer ${cfToken()}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) throw new Error(`HTTP ${res.status}`);
  return body.result;
}

async function run({ label, target }) {
  const env = envOf(target);
  const wEnv = env === 'production' ? label : `${label}-staging`;
  const { loadAllProfiles } = await import(pathToFileURL(resolve(ROOT, 'scripts/demo/seed-demo.mjs')).href);
  const profile = loadAllProfiles()[label];
  if (!profile) throw new Error(`no profile config/labels/${label}.jsonc`);
  const e = profile.environments[env];
  const checks = [];

  const git = readGit();
  checks.push(...gitChecks(target, git));

  const ci = sh('gh', ['run', 'list', '--workflow', 'CI', '--commit', git.head, '--json', 'status,conclusion,url']);
  checks.push(ci.status === 0 ? ciCheck(target, JSON.parse(ci.stdout)) : { id: 'ci', status: 'skip', detail: 'gh could not list runs' });

  const tokenEnv = cfToken() ? { CF_API_TOKEN: cfToken() } : {};
  const infra = sh('node', ['scripts/cloudflare/provision-label.mjs', '--label', label, '-e', env, '--check', '--json'], tokenEnv);
  try {
    const kvId = e.kv?.id;
    checks.push(...infraChecks(JSON.parse(infra.stdout), { kvIdInProfile: typeof kvId === 'string' && /^[0-9a-f]{32}$/.test(kvId) }));
  } catch {
    checks.push({ id: 'infra', status: 'skip', detail: 'the infra check produced no report (not authenticated to Cloudflare?)' });
  }
  const d1Missing = checks.some((c) => c.id === 'infra-d1' && c.status === 'fail');

  if (git.branch !== 'main') {
    const lint = sh('node', ['scripts/db/check-migrations.mjs', '--base', 'origin/main']);
    checks.push({ id: 'migrations-lint', status: lint.status === 0 ? 'pass' : 'fail', detail: lint.status === 0 ? 'frozen + additive against origin/main' : (lint.stdout + lint.stderr).trim().split('\n').pop() });
  }

  if (d1Missing) {
    checks.push({ id: 'migrations-pending', status: 'skip', detail: 'no database to compare with' });
  } else {
    const list = sh('pnpm', ['--filter', 'api', 'exec', 'wrangler', 'd1', 'migrations', 'list', e.d1.name, '--env', wEnv, '--remote'], tokenEnv);
    const text = list.stdout + list.stderr;
    if (list.status !== 0) checks.push({ id: 'migrations-pending', status: 'skip', detail: 'wrangler could not list migrations' });
    else if (/No migrations to apply/.test(text)) checks.push({ id: 'migrations-pending', status: 'pass', detail: `${e.d1.name} is up to date` });
    else {
      const pending = [...new Set(text.match(/\d{4}_[\w-]+\.sql/g) || [])];
      checks.push({ id: 'migrations-pending', status: target === 'production' ? 'warn' : 'pass', detail: `${pending.length} migration(s) will be applied to ${e.d1.name}: ${pending.join(', ')}` });
    }
  }

  if (cfToken() && cfAccount()) {
    try {
      const project = await cfGet(`/pages/projects/${e.pagesProject}`);
      checks.push(project.production_branch === 'main'
        ? { id: 'pages-branch', status: 'pass', detail: `${e.pagesProject} serves main` }
        : { id: 'pages-branch', status: target === 'preview' ? 'warn' : 'fail', detail: `${e.pagesProject} has production branch "${project.production_branch}" — a deploy from main lands on main.${e.pagesProject}.pages.dev, not on the project URL` });
    } catch (err) {
      checks.push({ id: 'pages-branch', status: 'skip', detail: `could not read the Pages project (${err.message})` });
    }
    if (target === 'preview') {
      try {
        const sub = await cfGet(`/workers/scripts/${e.worker}/subdomain`);
        checks.push(sub.previews_enabled
          ? { id: 'preview-urls', status: 'pass', detail: `preview URLs enabled on ${e.worker}` }
          : { id: 'preview-urls', status: 'fail', detail: `previews_enabled is false on ${e.worker} — wrangler preview would return no URL` });
      } catch (err) {
        checks.push({ id: 'preview-urls', status: 'skip', detail: `could not read the Worker subdomain setting (${err.message})` });
      }
    }
  } else {
    checks.push({ id: 'pages-branch', status: 'skip', detail: 'no CF_API_TOKEN + CF_ACCOUNT_ID in the shell (a wrangler login session cannot call the API from here)' });
  }

  if (target !== 'preview') {
    const dry = sh('node', ['scripts/cloudflare/deploy.mjs', '--label', label, '-e', env, '--dry-run']);
    checks.push({ id: 'plan', status: dry.status === 0 ? 'pass' : 'fail', detail: dry.status === 0 ? 'the deploy CLI plans every step' : (dry.stdout + dry.stderr).trim().split('\n').pop() });
  }

  return { label, target, env, commit: git.head, branch: git.branch, checks, verdict: verdict(checks) };
}

function print(result) {
  const icon = { pass: '✅', warn: '⚠️ ', fail: '❌', skip: '➖' };
  console.log(`\nPreflight — ${result.label} → ${result.target} (${result.branch} at ${result.commit.slice(0, 7)})\n`);
  for (const c of result.checks) console.log(`${icon[c.status]} ${c.id.padEnd(20)} ${c.detail}`);
  console.log(`\n${result.verdict}\n`);
}

export async function main(argv) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { console.error(e.message); return 2; }
  let result;
  try { result = await run(opts); } catch (e) { console.error(e.message); return 2; }
  if (opts.json) console.log(JSON.stringify(result, null, 2)); else print(result);
  return result.verdict === 'GO' ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
