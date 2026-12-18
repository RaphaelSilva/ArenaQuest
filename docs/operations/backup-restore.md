# Backup and restore runbook

**Scope:** production D1 databases and media buckets of every label (`arenaquest`,
`spaziord`, `budo`). Staging is disposable and is never backed up
([RFC 0021 §4](../product/RFCs/0021-release-candidate-previews-and-demo-seed.md)); KV holds only
rate-limit counters. Derived from [RFC 0025 §4](../product/RFCs/0025-ai-admin-assistant.md).

**Who runs this:** a human, at a terminal, with `wrangler login` done against the
Cloudflare account. Every restore command below is **tier 3**: the AI assistant may open
this page and fill in the placeholders, but it never executes a restore — see
[Never automate](#never-automate).

Placeholders: `<label>` is one of `arenaquest | spaziord | budo`. Every production
database is `<label>-db`, every media bucket `<label>-media`, and the backups of every
label live in **one shared bucket, `backup-databases`, under a folder per label**
(`backup-databases/<label>/…` — `backup.bucket` + `backup.prefix` in the profile). Every
key this page names (`d1/production/…`) is relative to that folder, and the wrangler environment of production is the label itself
(`--env <label>`), exactly as `make deploy-api-prod` and the backup scripts resolve
them from `config/labels/<label>.jsonc`.

---

## What exists

Written by `.github/workflows/backup.yml` (daily 07:30 UTC, drill Sunday 09:30 UTC) and
by the same scripts run by hand (`make backup-d1-prod LABEL=<label>`,
`make backup-r2-prod LABEL=<label>`, `node scripts/backup/drill.mjs`):

| Object in `backup-databases/<label>/` | Written by | Content |
|---|---|---|
| `d1/production/daily/YYYY/MM/DD/<stamp>.sql.gz` | `scripts/backup/export-d1.mjs` | gzipped `wrangler d1 export` of `<label>-db`; expires after `backup.retention.dailyDays` (35) |
| `d1/production/monthly/YYYY/MM/<stamp>.sql.gz` | `export-d1.mjs`, first run of a month | same bytes as that day's daily; expires after `backup.retention.monthlyMonths` (12) |
| `d1/production/manifest.json` | export, mirror and drill | the contract below; never expires |
| `r2/production/<key>` | `scripts/backup/mirror-r2.mjs` | a copy of `<label>-media/<key>`, same key under the prefix; an object deleted from the source stays here for `backup.retention.tombstoneDays` (90) |
| `r2/production/index.json` | `mirror-r2.mjs` | key → ETag/size of every mirrored object, with `removedAt` on tombstones |

`<stamp>` is the UTC instant with `-` for `:` (`2026-10-11T07-30-02Z`), so a key is a valid
file name everywhere.

**`manifest.json`** (`manifestVersion: 1`, the schema lives in `scripts/backup/manifest.mjs`):

- `d1.latest` — `{ ts, key, bytes, sha256, rowCounts, durationMs }` of the newest verified
  dump; `d1.history` the same entries newest last; `d1.monthly` one `{ month, key, ts }` per
  calendar month.
- `r2.lastRun` — `{ at, durationMs, copied, pending, failed, tombstoned, pruned, unchanged,
  sourceObjects, stoppedBy }` of the last mirror run. `pending > 0` means the mirror is
  behind (budget stop or failed copies) and the next run resumes.
- `drill` — `{ at, ok, dumpTs, dumpKey, mismatches, durationMs, error? }` of the last
  restore drill. `ok: false` lists per-table `{ table, expected, actual }` count
  differences, or `error` when the dump did not apply at all. A backup that has never been
  drilled is not counted as a backup by the status report (Task 11).

Everything is written through the public wrangler/S3 APIs with the label's own
credentials; nothing in this layout is served to users.

## CI secrets

**One bucket, one folder per label.** `backup-databases` holds database dumps only. The
lifecycle rules are per folder (`<label>-d1-daily`, `<label>-d1-monthly`), added one by
one by `make set-new-label LABEL=<label> PRODUCTION=1 ONLY=backup`, so provisioning one
label never replaces another label's rules. The media mirror refuses a label that uses
the shared bucket: a mirror needs a bucket of its own (`backup.bucket` without a
`backup.prefix`), and the `r2/production/` sections below — which still say
`<label>-backups` — apply only to such a label.

**The scheduled backup is the database only** (owner decision, December 2026). Each
label's job runs a health check (`scripts/backup/health.mjs`: the database and the
backup bucket exist, the API answers) and then the D1 export. Media is **not** mirrored
on a schedule; the mirror script and everything this page says about `r2/production/`
apply only to a mirror run by hand (`make backup-r2-prod LABEL=<label>`).

