#!/usr/bin/env node
/**
 * ci-health.mjs — read-only health report of the repository's GitHub Actions.
 *
 * For every workflow: the state of the latest run on `main` (or `--branch`), how
 * long it has been red, when it last passed, and — for a red one — the failing
 * job and step plus the known cause when the failed log matches a signature.
 *
 *   node .claude/skills/ci-health/scripts/ci-health.mjs [--branch main] [--limit 30] [--json]
 *
 * Reads through the `gh` CLI only. Writes nothing, re-runs nothing.
 * Exit code: 0 every workflow green (or never run) · 1 at least one red · 2 gh failed.
 */
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * Known failure signatures, most specific first. `match` runs against the failed
 * log of the latest red run; `cause` and `fix` are what the report prints. Add a
 * row whenever a new recurring failure is diagnosed — that is the point of the file.
 */
export const SIGNATURES = [
  {
    id: 'd1-missing',
    match: /could not be found \[code: 7404\]/,
    cause: 'The D1 database id in the label profile does not exist in the Cloudflare account.',
    fix: 'make infra-check-staging LABEL=<label>, then make set-new-label LABEL=<label> (recreates it and rewrites the id).',
  },
  {
    id: 'cf-auth',
    match: /Authentication error \[code: 10000\]|CLOUDFLARE_API_TOKEN environment variable|non-interactive environment.*API token/s,
    cause: 'Cloudflare credentials are missing or lack a permission in the job.',
    fix: 'Check that the job declares its `environment:` and that the environment holds CF_API_TOKEN / CF_ACCOUNT_ID (gh secret list --env <name>).',
  },
  {
    id: 'backup-bucket',
    match: /r2 object get d1\/production\/manifest\.json exited with status/,
    cause: 'The backup bucket could not be read: it does not exist, or the `backups` environment has no credentials.',
    fix: 'gh secret list --env backups; make infra-check-production LABEL=<label> (backup row).',
  },
  {
    id: 'guard',
    match: /Preflight guard failed/,
    cause: 'The no-dev-seed guard aborted the deploy before any step ran.',
    fix: 'Read the lines above it: a missing D1 (7404), a missing credential, or a dev-seed account in the target database.',
  },
  {
    id: 'preview-urls',
    match: /returned no preview\.urls/,
    cause: 'Preview URLs are switched off on the staging Worker (previews_enabled: false).',
    fix: 'Re-enable them on the Worker subdomain setting, then redeploy the preview (see the preview-candidate skill).',
  },
  {
    id: 'oasdiff-install',
    match: /Failed to get oasdiff version|Failed to download https:\/\/api\.github\.com\/repos\/oasdiff/,
    cause: 'The oasdiff installer could not reach the GitHub API (rate limit on the runner IP).',
    fix: 'Keep the version pinned in ci.yml (`version=<x.y.z> sh`); re-run the job if it is already pinned.',
  },
  {
    id: 'oasdiff-missing',
    match: /oasdiff: (command )?not found|oasdiff.*No such file/,
    cause: 'The oasdiff binary was not found after its installer ran.',
    fix: 'Check the install path used in ci.yml (Run oasdiff Breaking Change Check).',
  },
  {
    id: 'oasdiff-breaking',
    match: /breaking changes? (found|detected)|error at .*api-.*\[/i,
    cause: 'The PR changes the OpenAPI document in a breaking way.',
    fix: 'Make the change additive, or label the PR `breaking-change` when it is intended.',
  },
  {
    id: 'generated-drift',
    match: /git diff --exit-code apps\/(api\/openapi\.json|web\/src\/lib\/api-types\.gen\.ts)/,
    cause: 'A generated file is stale (openapi.json or api-types.gen.ts).',
    fix: 'pnpm --filter api dump-openapi && pnpm --filter web gen:api-types, then commit.',
  },
  {
    id: 'node-test',
    match: /^.*not ok \d+ - (.+)$/m,
    cause: 'A script unit test failed (node:test, `make test-scripts`).',
    fix: 'make test-scripts locally; the failing test is named in the detail.',
  },
  {
    id: 'vitest',
    match: /FAIL\s+\S+\.(spec|test)\.tsx?/,
    cause: 'A Vitest test failed.',
    fix: 'make test-api / make test-web locally.',
  },
  {
    id: 'migrations',
    match: /check-migrations.*(frozen|not additive)|migration .* (was modified|is not additive)/i,
    cause: 'The migration lint refused a change (frozen base migration, or a non-additive one).',
    fix: 'node scripts/db/check-migrations.mjs --base origin/main.',
  },
];

/** The first signature matching `log`, with the captured detail when there is one. */
export function classify(log) {
  for (const sig of SIGNATURES) {
    const m = sig.match.exec(log);
    if (m) return { id: sig.id, cause: sig.cause, fix: sig.fix, detail: m[1] ?? null };
  }
  return null;
}

/**
 * Summarise one workflow's runs (newest first): latest state, red streak, last
 * green. Cancelled and skipped runs neither break nor extend a streak.
 */
export function summarise(runs) {
  const decided = runs.filter((r) => r.conclusion === 'success' || r.conclusion === 'failure');
  if (decided.length === 0) return { state: 'never-run', redStreak: 0, redSince: null, lastGreen: null, latest: null };
  const latest = decided[0];
  const firstGreen = decided.findIndex((r) => r.conclusion === 'success');
  const redStreak = firstGreen === -1 ? decided.length : firstGreen;
  return {
    state: latest.conclusion === 'success' ? 'green' : 'red',
    redStreak,
    redSince: redStreak > 0 ? decided[redStreak - 1].createdAt : null,
    lastGreen: firstGreen === -1 ? null : decided[firstGreen].createdAt,
    latest,
  };
}

function gh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) {
    throw new Error(`gh ${args.slice(0, 3).join(' ')} failed: ${(r.stderr || r.error?.message || '').trim()}`);
  }
  return r.stdout;
}

