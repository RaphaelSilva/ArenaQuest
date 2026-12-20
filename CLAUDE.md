# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

**Makefile naming rule** — an unsuffixed target is **always local**. A target
that touches a deployed environment **names that environment in its own name**
(`db-migrate-staging`, `deploy-prod`). `-api` / `-web` / `-shared` are *scope*,
not environment. There is no implicit production: every `-prod` target prompts
for confirmation (`CONFIRM=1` bypasses). Never introduce a `-dev` suffix for an
environment — `dev` means "development server", and `local` means the local
replica.

**First run on a new machine:**
```bash
make setup        # deps + .dev.vars/.env.local + local D1 migrate & seed (idempotent)
make doctor       # read-only diagnosis; exit 0 clean / 1 hard gap / 2 soft gap
```
See `docs/onboarding.md` for the full runbook and known issues.

**Run all apps locally:**
```bash
make dev          # all apps in parallel (Turborepo)
make dev-web      # Next.js only (localhost:3000)
make dev-api      # Cloudflare Worker only (localhost:8787)
```

**Build, lint, test:**
```bash
make build             # build all workspaces (with Turborepo caching)
make lint              # lint entire monorepo
make test              # run all tests
make test-api          # run API tests only (Vitest + Cloudflare Workers pool)
make test-web          # run Web tests only
```

**Run a single test (Vitest in apps/api):**
```bash
cd apps/api && pnpm test test/index.spec.ts
cd apps/api && pnpm test --grep "test name"
```

**Git worktrees (one per feature):**
```bash
make worktree-open KIND=rfc NUMBER=16 SLUG=x      # planning: docs/rfc-0016-x → .worktrees/rfc-0016-x
make worktree-open KIND=milestone MILESTONE=21    # execution: feature/m21/candidate → .worktrees/m21-candidate
make worktree-open KIND=backlog TOPIC=ux FEATURE=x # backlog pair: feature/backlog/ux/x/candidate → .worktrees/backlog-ux-x-candidate
make worktree-sweep DRY_RUN=1                     # preview removing worktrees whose PR merged
```

**Cloudflare & Database:**
```bash
make cf-typegen            # regenerate Worker bindings types
make db-migrate-local      # apply migrations to the local D1 replica
make db-seed-local         # seed local test accounts (idempotent, local only)
make db-reset-local        # delete the local replica, re-migrate, re-seed
make db-migrate-staging    # apply migrations to remote staging D1
make db-migrate-prod       # apply migrations to remote production D1 (confirms)
make create-db-prod        # create production D1 database (confirms)
make create-kv-prod        # create RATE_LIMIT_KV namespace (confirms)
```

**Deploy:**
```bash
make deploy-staging        # both apps → staging
make deploy-api-staging    # API → staging Workers
make deploy-web-staging    # Web → staging Pages
make deploy-prod           # both apps → production (confirms)
make deploy-api-prod       # API → production Workers (confirms)
make deploy-web-prod       # Web → production Pages (confirms)
```
`deploy`, `deploy-api` and `deploy-web` were removed — they used to mean
production implicitly. Every `deploy-*` target is now a thin wrapper that
forwards to the label-aware deploy CLI, `scripts/cloudflare/deploy.mjs` (stock
`arenaquest` label), e.g.:

```bash
node scripts/cloudflare/deploy.mjs --label arenaquest -e <staging|production> \
     [--scope api|web|all] [--yes] [--dry-run]
```

The CLI resolves the tenant profile from `config/labels/<label>.jsonc`, runs the
no-dev-seed guard (`apps/api/scripts/check-no-dev-seed.ts`) and the production
confirmation itself, migrates the profile's D1 database, deploys the Worker, and
builds + deploys the Pages project with the brand vars baked from the profile —
so the Makefile targets no longer hardcode a database name or brand env.
Cloudflare credentials are resolved by context: `wrangler login` locally, or
`CF_API_TOKEN` + `CF_ACCOUNT_ID` in CI. The workflows run the same CLI, one role
each: `deploy-staging.yml` deploys the reference label `arenaquest` to staging after
a **green CI on `main`** (`workflow_run`; another label on dispatch),
`preview-candidate.yml` is manual from a candidate branch, and
`deploy-production.yml` is **manual only**, one label per run behind its environment
approval — nothing deploys production on a push. `ci.yml` is the only verification.
See `docs/onboarding.md` for the full invocation and the manual release path.

