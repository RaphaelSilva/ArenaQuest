#!/usr/bin/env node
/**
 * scripts/backup/health.mjs — the health check that runs BEFORE a label's backup.
 *
 *   node scripts/backup/health.mjs --label <label> [--json]
 *
 * Read-only, production only. It answers one question — "can this label be backed
 * up right now, and is it alive?" — so a backup that cannot work fails on a line
 * that names the cause and its fix, instead of half-way through an export:
 *
 *   d1       the production database exists in the account          (blocks)
 *   bucket   the label's backup bucket exists                       (blocks)
 *   api      GET https://<apiHost>/health answers 200               (reported, never blocks:
 *            a label whose API is down is exactly the one whose data must be saved)
 *
 * Exit code: 0 the backup can run · 1 it cannot · 2 bad usage.
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function parseArgs(argv) {
  const out = { label: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--json') out.json = true;
    else if (argv[i] === '--label') out.label = argv[++i];
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!out.label || !/^[a-z0-9-]+$/.test(out.label)) throw new Error('usage: health.mjs --label <label> [--json]');
  return out;
}

/**
 * Turn the provisioner's `--check --json` report and the API probe into the three
 * lines. `report` is null when the check itself produced nothing (no credentials).
 */
export function evaluate({ label, report, api, root = label }) {
  const lines = [];
  const resource = (id) => report?.resources.find((r) => r.id === id) ?? null;
  const need = (id, what) => {
    const r = resource(id);
    if (!report) lines.push({ id, status: 'fail', detail: `${what}: the Cloudflare check returned nothing — CF_API_TOKEN / CF_ACCOUNT_ID missing in this job?`, fix: null });
    else if (r?.present === true) lines.push({ id, status: 'pass', detail: `${what} ${r.name} present`, fix: null });
    else lines.push({ id, status: 'fail', detail: `${what} ${r?.name ?? '(not in the profile)'} ${r?.present === false ? 'missing' : 'could not be verified'}`, fix: r?.fix ?? null });
  };
  need('d1', 'database');
  need('backup', 'backup bucket');
  const bucket = lines.find((l) => l.id === 'backup');
  if (bucket.status === 'fail' && resource('backup')?.present === false) {
    bucket.fix = `make set-new-label LABEL=${label} PRODUCTION=1 ONLY=backup`;
  } else if (bucket.status === 'pass') {
    bucket.detail = `backup bucket ${resource('backup').name} present (this label writes under ${root})`;
  }
  lines.push(api.ok
    ? { id: 'api', status: 'pass', detail: `${api.url} → ${api.status}`, fix: null }
    : { id: 'api', status: 'warn', detail: `${api.url} → ${api.status ?? api.error} (the backup still runs)`, fix: null });
  return { label, ok: !lines.some((l) => l.status === 'fail'), lines };
}

async function probe(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    return { url, ok: res.status === 200, status: res.status };
  } catch (e) {
    return { url, ok: false, status: null, error: e.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

export async function main(argv) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { console.error(e.message); return 2; }
  const { loadAllProfiles } = await import(pathToFileURL(resolve(ROOT, 'scripts/demo/seed-demo.mjs')).href);
  const profile = loadAllProfiles()[opts.label];
  if (!profile) { console.error(`no profile config/labels/${opts.label}.jsonc`); return 2; }

  const check = spawnSync('node', ['scripts/cloudflare/provision-label.mjs', '--label', opts.label, '-e', 'production', '--check', '--json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  let report = null;
  try { report = JSON.parse(check.stdout); } catch { /* evaluate() reports it */ }

  const { backupObjectRoot } = await import(pathToFileURL(resolve(ROOT, 'scripts/label.mjs')).href);
  const result = evaluate({ label: opts.label, report, root: backupObjectRoot(profile, 'production') ?? '(no backup block)', api: await probe(`https://${profile.environments.production.apiHost}/health`) });
  if (opts.json) console.log(JSON.stringify(result, null, 2));
  else {
    const icon = { pass: '✅', warn: '⚠️ ', fail: '❌' };
    console.log(`\nBackup health — ${opts.label} production\n`);
    for (const l of result.lines) console.log(`${icon[l.status]} ${l.id.padEnd(7)} ${l.detail}${l.fix ? `\n           → ${l.fix}` : ''}`);
    console.log(`\n${result.ok ? 'The backup can run.' : 'The backup cannot run.'}\n`);
  }
  return result.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
