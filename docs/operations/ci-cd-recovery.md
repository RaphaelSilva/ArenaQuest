# CI/CD recovery — diagnosis and fix plan

**Diagnosed:** 2026-12-03 · **Branch:** `fix/ci-cd-pipeline-recovery` · **Scope:** all 611 GitHub
Actions runs of the repository, with the failing step and log read for every failed CI and
deploy run since 2026-09-01.

This file is the handover for the work. It is written so a new session can resume from it with
no other context: each problem has its evidence, its root cause, the steps to fix it and how to
prove the fix. Update the status table as each one closes, and delete the file (or fold it into
`docs/onboarding.md`) once all three are green.

## Status

| # | Workflow | Failing since | Root cause | Needs | Status |
|---|----------|---------------|------------|-------|--------|
| 1 | CI | early Nov 2026 (last green: Nov 5) | One stale test | Code change | **Fixed on this branch** — 796/796 locally; awaiting a green CI run |
| 2 | Deploy API / Deploy Web | Oct 2, 2026 (last green: Aug 8, on `develop`) | Staging D1 database does not exist | Cloudflare access | **Open** |
| 3 | Backups | Oct 12, 2026 — its first run (58 of 58 failed) | Cloudflare secrets empty in the job | GitHub settings access | **Open** |

Nothing here is flaky: each workflow fails the same way on every run. The three problems are
independent and can be fixed in any order; the order below is cheapest first.

---

## 1. CI — one stale test

### Evidence

- Job `Verify (Lint, Build & Test)`, step `Run Tests` → `make test` → `make test-scripts`
  (`Makefile:169`) exits 1.
- `not ok 678 - db-reset-local is local-only and idempotently replaces all workerd state`,
  `scripts/makefile.test.mjs:72`, `AssertionError: 22 !== 8`. The other 795 tests pass.
- All 20 `Run Tests` failures since November whose log could be read are this one test.
- Reproduces locally: `node --test scripts/makefile.test.mjs`.

### Root cause

The test runs `make db-reset-local` twice against a stub `pnpm` and asserts the stub was called
8 times in total (4 per run). Commit `e67c7d8` (2026-10-01, *local submissions seed*) grew
`db-seed-local`, so one run now issues 11 calls:

- 1 × `wrangler d1 migrations apply … --local`
- 7 × `wrangler d1 execute … --local --file ./migrations/seed/*.sql`
- 3 × `wrangler r2 object put … --local` (placeholder objects for the seed submissions)

Two things in the test are therefore stale, not one:

1. `assert.equal(commands.length, 8)` — the count is now 22.
2. `commands.every((c) => c.includes('wrangler d1 ') && c.includes(' --local'))` — the three R2
   puts are not `wrangler d1` commands, so this fails as soon as the count is fixed.

The Makefile is right; the test is behind it.

### Fix

In `scripts/makefile.test.mjs`:

1. Stop hardcoding the count. Split the log into the two runs and assert both issued the same
   command list (that is what "idempotent" means here), with a floor of one migrate call.
2. Keep the property the test exists for — *local only* — and widen the allow-list: every
   command is `wrangler d1 …` or `wrangler r2 object put …`, and every one carries `--local`.
3. Keep the negative assertion unchanged: no `--remote`, no `deploy`.

### Verify

```bash
node --test scripts/makefile.test.mjs
```

```bash
make test-scripts
```

Then push and confirm the `CI` workflow is green on the PR.

---

## 2. Deploys — the staging D1 database does not exist

### Evidence

- Job `Deploy to Staging`, step `Deploy API (Staging)` / `Deploy Web (Staging)`: the preflight
  guard (`apps/api/scripts/check-no-dev-seed.ts`) aborts with
  `The database 6a2f5784-c57e-46ae-a858-27ca876f1dfe could not be found [code: 7404]`.
- All 14 deploy failures since October are this error.
- The Cloudflare account holds exactly four D1 databases (listed 2026-12-03):

  | Name | Id |
  |------|----|
  | `arenaquest-db` | `148eaf0b-b615-4e0d-83c0-8d8c681061e4` |
  | `budo-db` | `9cadb9ea-9a8b-4f85-a1c9-5dcb7c3a0b1a` |
  | `budo-db-staging` | `c4884534-9070-42c6-bdb2-9bc2c843f41c` |
  | `spaziord-db` | `06614104-3acb-4d98-b29d-0dd141f37b98` |

  `arenaquest-db-staging` is not there. Neither is `spaziord-db-staging`
  (`fc1fe1ce-df8f-4579-b9f8-3b3c1abc206f` in the config).