function failedSteps(runId) {
  const { jobs } = JSON.parse(gh(['run', 'view', String(runId), '--json', 'jobs']));
  return jobs
    .filter((j) => j.conclusion === 'failure')
    .map((j) => ({ job: j.name, steps: j.steps.filter((s) => s.conclusion === 'failure').map((s) => s.name) }));
}

function failedLog(runId) {
  const r = spawnSync('gh', ['run', 'view', String(runId), '--log-failed'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : '';
}

export function parseArgs(argv) {
  const out = { branch: 'main', limit: 30, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--branch') out.branch = argv[++i];
    else if (a === '--limit') out.limit = Number(argv[++i]);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!out.branch || !Number.isInteger(out.limit) || out.limit < 1) throw new Error('usage: ci-health.mjs [--branch <b>] [--limit <n>] [--json]');
  return out;
}

function collect({ branch, limit }) {
  const workflows = JSON.parse(gh(['workflow', 'list', '--json', 'name,state,path']))
    .filter((w) => w.state === 'active' && w.path.startsWith('.github/workflows/'));
  return workflows.map((w) => {
    const runs = JSON.parse(gh([
      'run', 'list', '--workflow', w.name, '--branch', branch, '--limit', String(limit),
      '--json', 'databaseId,conclusion,createdAt,event,headSha,url',
    ]));
    const summary = summarise(runs);
    const entry = { workflow: w.name, file: w.path, sampled: runs.length, ...summary, failed: [], diagnosis: null };
    if (summary.state === 'red') {
      entry.failed = failedSteps(summary.latest.databaseId);
      entry.diagnosis = classify(failedLog(summary.latest.databaseId));
    }
    return entry;
  });
}

const day = (iso) => (iso ? iso.slice(0, 10) : '—');

function print(report, { branch, limit }) {
  console.log(`\nCI health — branch ${branch}, last ${limit} runs per workflow\n`);
  for (const w of report) {
    const icon = { green: '✅', red: '❌', 'never-run': '➖' }[w.state];
    if (w.state === 'green') {
      console.log(`${icon} ${w.workflow} — green (latest ${day(w.latest.createdAt)})`);
    } else if (w.state === 'never-run') {
      console.log(`${icon} ${w.workflow} — no decided run on ${branch}`);
    } else {
      const streak = w.redStreak === w.sampled || w.lastGreen === null ? `${w.redStreak}+ runs` : `${w.redStreak} run(s)`;
      console.log(`${icon} ${w.workflow} — RED for ${streak}, since ${day(w.redSince)}; last green ${day(w.lastGreen)}`);
      for (const f of w.failed) console.log(`     job: ${f.job} → step: ${f.steps.join(', ') || '(none reported)'}`);
      if (w.diagnosis) {
        console.log(`     cause: ${w.diagnosis.cause}${w.diagnosis.detail ? ` [${w.diagnosis.detail}]` : ''}`);
        console.log(`     fix:   ${w.diagnosis.fix}`);
      } else {
        console.log('     cause: no known signature — read the log: gh run view ' + w.latest.databaseId + ' --log-failed');
      }
      console.log(`     run:   ${w.latest.url}`);
    }
  }
  const red = report.filter((w) => w.state === 'red').length;
  console.log(`\n${red === 0 ? 'All workflows green.' : `${red} workflow(s) red.`}\n`);
}

export function main(argv) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { console.error(e.message); return 2; }
  let report;
  try { report = collect(opts); } catch (e) { console.error(e.message); return 2; }
  if (opts.json) console.log(JSON.stringify({ branch: opts.branch, workflows: report }, null, 2));
  else print(report, opts);
  return report.some((w) => w.state === 'red') ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