A database dump is also taken **before every production release that touches the API**:
`make deploy-prod` / `make deploy-api-prod` and the *Deploy Production* workflow run the
export first and deploy nothing when it fails (`SKIP_BACKUP=1` overrides it by hand).

Two secrets in the **GitHub environment `backups`** (Settings → Environments → backups —
this repository has no repository-level secret). Names only — no value is ever committed,
printed or echoed by the workflow or the scripts:

| Secret | Used by | Notes |
|---|---|---|
| `CF_API_TOKEN` | every step (wrangler) | needs D1 read and R2 read/write on `backup-databases` |
| `CF_ACCOUNT_ID` | every step (wrangler) | the same as the deploy workflows |

The *Deploy Production* workflow **depends on this workflow**: its first job calls
`backup.yml` for the label being released and the deploy job runs only when that backup
succeeded (a web-only release skips it). The called backup uses the `backups`
environment, so the label's own environment (`production` · `prod-budo` ·
`prod-spaziord`) needs no backup permission.

Locally, `wrangler login` replaces both. A manual mirror also needs the R2 pair in the
environment (`R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… make backup-r2-prod LABEL=<label>`),
never on the command line.

## Decide which restore

| Situation | Path | Window | Where it restores |
|---|---|---|---|
| Bad migration, bad bulk edit, a delete minutes to days ago; the database still exists | [1. Time Travel](#1-d1-time-travel) | the last **30 days**, to the second | in place, same `database_id` |
| The database is gone, corrupted beyond Time Travel, or you need a copy to inspect | [2. Restore a dump](#2-restore-a-dump) | 35 days daily, 12 months monthly | a new database (recommended) or the existing one |
| One or a few media objects deleted or overwritten | [3. R2 copy-back](#3-r2-copy-back) | 90 days after the deletion (tombstone window) | the media bucket, same key |
| Test a migration or a content change against real data before a deploy; keep a copy outside Cloudflare | [5. Pull to the home lab](#5-pull-to-the-home-lab) then [6. Replay production locally](#6-replay-production-locally) | whatever the pull holds (latest dump + mirror) | the **local** replica only — never a deployed environment |

Time Travel first whenever it applies: it is a Cloudflare-side rewind with no file in the
loop. Record a bookmark **before** any restore — it is the undo of the restore itself.

## 1. D1 Time Travel

Rewind `<label>-db` to a point in the last 30 days. Nothing is downloaded; the Worker keeps
running against the same database id.

1. Record the current position (the undo). Keep the printed `bookmark`:

   ```bash
   pnpm --filter api exec wrangler d1 time-travel info <label>-db --env <label>
   ```

   Add `--timestamp=<ISO 8601>` to see the bookmark of a past instant instead:

   ```bash
   pnpm --filter api exec wrangler d1 time-travel info <label>-db --env <label> --timestamp=2026-10-11T06:00:00Z
   ```

2. Restore to a bookmark (the form `scripts/db/reset-remote.mjs` and the deploy CLI print)
   or to a timestamp:

   ```bash
   pnpm --filter api exec wrangler d1 time-travel restore <label>-db --bookmark=<bookmark> --env <label>
   pnpm --filter api exec wrangler d1 time-travel restore <label>-db --timestamp=2026-10-11T06:00:00Z --env <label>
   ```

   wrangler asks for confirmation. The restore is itself a new point in time: the
   bookmark from step 1 undoes it with the same `restore --bookmark=…` command.

3. Verify (§4). Rows written after the chosen instant are gone — if some must be kept,
   export them first with [a dump](#2-restore-a-dump) of the current state.

## 2. Restore a dump

For a lost or unusable database, or to inspect a past state without touching production.
A dump restores into an **empty** database: it carries its own `CREATE TABLE`s and the
`d1_migrations` rows, so no migration is applied first.

1. Pick the dump. `d1.latest.key` in the manifest is the newest verified one; any
   `d1.history[]` or `d1.monthly[]` entry works the same way:

   ```bash
   pnpm --filter api exec wrangler r2 object get backup-databases/<label>/d1/production/manifest.json --file manifest.json --remote
   ```

2. Download it and check it against the manifest entry — **stop on a mismatch**, the
   object is not the one the export verified:

   ```bash
   pnpm --filter api exec wrangler r2 object get backup-databases/<label>/<d1.latest.key> --file dump.sql.gz --remote
   sha256sum dump.sql.gz        # must equal d1.latest.sha256; its size must equal d1.latest.bytes
   gunzip --keep dump.sql.gz    # → dump.sql
   ```

3. Choose the target.

   **A. A new database (recommended — production keeps its id until you switch).**

   ```bash
   pnpm --filter api exec wrangler d1 create <label>-db-restored
   pnpm --filter api exec wrangler d1 execute <label>-db-restored --remote --file dump.sql
   ```

   `d1 execute` resolves a database that is not in `wrangler.jsonc` by its name in the
   account, so no `--env` is needed here. Inspect it (§4) before switching. To make it
   production: set its `uuid` as `environments.production.d1.id` in
   `config/labels/<label>.jsonc` and as `database_id` of the `DB` binding in
   `env.<label>` of `apps/api/wrangler.jsonc` (the name may stay `<label>-db` by renaming
   the database in the dashboard, or change both files consistently), then redeploy the
   Worker — `make deploy-api-prod DEPLOY_LABEL=<label>` (the CLI confirms; `DEPLOY_LABEL`
   defaults to `arenaquest`). Keep the old database until the
   switch is verified.

   **B. In place (the id must not change).** Record a Time Travel bookmark first (§1 step
   1) — it undoes everything below. The dump cannot apply over existing tables, so drop
   them: list them and generate the statements, never type table names from memory.

   ```bash
   pnpm --filter api exec wrangler d1 execute <label>-db --remote --env <label> --json \
     --command "SELECT type, name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
   # → for each row: DROP VIEW "<name>"; / DROP TABLE "<name>";  (views first), run as one statement with
   pnpm --filter api exec wrangler d1 execute <label>-db --remote --env <label> --command "PRAGMA defer_foreign_keys = on; DROP TABLE \"…\"; …"
   pnpm --filter api exec wrangler d1 execute <label>-db --remote --env <label> --file dump.sql
   ```

   Put the Worker in front of a maintenance notice (or accept the gap) while this runs:
   between the drop and the end of the apply, requests fail.

4. Verify (§4). Row counts must match `d1.latest.rowCounts` of the dump you used — that is
   exactly what the weekly drill checks against a throwaway local copy.

## 3. R2 copy-back

An object deleted or overwritten in `<label>-media` is still in the mirror under the same
key, for 90 days after the deletion (`backup.retention.tombstoneDays`); after that it is
pruned. Nothing here touches D1: if the `media` row was deleted too, restore it with §1 or
§2 — the object alone is not visible to the application.

1. Confirm the key is mirrored (and when it was tombstoned):

   ```bash
   pnpm --filter api exec wrangler r2 object get <label>-backups/r2/production/index.json --file index.json --remote
   # the entry for "<key>" carries etag, size and, for a deleted object, removedAt
   ```

2. Download the mirrored object and put it back under its original key, with its content
   type (the `media` row's `content_type`, or a `HEAD` on the mirrored object):

   ```bash
   pnpm --filter api exec wrangler r2 object get <label>-backups/r2/production/<key> --file restored.bin --remote
   pnpm --filter api exec wrangler r2 object put <label>-media/<key> --file restored.bin --content-type <mime-type> --remote
   ```

3. Check it is byte-identical:

   ```bash
   pnpm --filter api exec wrangler r2 object get <label>-media/<key> --file check.bin --remote
   sha256sum restored.bin check.bin
   ```

The next mirror run sees the key present again with its ETag and clears the tombstone.
For **many objects** (a prefix, a whole bucket) use an S3 client against the profile's
`r2.s3Endpoint` with the R2 pair — the mirror key equals the source key under
`r2/production/`, so a prefix copy restores a prefix — e.g. with the AWS CLI:

```bash
aws s3 cp s3://<label>-backups/r2/production/<prefix> s3://<label>-media/<prefix> --recursive \
  --endpoint-url <r2.s3Endpoint>    # AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY = the R2 pair
```

Tombstoned objects are copied back as well by a recursive copy: compare with `index.json`
if deleted objects must stay deleted.

## 4. Verify

- **Backup state** — `make backup-status-prod LABEL=<label>` (lands with Task 11): dump
  age, size delta, last drill, mirror lag, Time Travel window. Until then, read the
  manifest (§2 step 1).
- **Restored database** — row counts against the manifest's `rowCounts`:

  ```bash
  pnpm --filter api exec wrangler d1 execute <label>-db --remote --env <label> --json \
    --command "SELECT 'users' AS t, COUNT(*) AS n FROM \"users\" UNION ALL SELECT 'topic_nodes' AS t, COUNT(*) AS n FROM \"topic_nodes\""
  ```

  then `GET /health` on the API and a login in the backoffice.
- **Prove the dump restores without touching production** — the drill, by hand:

  ```bash
  node scripts/backup/drill.mjs --label <label> -e production --dry-run   # the plan, no call
  node scripts/backup/drill.mjs --label <label> -e production --yes --keep  # writes manifest.drill; --keep leaves the local copy
  ```

  `--keep` prints the temp dir holding `dump.sql` and the local `d1/` store, which
  `wrangler d1 execute arenaquest-db --local --persist-to <dir>/d1 --command …` can query.

## 5. Pull to the home lab

The off-account copy ([RFC 0025](../product/RFCs/0025-ai-admin-assistant.md), Resolved
Decision 4) is the operator's own disk, on demand — there is no schedule in the repo; a
cron on the home lab is the operator's.

```bash
make backup-pull-prod LABEL=<label>                 # → .arenaquest/backups/<label>-production/
make backup-pull-prod LABEL=<label> DRY_RUN=1       # the plan: counts and bytes, nothing written
make backup-pull-prod LABEL=<label> OUT=/srv/aq CONCURRENCY=6
```

`scripts/backup/pull.mjs` reads the **backup bucket only** — `wrangler r2 object get
backup-databases/<label>/…`, never the media bucket, never D1 — so `wrangler login` with the
read-only token (`AQ_CF_READ_TOKEN`, R2 read on `backup-databases`) is enough. It leaves:

| Path under `.arenaquest/backups/<label>-production/` | Content |
|---|---|
| `d1/<stamp>.sql.gz` | the dump `d1.latest` names, SHA-256 verified against the manifest before it gets its name (a mismatch is removed and the run exits 1) |
| `d1/manifest.json` | a copy of the manifest at pull time — what §6 verifies against, offline |
| `r2/index.json` | a copy of the mirror index at pull time |
| `r2/<key>` | every mirrored object under its source key, tombstoned ones included (the mirror keeps them on purpose) |

Older dumps already on disk are left alone. The run is **resumable**: an object already
present with the index's size is skipped, an interrupted download leaves a `.part` the
next run replaces, and a failed object exits 1 after the summary so the next run picks it
up — a second run on an up-to-date copy downloads nothing and says so. The pull then
writes `.arenaquest/backup-pull-<label>-production.json` (`{ pulledAt, dumpTs, objects }`),
the ledger `make backup-status-prod` reads for its home-lab line (green when the pull is
at most 7 days old). Speed note: there is one `wrangler` process per object, which is
slower than an S3 client but needs no write-capable credential; `CONCURRENCY` bounds it.

## 6. Replay production locally

Turns the pull into a production replica on **this machine** — the local D1 replica plus
wrangler's local bucket — so `make dev-api` serves real data for testing a migration or a
content change before a deploy.

```bash
make backup-restore-local LABEL=<label> DRY_RUN=1   # the plan: dump, tables, media count, what is replaced
make backup-restore-local LABEL=<label>             # asks; CONFIRM=1 passes --yes (no TTY without it aborts)
make backup-restore-local LABEL=<label> PERSIST_TO=/srv/aq/state SKIP_MEDIA=1
```

`scripts/backup/restore-local.mjs`, in order: finds the newest `d1/*.sql.gz` under the
pull directory (`FROM=` overrides; `--dump <path>` picks a specific one), looks its
entry up in the pulled `manifest.json` and **verifies bytes and SHA-256 again** — a
mismatch aborts with the re-pull command before anything is touched — prints what will
be replaced and asks, removes **only** `<persist>/v3/d1`, gunzips and applies the dump
with `wrangler d1 execute arenaquest-db --local --persist-to <dir> --file` (the drill's
mechanism; the local database name is a handle into the persist dir whatever the label),
counts the restored tables with export-d1's statements and compares them with the
entry's `rowCounts` (a mismatch exits 1 and leaves the replica in place for inspection),
then puts every pulled object into the local bucket in-process through
`getPlatformProxy` under its source key.

**Local only.** The replica holds real student data. `-e staging` and `-e production`
are refused before anything is read, and so is a `PERSIST_TO` whose path carries any
profile's production or staging D1 or bucket name; no wrangler call ever carries
`--remote`. Never copy the persist directory to a shared machine or a deployed
environment. The default persist directory is `apps/api/.wrangler/state`, what
`make dev-api` serves; with `PERSIST_TO=<dir>` start the Worker on that store instead:

```bash
pnpm --filter api exec wrangler dev --persist-to <dir>
```

Row counts to check by hand, after `make dev-api`:

```bash
pnpm --filter api exec wrangler d1 execute arenaquest-db --local --json \
  --command "SELECT 'users' AS t, COUNT(*) AS n FROM \"users\" UNION ALL SELECT 'topic_nodes' AS t, COUNT(*) AS n FROM \"topic_nodes\""
```

`make db-reset-local` rebuilds the seeded local replica afterwards.

## Never automate

The commands in §1–§3 are **restore commands**: each one overwrites or replaces production
data and has a window in which the application answers wrongly or not at all. They are
deliberately not wrapped in a Make target, a script or a workflow — a human types them, with
a bookmark recorded first. The assistant (RFC 0025 §5, tier 3) may print the exact
command with the placeholders filled in; it never runs it, and a tool that could is out of
scope by the milestone guardrail. Backups themselves (export, mirror, drill) are the only
automated part, and they only ever write to the label's folder of `backup-databases`.