### Root cause

The configuration still points at a database id that no longer exists in the account. The id
is committed in four places:

- `config/labels/arenaquest.jsonc:23`
- `apps/api/wrangler.jsonc:384`, `:431`, `:522`

### Knock-on effect

`deploy-production` declares `needs: deploy-staging`, so it is **skipped** on every run. No
production deploy has gone out through CI since at least September; whatever is live was
deployed by hand.

### Fix

1. Check what else of `arenaquest` staging is missing before creating anything:

   ```bash
   make infra-check-staging LABEL=arenaquest
   ```

2. Preview, then provision staging (creates the missing D1 and any other missing resource):

   ```bash
   make set-new-label LABEL=arenaquest DRY_RUN=1
   ```

   ```bash
   make set-new-label LABEL=arenaquest
   ```

3. Replace the old id `6a2f5784-…` with the new one in the four places listed above, if the
   provisioner did not already rewrite them. Search to be sure none is left:

   ```bash
   grep -rn "6a2f5784" config apps/api/wrangler.jsonc
   ```

4. Apply migrations and, since staging is disposable (RFC 0021 §4), seed the demo:

   ```bash
   make db-migrate-staging
   ```

   ```bash
   make db-seed-demo-staging LABEL=arenaquest
   ```

5. Decide what to do with `spaziord-staging`: provision it the same way, or accept it as
   unprovisioned. No workflow deploys to it automatically, so it does not block CI.

### Verify

```bash
node scripts/cloudflare/deploy.mjs --label arenaquest -e staging --scope api --dry-run
```

Then merge to `main` (or run `Deploy API` / `Deploy Web` via `workflow_dispatch`) and confirm
`Deploy to Staging` passes and `Deploy to Production` reaches its approval gate instead of
being skipped.

### Open question

Why the database disappeared is not known — the workflows never delete a database, so it was
removed outside CI. Worth a look at the Cloudflare audit log before recreating it.

---

## 3. Backups — no credentials reach the job

### Evidence

- Jobs `Backup (arenaquest)`, `Backup (spaziord)`, `Backup (budo)`: step `D1 export` fails on
  its first Cloudflare call, `r2 object get d1/production/manifest.json exited with status 1`
  (`scripts/backup/manifest.mjs:377`).
- The step's environment in the log prints `CF_API_TOKEN:` and `CF_ACCOUNT_ID:` **empty**. In
  the deploy jobs the same two print as `***`, i.e. set.
- 58 of 58 runs failed, starting with the workflow's first run on 2026-10-12.

### Root cause

`.github/workflows/backup.yml` runs its jobs with `environment: backups` (added by `c84beb1`,
2026-11-05) and secrets in this repository are environment-scoped — there are none at
repository level. The `backups` environment evidently holds no secrets, so every
`${{ secrets.* }}` resolves to an empty string.

This is inferred from the empty values in the log: the environment's secret list could not be
read directly during the diagnosis.

### Consequence

No production backup has ever been produced by this workflow, and the weekly restore drill has
never passed. Until this is fixed, the only recovery path is D1 Time Travel.

### Fix

In GitHub → Settings → Environments → `backups` (create it if missing; **no** required
reviewers, or the scheduled run will wait for an approval forever), add:

- `CF_API_TOKEN`
- `CF_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`

Use the same values the `production` environment holds. Never commit them or paste them into
a chat or a log.

Before the first run, check the backup buckets exist (they are created in production only):

```bash
make infra-check-production LABEL=arenaquest
```

### Verify

Run the `Backups` workflow with `workflow_dispatch` for one label, `drill: false`; then again
with `drill: true`. Both must be green, and:

```bash
make backup-status-prod LABEL=arenaquest
```

must report a fresh D1 dump and mirror. Repeat for `budo` and `spaziord`.

---

## Afterwards — keep it from recurring

- **Make CI a required check.** PRs were merged while CI was red (e.g. #89), so a failing check
  blocks nothing. Once problem 1 is fixed, require `Verify (Lint, Build & Test)` on `main`
  (Settings → Branches / Rulesets).
- **Node 20 action deprecation.** `actions/checkout@v4`, `actions/setup-node@v4` and
  `pnpm/action-setup@v4` emit a warning on every job. Not a failure today; bump them when
  convenient.

## Already resolved — do not chase

- `Verify OpenAPI Document is Up-to-Date` (44 failures in September) and
  `Run oasdiff Breaking Change Check` (October) no longer occur; the latter was fixed by
  `c84beb1`.
- Scheduled backup runs start hours after 07:30 UTC. That is GitHub's cron queueing, not a
  defect.