**Provisioning a new tenant:**
```bash
make label-new LABEL=x            # write config/labels/x.jsonc, fill the anchors
make set-new-label LABEL=x        # provision staging (DRY_RUN=1 to preview)
make set-new-label LABEL=x PRODUCTION=1   # staging, then production (confirms)
```
`set-new-label` forwards to `scripts/cloudflare/provision-label.mjs`, which creates
**both planes** for a label: D1, KV, R2 and the Pages project, plus the backend —
profile-derived R2 CORS, a generated `JWT_SECRET`, and a real Worker (by spawning
the deploy CLI, so there is still one release code path). Extra knobs:
`WITH_DOMAIN=1` attaches the `apiHost` custom domain when its zone is already active
in the account; `ONLY=cors|secrets|worker|domain` runs one group for a targeted
repair, against a single environment. `make r2-cors-*` now forward to it —
R2 CORS is derived from the profile's `webOrigin`, not from a committed file.
`create-db-*` / `create-kv-*` are superseded by `set-new-label`. Every production
profile declares a `backup` block (the shared bucket `backup-databases` + the label's folder as `prefix` + retention; RFC 0025) that the
provisioner creates in production only, with its lifecycle rules, and
`--check` / `make infra-check-<env> LABEL=x` (`JSON=1`) reports the label's
resources and secret *names* read-only, each gap with its fix command.

**Secret contract for provisioning.** `JWT_SECRET` is generated per label *and* per
environment (a shared key would let a token minted for one tenant verify on another),
handed to wrangler over stdin, and never overwritten once set. The externally-valued
secrets (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `GOOGLE_CLIENT_SECRET`,
`RESEND_API_KEY`) are only *detected by name* and reported with their fix command —
provisioning never writes them, and no secret value ever reaches argv, disk or a log
line. See RFC 0012 and `docs/onboarding.md`.

**Backups (RFC 0025 §4).** Scheduled backups are **database-only** (owner decision,
2026-12): `.github/workflows/backup.yml` runs, per production label and in its own job, a
read-only health check (`scripts/backup/health.mjs`: database and backup bucket exist, API
answers) and then the D1 export, daily at 07:30 UTC (offset from the 06:00 billing cron),
and the restore drill on Sunday 09:30 UTC; `workflow_dispatch` runs one label or `all`,
with `drill: true` for the drill. Its secrets (`CF_API_TOKEN`, `CF_ACCOUNT_ID`) live in the
GitHub environment `backups`. Every label writes to **one shared bucket, `backup-databases`,
under its own folder** (`backup.bucket` + `backup.prefix` → `backup-databases/<label>/d1/production/…`;
keys and the manifest stay relative to that folder, lifecycle rules are per folder and added
one by one, and two labels resolving to the same folder are refused). Every step calls the scripts with their flags —
`make backup-d1-prod LABEL=x` (`scripts/backup/export-d1.mjs`: gzipped dump + SHA-256 +
row counts, verified before `d1/production/manifest.json` is updated) and
`node scripts/backup/drill.mjs --label x -e production --yes`
(latest dump → SHA-256 check → throwaway local D1 → row counts vs the manifest → `drill:
{ at, ok, mismatches }`). The media mirror (`make backup-r2-prod LABEL=x`,
`scripts/backup/mirror-r2.mjs`: incremental copy under `r2/production/`, deleted objects
tombstoned 90 days) is **manual only** and no longer scheduled. **A release that touches
the API takes a dump first**: `make deploy-prod` / `make deploy-api-prod` run the export
before the deploy CLI and deploy nothing when it fails (`SKIP_BACKUP=1` overrides), and
the *Deploy Production* workflow **depends on the Backups workflow** — its first job calls
`backup.yml` (`workflow_call`, `secrets: inherit`, the `backups` environment's credentials)
for that label and the deploy job `needs` it. A failed health check, export or drill fails that label's job; staging is never
backed up and nothing writes to a remote database. **Restore is manual** — Time Travel,
dump restore and R2 copy-back are tier-3 commands a human runs from
`docs/operations/backup-restore.md`; no target or script wraps them. The off-account copy
is the operator's disk: `make backup-pull-prod LABEL=x` (`scripts/backup/pull.mjs`) reads
the **backup bucket only** with the read-only token, resumably, into
`.arenaquest/backups/<label>-production/` and writes the ledger the status line reads, and
`make backup-restore-local LABEL=x` (`scripts/backup/restore-local.mjs`) replays that pull
on the local D1 replica + local bucket after re-verifying the SHA-256 and confirming —
refusing `-e staging`, `-e production` and any production- or staging-named `--persist-to`
before any write.

**AI admin assistant (`aq-mcp`, RFC 0025 §2).** `scripts/mcp/aq-mcp.mjs` is a local stdio MCP
server for Claude Code — `claude mcp add aq-<label>-<env> -- node /abs/path/scripts/mcp/aq-mcp.mjs
--label <label> -e <staging|production>` — that authors **drafts only** through the public API as
a dedicated `content_creator` (`AQ_ADMIN_EMAIL` / `AQ_ADMIN_PASSWORD` from the environment, never
argv, never a tool argument, never logged; `AQ_API_BASE_URL` loopback-only). Seven tools in
`scripts/mcp/tools/authoring.mjs`: `list_topics`, `read_topic`, `topic_comments` (comments only —
never notes or submissions), `create_topic_draft`, `update_topic_draft`, `upload_media` (local
path → shared preflight → `.mov` converted through `scripts/lib/convert.mjs`, a missing `ffmpeg`
reported with its install command → `presign → PUT → finalize` via `scripts/lib/api-client.mjs`)
and `review_link`. No input schema has a `status` field and no body ever carries one; update and
upload **read the topic first and refuse** anything that is not a `draft` before any write call
(a refusal is a normal result with `refused: true`); creates are serialised (`sort_order` is a
non-transactional `MAX`). Reads carry `readOnlyHint: true`, writes `destructiveHint: false`.
**Stdout is the MCP channel — log to stderr only.** Every call appends one line, bodies redacted
to their byte length, to `.arenaquest/mcp-audit-<label>-<env>.jsonl` (`scripts/mcp/audit.mjs`).
Publishing stays an admin act in the backoffice: unpublish → edit → republish. Tests:
`node --test 'scripts/mcp/**/*.test.mjs'` (client, fs and converter stubbed; one stdio
`listTools` round-trip against a non-listening loopback URL). See `docs/onboarding.md`.

**Bulk media import (folder tree → topics):**
```bash
make import-media-staging SOURCE=./content DRY_RUN=1        # preview a local tree
make import-media-staging DRIVE_FOLDER=<id|url> LIMIT=5     # import from Google Drive
make import-media-prod    DRIVE_FOLDER=<id|url>             # production (confirms)
```
Both forward to `scripts/content/import-media.mjs`, which mirrors a folder tree
into the topic hierarchy and uploads its media through the **public API** — the
same `presign → PUT → finalize` lifecycle the backoffice uses, so no new write
path into a deployed environment exists. A directory becomes a topic (created as
`draft`); a file becomes media on the topic of its containing directory. Files
sitting at the source root need `--root-topic <uuid>`. Pass exactly one source:
`SOURCE=` for a local folder or `DRIVE_FOLDER=` for Google Drive.

**`README.md` drives the topic itself.** A `README.md` inside a folder is never
media: its markdown becomes that topic's `content` (the API sanitises it with
`sanitizeMarkdown`), and an optional fenced block declares overrides:

````
```arenaquest
{ "order": 9, "status": "draft", "estimatedMinutes": 90, "title": "9th Kyu",
  "tags": ["Soco", "Kihon"] }
```
````

A fence is used rather than `---` front-matter because a Google Doc exported to
markdown turns a lone `---` into a horizontal rule; a missing or malformed block
is a warning, never a failure. `order` is applied after creation through
`POST /v1/admin/topics/{id}/move`, since `CreateTopicSchema` does not accept an
order — that is what fixes a tree whose folder names sort against their real
sequence. On a re-run a reused topic is `PATCH`ed only when its README actually
drifted, and a sibling group already in place is not moved, so a no-op re-run
performs no writes at all.

`tags` is a list of tag *names*, sent by name on create: the API slugifies each,
reuses an existing tag with the same slug (keeping its first spelling) and creates
the rest. `"tags": []` clears the topic's tags, while omitting the key leaves them
untouched. A name with no usable characters (nothing survives slugifying) is dropped
with a warning, and a `tags` that is not an array of strings is ignored with a
warning. On a re-run drift is compared as **slug sets**, so re-casing or
re-accenting a name is not drift and an unchanged tree still performs no writes.

**Google Drive source.** `scripts/content/drive-source.mjs` lists a folder
recursively (following `nextPageToken`, covering Shared Drives), downloads
binaries with `alt=media`, and exports a `README.md` stored as a *Google Doc*
via `files/{id}/export?mimeType=text/markdown`. Auth is an OAuth refresh token
read from `AQ_GDRIVE_CLIENT_ID` / `AQ_GDRIVE_CLIENT_SECRET` /
`AQ_GDRIVE_REFRESH_TOKEN`; mint it once with
`node scripts/content/drive-source.mjs --login` (loopback PKCE consent against a
"Desktop app" client with the Drive API enabled and scope `drive.readonly`). That
command serves the callback for a local browser *and* accepts the callback URL
pasted back into the prompt, so it works on a headless box; `--port <n>` pins the
loopback port for `ssh -L` forwarding.
Note that a Drive dry run *does* need that read-only token in order to list —
it still writes nothing and touches no ArenaQuest credential.

The run is idempotent and resumable: topics reconcile on `(parentId, title)`
against `GET /v1/admin/topics`, and files are tracked in a JSONL ledger
(`.arenaquest/import-<label>-<env>.jsonl`, gitignored) so a re-run skips what is
already `ready` and recovers whatever was interrupted — including deleting the
stale `pending` row when a presigned URL expired before its PUT landed. The
ledger keys on the file's relative path locally and on its **Drive file id**
remotely (a Drive file can be renamed or moved), and detects a changed file
through one `revision` token: size+mtime locally, `md5Checksum` on Drive. Topic
creation is deliberately **sequential**: `D1TopicNodeRepository.create` derives
`sort_order` from a non-transactional `SELECT MAX(sort_order)`, so concurrent
siblings would collide. Uploads run concurrently (`--concurrency`, default 3).

Preflight validates every file against the API's own limits *before the first
write* (`video/mp4` ≤ 100 MB, `application/pdf` ≤ 25 MB, images ≤ 5 MB — see
`packages/shared/domain/media/limits.ts`, the source of truth since M20 Task 01;
`admin-media.controller.ts`, the event flyer path and this importer all read that
one table) and aborts with a per-file report; `--skip-invalid` imports the rest
instead.
Credentials are read from `AQ_ADMIN_EMAIL` / `AQ_ADMIN_PASSWORD` in the
environment only, never argv, and the account needs role `admin` or
`content_creator`. `AQ_API_BASE_URL` overrides the target for local development
but is rejected unless it points at loopback.

**Migrating Drive links to media markers (one-off):**
```bash
make migrate-drive-links-staging LABEL=budo DRY_RUN=1 REPORT=.arenaquest/drive-report.json
make migrate-drive-links-prod    LABEL=budo            # confirms; CONFIRM=1 bypasses
make migrate-drive-links-staging LABEL=budo ROLLBACK=.arenaquest/drive-migration-snapshot-<...>.json
```
Both forward to `scripts/content/migrate-drive-links.mjs`, which replaces `drive.google.com`
links in topic Markdown with `[<label>](media:<mediaId>)` through the public admin API only
(`GET /v1/admin/topics`, `…/{id}/media`, `PATCH` with `{ content }` alone); it never contacts
Google Drive. A label matches only the `ready` media of the *same topic*, by normalised stem
(case, diacritics, hyphens/spaces and extension folded; a `.docx` label also matches a `.pdf`).
Unmatched and ambiguous links are left intact and reported. A re-run writes nothing. A live run
writes `.arenaquest/drive-migration-snapshot-<label>-<env>-<ts>.json` before the first `PATCH`;
`--rollback` restores each topic whose content still differs from `previousContent`. Credentials
come from `AQ_ADMIN_EMAIL` / `AQ_ADMIN_PASSWORD` only.

**Rescuing what the import skipped (`.mov` → `.mp4`, `.docx` → `.pdf`):**
```bash
make convert-skipped REPORT=.arenaquest/skipped-budo-production.jsonl \
     SOURCE=./content ONLY=mov DRY_RUN=1
```
`scripts/media/convert-skipped.mjs` closes the loop on the skipped report. It
locates each entry inside a reference folder **by file name + extension** —
matching on the full `relPath` first, then on the bare name, so a flat download
folder works as well as a mirror — and converts it into a format the API
accepts. Matching normalises to NFC and lower case, because the report comes
from Drive in NFC while macOS stores `Chūdan`/`Jō` decomposed; without it every
accented name would miss. A name that appears twice with no path match is
reported as ambiguous rather than guessed.

When both exact tiers miss, a third **relaxed** tier retries against a
transliterated form: diacritics folded, Unicode dashes and quotes mapped to
ASCII, whitespace runs squeezed. A folder that reached the local disk through a
backup or a Windows share routinely arrives ASCII-fied — `Chūdan` as `Chudan`,
`Ro Ryu – Taki` as `Ro Ryu - Taki` — and the bytes are still the same recording.
A relaxed hit is marked `[relaxed: <path>]` in the printed plan and **never**
resolves a collision; `--strict-match` turns the tier off. The converted file
keeps the *report's* spelling, so the media name matches the topic tree rather
than the backup.

`.mov` is **remuxed** (`-c copy`) when it already holds H.264/AAC and
transcoded otherwise (H.264 · `yuv420p` · AAC · `+faststart`); if the result
misses the 100 MB limit, a bounded ladder retries at a higher CRF and then at
720p. `.docx` goes through LibreOffice headless with a per-job
`-env:UserInstallation`, without which concurrent runs sharing a profile exit
cleanly having written nothing. A missing `ffmpeg` or `soffice` is *detected and
reported with its install command*, never installed. `--only mov` narrows a run
to one bottleneck.

**Every run prints the files it matched — grouped by target topic — and waits
for confirmation** before converting anything (`--yes` / `CONFIRM=1` bypasses;
no TTY without one aborts). A mismatched `--source` produces a plausible list of
the *wrong* files, and noticing that after two hours of transcoding costs the
whole run. Output mirrors the report's tree under `--out`, conversions land on a
`.part` file renamed into place, and a JSONL ledger makes a re-run skip what is
already done.

**Two reports come out of a run, and together they account for every line of the
input.** The manifest (below) says what can be imported now;
`.arenaquest/unresolved-<name>.jsonl` says what is still owed and why — one row
per entry that did not become a converted file, keyed by `state`: `not-found`,
`ambiguous` (with its `candidates`), `no-converter`, `unsafe-path`, and
`over-limit` for a file that converted but still exceeds the API. Each row keeps
its `topicId`, so it is a valid input for a narrower re-run once the cause is
fixed. The counts are reported separately in the summary because they have
different fixes: `not-found` points at the wrong `--source`, `ambiguous` at a
`--source` that does not mirror the tree.

**The converter's manifest is an importer input.** Alongside the ledger it
writes `.arenaquest/converted-<name>.jsonl`, one row per converted file carrying
the `topicId` its *original* was headed for:

```bash
node scripts/content/import-media.mjs --label budo -e production \
     --source .arenaquest/converted/budo-production \
     --manifest .arenaquest/converted-budo-production.jsonl
```

With `--manifest`, the importer skips the tree walk entirely: no topic is
created, updated or reordered, and no README is read — every row already names
an existing topic. It resolves each `relPath` under `--source` and uploads it
through the same `presign → PUT → finalize` lifecycle, with the same ledger,
resume and retry behaviour. `--manifest` requires `--source` and excludes
`--drive-folder` and `--root-topic` (a root topic could only contradict the
rows). Type and size are re-checked against the bytes **on disk** through
`validateMediaFile`, the single preflight both plan builders share — a manifest
is another route to the upload, not a way around a limit.

**Demo seed (RFC 0021):**
```bash
make db-seed-demo-local LABEL=budo          # local replica (DRY_RUN=1: SQL + plan only)
make db-seed-demo-staging LABEL=budo        # remote staging (prompts; CONFIRM=1 skips)
node scripts/demo/ci-check.mjs                                  # the CI check, offline
```
Both targets forward to `scripts/demo/seed-demo.mjs` (`LABEL` defaults to
`arenaquest`); the dataset is `scripts/demo/dataset/base.json` plus an optional
`config/labels/<label>/demo.json`. **There is no production variant**: the CLI
refuses `-e production` (and any production-named D1/bucket) before writing
anything, and the production deploy guard rejects a database holding a
`*.demo.invalid` account. The demo accounts' password is `AQ_DEMO_PASSWORD` from the
environment, or — when unset on a TTY — asked for (hidden, twice, ≥ 8 chars); never a flag.
The run is idempotent (deterministic ids; a re-run changes no row count). The
local bucket is written in-process through wrangler's `getPlatformProxy`
(`--persist-to <dir>` retargets a local run, D1 and R2 alike). Labels share
group names and tag slugs, so one local replica holds one label's demo.
The CI job *Demo seed check* (`.github/workflows/ci.yml`, Node 22 for wrangler)
applies every migration to a throwaway D1, seeds each label twice and asserts
RFC 0021's counts, the media objects' SHA-256, the student XP/badges and
`user_xp` = ledger — offline, with media from `scripts/demo/fixtures/` and a
generated password — so a migration that breaks the demo fails its PR.

**Recovering staging (disposable staging, RFC 0021 §4):**
```bash
make db-reset-staging LABEL=budo     # asks for the demo password if AQ_DEMO_PASSWORD is unset; prompts (types the DB name); CONFIRM=1 skips, DRY_RUN=1 plans only
```
`scripts/db/reset-remote.mjs` runs, in a fixed order: a D1 Time Travel bookmark
(the printed `wrangler d1 time-travel restore <db> --bookmark=… --env <label>-staging`
undoes the reset; no bookmark → nothing is dropped) → drop every table/view except
`sqlite_*`/`_cf_*`, `d1_migrations` included, with `PRAGMA defer_foreign_keys = on`
→ `d1 migrations apply --remote` from the checkout → the demo seed CLI with `--yes`.
The D1 is emptied in place (same `database_id`); the bucket is not emptied. It
refuses `-e production`, `-e local` and any production-named D1/bucket through the
seed's own `resolveTarget`, before any wrangler call; there is no `-prod` target.

**Previewing a candidate (RFC 0021 §1):**
```bash
make deploy-preview-staging LABEL=budo CANDIDATE=m21 [DRY_RUN=1]   # API Workers Preview + Pages branch on staging data
make preview-delete-staging LABEL=budo CANDIDATE=m21              # remove both after the merge
```
Both forward to `deploy.mjs --label <l> -e staging --preview <name> [--delete]`
(`CANDIDATE` empty → `m<N>` from `feature/m<N>/candidate`; name `[a-z0-9-]{1,20}`;
`-e production` refused). Plan: guard → `check-migrations` against `origin/main` →
D1 Time Travel bookmark → migrate the staging D1 → `wrangler preview --json --secrets-file`
(URL from `preview.urls[0]`, parsed in one helper, `parsePreviewUrl`; the file carries a
per-deploy generated `JWT_SECRET` plus any `AQ_PREVIEW_<NAME>` from the shell — a preview
deployment gets no secret from the staging Worker *nor* the Preview base config, so the
preflight skips the Worker's secrets for a preview) → web build with that
`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL=https://<name>.<pagesProject>.pages.dev`,
`NEXT_PUBLIC_PREVIEW_NAME`/`_SHA` → `pages deploy --branch <name>` → report (both URLs,
bookmark, restore command). The live staging Worker and the Pages production branch are
never touched, and the web preview origin must pass the staging `ALLOWED_ORIGINS`
(`originAllowed`, the API's matching) or the CLI refuses. `--scope web` needs `--api-url`.
`.github/workflows/preview-candidate.yml` runs the same CLI on `workflow_dispatch`
only (`label`: one or `all`), writing the URLs to the job summary. See
`docs/onboarding.md` → "Previewing a candidate".

**Payments (RFC 0026).** No Make target wraps a payment operation — enabling a provider,
rotating a secret, refunding and the production go-live are tier-3 steps a human runs from
`docs/operations/payments.md` (provider-specific steps — which application, where each credential
is in the panel, sandbox testing — in `docs/operations/payments-mercadopago.md`). Every environment is `PAYMENTS_PROVIDERS = none` except **budo
staging** (`mercadopago:pix+card`, sandbox credentials). The order is **secrets first, list
second**: `bash scripts/create-secrets.sh PAYMENTS_MERCADOPAGO_SECRET_KEY --env <label>[-staging]`
and `…_WEBHOOK_SECRET` (hidden prompt), then `make infra-check-<staging|production> LABEL=x` —
which reads the **committed** `wrangler.jsonc`, lists both secrets of every bound provider and
prints `Declared, not verified: PAYMENTS_KEY_MODE = …` — then the deploy. The deploy CLI's
preflight resolves from the label profile and does **not** see the provider list, so it neither
gates a deploy on those secrets nor ships them to a preview (`AQ_PREVIEW_PAYMENTS_*` is ignored;
`previews.vars` carries no list, so a preview runs with payments off).

Renamed targets (`db-migrations-dev` → `db-migrate-local`, `db-seed-dev` →
`db-seed-local`, `create-db` → `create-db-prod`, ...) still work as deprecated
aliases that print a pointer. Use the new names.

## Architecture

Pnpm workspaces + Turborepo monorepo with three packages:

### `packages/shared`
Cloud-agnostic foundation. Key areas:
- **`ports/`** — TypeScript interfaces (adapter contracts) for auth, database (`IUserRepository`, `IRefreshTokenRepository`, `ITopicNodeRepository`, `ITagRepository`, `IMediaRepository`), rate limiting, and storage. The API implements these; swapping implementations (e.g. JWT → Auth0, D1 → Postgres, R2 → S3) only requires a new adapter without touching business logic.
- **`types/entities.ts`** — Canonical entity schema organized in namespaces: `Entities.Config` (enums), `Entities.Identity` (User, Profile, UserGroup, Enrollments), `Entities.Content` (TopicNode hierarchy, Media, Tag), `Entities.Engagement` (Task, TaskStage), `Entities.Progress` (TopicProgress, TaskProgress). All apps import types from here.
- **`utils/sanitize-markdown.ts`** — Shared Markdown sanitiser used before persisting topic content.
- **`domain/time/`** — Shared time helpers used across apps.
- **`domain/media/limits.ts`** — The allowed-type/size table. **The single source of truth** for media limits: `admin-media.controller.ts`, the event flyer path and `scripts/content/import-media.mjs` all read it, so a limit is changed in exactly one place.
- **`domain/contact/whatsapp.ts`** — `normalizeWhatsapp`, shared so the API rejects at write time exactly the numbers the web would refuse to render.

### `apps/api`
Cloudflare Workers serverless backend (Hono). Patterns to follow:
- **Adapter pattern** — adapters are instantiated per-request inside `buildApp(env)` in `src/index.ts` (Workers have no shared memory between requests, so never put adapter instances in module scope). Implementations live under `src/adapters/{auth,db,rate-limit,storage}/`.
- **Routes vs controllers** — `src/routes/*` only handle HTTP concerns (parsing, auth guards, response shaping). All business logic lives in `src/controllers/*` and returns a `ControllerResult<T>` (`{ ok: true, data } | { ok: false, status, error, meta? }`) defined in `src/core/result.ts`. Use the `@ValidateBody(schema)` method decorator together with the `@Body()` parameter decorator (`src/core/decorators.ts`) to centralise Zod validation; on failure they short-circuit with a `400 BadRequest` `ControllerResult`.
- **Auth** — `JwtAuthAdapter` implements `IAuthAdapter` using Web Crypto API. **PBKDF2 uses 100,000 iterations** (Cloudflare limit). Refresh tokens are persisted hashed via `D1RefreshTokenRepository`.
- **Storage** — `R2StorageAdapter` exposes a presigned-upload lifecycle backed by R2 over the S3-compatible API; `D1MediaRepository` tracks media records and their topic associations.
- **Bindings** — `JWT_SECRET` (secret — the HMAC-SHA256 key for HS256 access tokens; auto-generated per label *and* per environment by the label provisioner, never shared across tenants), `DB` (D1), `RATE_LIMIT_KV` (KV), `R2` (bucket binding), `R2_S3_ENDPOINT`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE`, `R2_ACCESS_KEY_ID` (secret), `R2_SECRET_ACCESS_KEY` (secret), `ALLOWED_ORIGINS` (CORS), `COOKIE_SAMESITE` (security policy), `PAYMENTS_PROVIDERS` and `PAYMENTS_KEY_MODE` (vars, every `env.*` block), `PAYMENTS_<PROVIDER>_SECRET_KEY` and `PAYMENTS_<PROVIDER>_WEBHOOK_SECRET` (secrets, only on a Worker that binds that provider — see *Payment gateway* below).
  - **`ALLOWED_ORIGINS`** — comma-separated list of allowed request origins. Three forms are supported by the `OriginPolicy` core module (`src/core/cors/`):
    1. **Exact** — `https://arenaquest-web.pages.dev` — only that literal origin is accepted.
    2. **Wildcard subdomain** — `https://*.arenaquest-web-staging.pages.dev` — any single-label subdomain of that host (e.g. PR preview deployments). Patterns with multiple wildcard labels are not supported.
    3. **Full wildcard** — `*` — echoes back the actual request `Origin` header (required because browsers block `Access-Control-Allow-Origin: *` on credentialed requests). **For local development only — never set this in staging or production.**
  - Production is locked to exact origins; do not introduce wildcards without a security review (see `docs/product/backlog/cors/`). Staging includes the PR-preview wildcard (`https://*.arenaquest-web-staging.pages.dev`). Local development uses `ALLOWED_ORIGINS=http://localhost:3000` (or `*`) in `.dev.vars` — see `.dev.vars.example`.
- **User Management** — Includes admin lockout guards to prevent deleting the last active admin or self-lockout.
- **Topic publish gate** — Publishing a topic is admin-only: `POST`/`PATCH /v1/admin/topics` with `status: 'published'` is gated by `middleware/publish-gate.ts` (the events gate, shared); content creators write drafts and may archive (RFC 0025 §2).
- **Events board (the only anonymous *data* surface; the payment webhook below is the second anonymous route, and it only rejects or acknowledges)** — `GET /v1/events`, `/{slug}` and `/{slug}/flyer` answer **without a token** and answer *more* when one is present. They are mounted at `/v1/events`, deliberately **not** under `routes/public/` — that directory means "non-admin, authenticated" and reusing it would blur a security boundary. `middleware/optional-auth.ts` is the one middleware that does not reject: an invalid token degrades to anonymous instead of `401`. Audience (`public` · `members` · `restricted`) is resolved server-side in `D1EventRepository`, whose anonymous listing is a **separate statement** with a literal `audience = 'public'` filter rather than the authenticated query with a null user. Out-of-audience detail reads return **404, not 403**, so the open surface is not an enumeration oracle. "Past" is a computed predicate (`COALESCE(ends_at, starts_at + 1 day) < now`), never a column. Anonymous routes carry an IP-keyed `KvRateLimiter` (60 rpm).
- **Student notes** — `topic_notes` (migration 0028) holds **one note per student per topic** (`UNIQUE (topic_node_id, author_id)`), Markdown sanitised on write, hard-deleted by its author. A note is **private among students only**: no student route reads another student's private note, and `GET /v1/topics/{id}/notes` gives a student only `shared` rows through a statement with a literal `visibility = 'shared'` filter, so no cursor can widen it. `admin` and `content_creator` read every note, private included, **read-only** — no route lets staff edit or delete someone else's note — and `tutor` sees exactly what a student sees. Student-facing routes use the **catalog's** gate (published, not archived, in the effective access set) and answer `404` on any miss, unlike comments' `403`; `DELETE …/notes/me` alone skips the gate, so a note on a lost topic can still be deleted. Moderation is **force-unshare**: `POST /v1/admin/notes/{id}/unshare` makes the note private and flags it, sticky until `DELETE /v1/admin/notes/{id}/moderation`, both callable by either staff role; the admin notes router is mounted **before** `/users` in `routes/admin/index.ts`, because the `/users/*` ADMIN-only middleware would otherwise 403 a content creator on `/users/{userId}/notes`. Concurrency is an integer **`revision`**: an author write is one conditional statement on `baseRevision` — `UPDATE … WHERE revision = ?`, or `INSERT … ON CONFLICT DO NOTHING` for `baseRevision: 0` — decided by `meta.changes` (a force-unshare also bumps it, so an open editor goes stale; clearing moderation does not), and a miss is `409 NOTE_STALE` with the stored note (or `null`) as `current` at the **top level** of the body; sharing a moderated note is `409 NOTE_MODERATED`. Listings are the API's first **cursor-paginated** ones: `routes/_shared/cursor.ts` encodes an opaque `base64url(sortKey|id)` keyset cursor and a malformed one is `400 InvalidCursor`.
- **Student submissions** — `topic_submissions` (migration 0030) holds a student's demonstration files (one file + title + description per row, many per topic), in **its own table and under the `submissions/{authorId}/` key prefix — never `media`, never `topics/`**, so no course-media reader can surface a student upload. Four vars in every `env.*` block of `wrangler.jsonc` tune it per label and environment: `SUBMISSIONS_PER_TOPIC_MAX` (10), `SUBMISSIONS_STORAGE_PER_STUDENT_BYTES` (1 GiB), `SUBMISSIONS_VIDEO_MAX_BYTES` (250 MB) and `SUBMISSIONS_SHARING_ENABLED` (`true`); an absent var takes its default (`packages/shared/domain/submissions/limits.ts`), a present-but-invalid one makes every submission route `500 SUBMISSION_CONFIG_INVALID` (`src/core/submissions/config.ts`) — never a silent fallback. Upload is `presign → PUT → finalize`; the quota (per-topic count, per-student bytes, pending rows included, removed excluded) is checked in the **same SQL statement** as the insert (`409 SUBMISSION_QUOTA`), presign is rate-limited per user (`rl:submissions:`, 30/h), and **finalize** marks a row `ready` only when the stored object's length (and its type, when the storage reports one) matches and its first 32 bytes carry the file signature (`readHead`); otherwise object and row are deleted (`422 UPLOAD_MISMATCH`). Access follows the catalog gate with `404` on any miss, like notes; staff (`admin`, `content_creator`) read everything but get `403` on presign and on someone else's PATCH/DELETE, and an author's `DELETE` skips the topic gate so a submission on a lost topic can still be removed. **Move** (`POST /v1/me/submissions/move`, ≤ 10 ids, author-only) is metadata-only — the key has no topic id, so the object is untouched — quota-checked on the target per item, resets visibility to `private` and keeps the moderation flag. Staff force-unshare (`/v1/admin/submissions/{id}/unshare`, cleared by `DELETE …/moderation`); `admin` alone removes, which deletes the object and leaves a **tombstone** (`status = 'removed'`, `storage_key = NULL`, description cleared) visible only to its author and staff and outside every quota. The daily `scheduled()` run (next to billing) sweeps `pending` rows older than 24 h with their objects, in batches of 100, logging only counts (`src/jobs/sweep-pending-submissions.ts`). Signed GET URLs (TTL 1 h) are served with `Cache-Control: private, no-store`.
- **Missions (RFC 0022)** — a mission is an ordered list of **1–20 typed requirements** (`mission_requirements`, migration 0031, which also adds `mode` `parallel | sequential` and `enrollment_mode` `auto | open | assigned` to `missions` plus the enrollment, step-progress, `mission_evidence` and two audience tables). The five kinds — `submissions_on_topic`, `topic_visited`, `video_watched` (target topic), `manual_check` (no target), `event_participation` (target event) — and their **strict** Zod params (an unknown key is a `400`, never stripped) live in `packages/shared/domain/missions/requirements.ts`, the one table the API, the web editor and the demo seed read. Evidence counts only inside the mission's window and the step's interval: a step opens at `max(start_at, counts_from)`, or — in a `sequential` mission — at the previous step's `completed_at`, and is bounded by `min(end_at, now)`; a step's `completed_at` is the instant of its target-th qualifying item, not the evaluation clock, and every comparison wraps both sides in `datetime()`. Enrollment: `auto` enrolls only non-staff users who can access **every** topic target (no `admin`/`content_creator`, and a gated-out student never sees the mission); `open` is *Join* / *Leave* (`self` only, a rejoin keeps the first `counts_from`); `assigned` covers audience users and groups and shows everyone else a **teaser** (`locked: { reason: 'assigned', groups }`, no steps). Implicit enrollments are written by a hook or the daily run, never by a read. `runMissionHook` (`src/core/missions/hook.ts`) runs **after** the originating write at 13 handlers — submission finalize, PATCH (description/visibility), author delete, move (target topic plus the user's enrolled submission topics), staff unshare/clear/remove, every successful topic visit, video watched, charge void/adjustment/payment/reversal — best-effort: it never throws, never changes the response and logs ids only. The daily `scheduled()` run (after the submission sweep, in its own `finally`, `src/jobs/reconcile-missions.ts`) reconciles active requirements missions that started and ended ≤ 48 h ago — set-based enrollment materialisation and evidence backfill, then completions with `completed_by = 'reconcile'` — and `POST /v1/admin/missions/{id}/reconcile` (admin) runs it for one mission; it closes, **never reopens**, and still writes completions and partial counts per row (batching is backlog `refactoring/13`). Rewards are **write-once** through `xp_events` keys (`mission_step_reward:<reqId>:v1`, `mission_reward:<missionId>:v1`, the badge via `awardBadge` + `badge_award` when active); a delete or a Leave takes nothing back, while an incomplete step's count may go down. A step closed by a hook or a manual check records streak activity; one closed by the daily run does not. Role boundary: `GET /v1/admin/missions*` (list, detail, participants) answers `admin` and `content_creator`; every write carries its own `requireRole(ADMIN)` and rules freeze at `start_at` (`409 MISSION_STARTED`, values compared, so an unchanged resubmit passes). Student routes (`GET /v1/me/missions`, `/v1/me/missions/{id}`, `…/join`, `…/leave`, `…/requirements/{reqId}/check`) answer `404` on any miss, redact targets the caller cannot see (a topic as `accessible: false` with no id or title, an event with no slug, title or start) and send `Cache-Control: private, no-store` on the per-mission routes. Missions with `predicate_kind <> 'requirements'` are **legacy**: they stay on the M7 loop in `quest-evaluator.ts` until they end, and none can be created.
- **Payment gateway (RFC 0026)** — a *collector*: it never gates access. A confirmed provider payment is a row on the existing ledger (`payments` / `event_charge_payments`) with `method = 'gateway'`, `external_reference = '<provider>:<id>'` (partial unique index per rail, migration 0034) and `recorded_by = 'system:payment-gateway'` — a `users` row with status `system` that cannot log in and that `D1UserRepository` hides from every user route. `gateway_checkouts` (one `open` row per receivable) and `gateway_events` (webhook de-duplication) hold no money. **Configuration:** `PAYMENTS_PROVIDERS` is `none` or a list of `provider:method+method` entries (`mercadopago:pix+card`; `mercadopago:` = retired, still bound) parsed per request by `src/core/payments/config.ts`; a list that breaks a rule, a bound provider missing either secret, or a `PAYMENTS_KEY_MODE` that is not `test`/`live` is **never a silent `none`**: the payment routes answer `500 PAYMENTS_CONFIG_INVALID`, statements answer `payOptions: []` and the reconcile run records a failed row every hour. **`PAYMENTS_KEY_MODE` is a declaration, not a check** — no code infers a mode from a key (a Mercado Pago test user's credentials look like live ones); it is reported by the reconcile run (`keyMode`, `keyModeLive`) and by `infra-check`. **Secret contract:** the two provider secrets are read for *presence only*, never written by provisioning, never logged, and no provider response body, payer detail or key reaches a log line, an error message, `failure_detail` or `gateway_events.error` (only an error class name does). One adapter exists, `MercadoPagoGatewayAdapter` (`src/adapters/payment/`, Checkout Pro), registered in `PRODUCTION_GATEWAY_FACTORIES` (`src/core/payments/gateway-registry.ts`); the stub adapter lives under `test/` and cannot be bound on a deployed Worker. **Webhook — the second anonymous surface:** `POST /v1/webhooks/payments/{provider}` is mounted beside `/events`, not under `routes/public/`; it has no role, it has a signature. Order: IP rate limit (`rl:webhooks:`, 120/min, fails open) → `413` over 64 KiB → unknown provider `404` → invalid configuration `500` → unbound provider `404` → raw body verified (`401`, nothing written) → event recorded → the payment is **read back from the provider** and the fetched state decides (`200 { outcome: applied | duplicate | ignored | orphan | mismatch }`, `503 PAYMENTS_EVENT_FAILED` so the provider redelivers). A delivery is a trigger, never a fact. Each checkout sends its own `notification_url`, built from the origin of the API request that created it (never for loopback). **Checkout:** `POST /v1/me/billing/checkouts` (strict body, full open balance, 24 h, 10 new per hour per student, the open one handed back) and the admin on-behalf twins under `/v1/admin/billing/{invoices|charges}/{id}/checkouts`; `404` on any ownership miss. **Refund:** `POST /v1/admin/billing/payments/{id}/reverse` (and `/charge-payments/…`) on a `method = 'gateway'` row asks the provider first and writes the reversal only when it accepts — `409 PAYMENTS_REFUND_REFUSED`, `503 PAYMENTS_PROVIDER_BUSY` (retryable, nothing written) and `503 PAYMENTS_REFUND_UNRECORDED` (money returned, row not written yet: the same request completes it). **The hourly job:** `triggers.crons` holds two expressions, `0 6 * * *` (daily jobs) and `17 * * * *` (`reconcile_payments`); `scheduled()` dispatches on `controller.cron` through `scheduledPlan` in `src/jobs/reconcile-payments.ts` — the constants live there because **`src/index.ts` must never export a non-handler value** (workerd refuses the module and the Vitest pool does not catch it). A run asks the provider about at most 25 due checkouts (one call each) and retries at most 10 unsettled events; on `none` it records nothing, and it fails only on an invalid configuration or on checkouts whose provider is no longer bound (retire with `provider:` before unbinding). `POST /v1/admin/billing/payments/reconcile` runs it by hand (a failed run is still `200`); `GET …/payments/exceptions` and `POST …/payments/exceptions/dismiss` back the *Payment exceptions* tab. All of it is `admin` only. The four billing reminders gain one English pay line linking to `${WEB_BASE_URL}/billing` while a provider offers a method for the receivable's currency. Operations: `docs/operations/payments.md`.
- **Tests** — Vitest with `@cloudflare/vitest-pool-workers`. Config: `vitest.config.mts`.

### `apps/web`
Next.js 15 + React 19 frontend deployed to Cloudflare Pages via `@cloudflare/next-on-pages`. App router layout under `src/app/` is split into `(auth)` (login), `(protected)` (admin backoffice, catalog, dashboard) and `(public)` (the events board and detail pages, readable with no account) groups. The `(public)` pages are **server-rendered** — a client-side fetch would hand a crawler an empty shell — and ship the SEO baseline with them (`robots.ts`, `sitemap.ts`). Admin tooling includes the topic-tree manager, the media uploader and the events backoffice; the participant catalog renders sanitised Markdown alongside dedicated media viewers. API clients live in `src/lib/*-api.ts`. Uses `NEXT_PUBLIC_API_URL` for environment-specific backend targeting and **`NEXT_PUBLIC_SITE_URL` for its own public origin** — the latter is baked into `sitemap.xml`, `robots.txt`'s `Sitemap:` line, `og:url` and the canonical tags, defaults to `http://localhost:3000`, and is derived per environment from the label profile's `webOrigin` by the deploy CLI, so a real deploy never publishes a sitemap pointing at loopback.

## Key Conventions

- **Commit style** — Conventional Commits (`feature:`, `hotfix:`, etc.). See CONTRIBUTING.md.
- **Branch strategy** — `main` is the trunk and the only long-lived branch (a merge deploys staging; production is released by hand); every branch is cut from `main` and returns through a reviewed PR. There is no `develop`.
- **One git worktree per feature** — the root checkout stays on `main`, clean, and is only used to open worktrees. A feature is opened with `make worktree-open` (`scripts/git/worktree.mjs`) under `.worktrees/` (gitignored), named after its candidate (`feature/m<N>/candidate` → `.worktrees/m<N>-candidate`), and every branch hop, commit and merge for it happens inside that worktree. Run `make setup` in a new worktree (deps, env files and local D1 are per worktree). Planning is a separate, earlier worktree and PR: the RFC → milestone/backlog/epic → task files chain is written in `.worktrees/rfc-<NNNN>-<slug>` (branch `docs/rfc-<NNNN>-<slug>`) and merged into `main` before the feature worktree is opened. A worktree stays on disk through review and is removed only after its PR is merged into `main`, by `make worktree-sweep` — run automatically by the Claude Code `SessionStart` hook in `.claude/settings.json` (needs `gh auth login`). The sweep only touches worktrees carrying the marker `worktree-open` writes, and skips a dirty one or one with commits the PR lacks. Never touch a worktree you did not open — others may belong to another process. See CONTRIBUTING.md, `write-rfc` and the `developer` skill.
- **Package manager** — pnpm with frozen lockfile.
- **TypeScript** — strict mode. Shared types live in `packages/shared`.
- **No external auth deps** — Auth is intentionally implemented with Web Crypto API only. Do not introduce `jsonwebtoken`, `bcrypt`, or similar.
- **Internationalization (i18n)** — Build-time dictionary system in `apps/web`.
  - No hardcoded user-facing strings in `src/{app,components,hooks}/**`. Verified by `check-i18n-coverage.js` script.
  - Server Components: import `dict` from `@web/i18n`.
  - Client Components: use the `useDict()` hook from `@web/context/dict-context`.
  - Dictionaries: `dict-en.ts` and `dict-pt.ts` must maintain identical keys.
  - Build: set `NEXT_PUBLIC_LANGUAGE=en` to build/run in English; defaults to `pt`. No runtime switcher UI is implemented.

## Deferred product decisions

Decisions the product owner parked on purpose. Raise them when the related area is next touched; do not resolve them silently.

- **Topic page header content** (deferred 2026-12-03, RFC 0028) — the stat tiles, the progress bar that is always 0 % on a leaf topic and the badges strip repeated on every topic page were left unchanged by RFC 0028. What to keep, move or remove is to be discussed in a separate RFC.
- **Video thumbnails in the topic playlist** (deferred 2026-12-03, RFC 0028) — the playlist ships with numbered tiles. Real first frames are recognised as important but were kept out of that deliverable; RFC 0028 *Alternatives §7* holds the design notes (capture at upload, a second stored object per video, its cleanup).
