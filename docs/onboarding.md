# Onboarding — Running ArenaQuest on a New Machine

Everything you need to go from a fresh clone to a working local stack.

**Local development needs no Cloudflare account.** The API runs against a local
D1 replica (SQLite on disk) and a local KV simulation, both provided by
`wrangler dev`. You only need Cloudflare credentials for media upload (R2),
Google sign-in, and anything targeting staging or production.

---

## 1. The 10-minute path

**Prerequisites:** Node ≥ 22 and pnpm ≥ 9 (`corepack enable` gives you pnpm).

```bash
git clone <repo-url> ArenaQuest
cd ArenaQuest

make setup      # installs deps, creates env files, migrates + seeds local D1
make dev        # web on :3000, API on :8787
```

Log in at <http://localhost:3000> with `admin@arenaquest.dev` / `Admin1234!`.

That is the whole happy path. If anything looks wrong at any point:

```bash
make doctor     # read-only diagnosis; tells you exactly which target to run
```

`make setup` is idempotent — re-run it whenever you are unsure. It never
overwrites a file you already have, and reports `kept` for each one it skips.

---

## 2. What `make setup` creates

None of these are committed; all are gitignored. This is why a fresh clone
cannot run until you create them.

| File | Created from | What it is |
|---|---|---|
| `apps/api/.dev.vars` | `.dev.vars.example` | Worker secrets and vars for `wrangler dev` |
| `apps/web/.env.local` | `.env.example` | `NEXT_PUBLIC_API_URL` and white-label build vars |
| `.envs.test` | `.envs.test.example` | Test accounts used by the `qa` skill and the E2E suite (local only, never committed) |
| `apps/api/.wrangler/state/v3/d1` | migrations | The local D1 (SQLite) replica |

On first creation only, `setup` replaces the template's placeholder
`JWT_SECRET` with 32 random bytes. On a re-run it leaves your `.dev.vars`
completely untouched.

### Optional credentials — not configured by setup

The stack runs without all of these. Fill them in `apps/api/.dev.vars` only
when you need the corresponding feature:

| Feature | Needs |
|---|---|
| Media upload | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (Cloudflare dashboard) |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — see [google-oauth-setup.md](./google-oauth-setup.md) |
| Activation emails | `MAIL_DRIVER=console` writes the link to the Wrangler stdout — no SMTP needed |
| Online payments (sandbox) | `PAYMENTS_PROVIDERS`, `PAYMENTS_KEY_MODE` and the two `PAYMENTS_MERCADOPAGO_*` secrets — see [operations/payments.md](./operations/payments.md#local-recipe-with-the-sandbox). Off (`none`) by default |
| Staging / production targets | `pnpm --filter api exec wrangler login` |

---

## 3. Seed accounts

Created by `make db-seed-local`, which `setup` runs for you. The seed is
idempotent — running it twice produces no duplicates.

| Role | Email | Password |
|---|---|---|
| Admin | `admin@arenaquest.dev` | `Admin1234!` |
| Student | `student@arenaquest.dev` | `Student1234!` |
| Professor | `professor@arenaquest.dev` | `Professor1234!` |

> **Local only.** These accounts must never reach staging or production. The
> deploy targets run `apps/api/scripts/check-no-dev-seed.ts` against the target
> database first and abort if any dev-seed account (matched by id or password
> hash, derived at run time from `apps/api/migrations/seed/*.sql`) is found there.

To create a *real* admin (on any environment, including remote), use the
interactive `make bootstrap-admin` instead — but see Known Issues below first.

### Demo seed (RFC 0021)

A richer, label-aware dataset for demos and release-candidate previews: 6 demo
users (admin, creator, tutor, three students), a 21-topic tree (3 roots × 3
levels) with 27 `ready` media, a group, two enrollments and gamification state
(student-1 at 350 XP, student-2 at 950, student-3 at 0).

```bash
make db-seed-demo-local LABEL=budo                 # the local replica (default LABEL=arenaquest); asks for the password
export AQ_DEMO_PASSWORD='…'                        # … or set it up front (CI / scripts); never a flag
make db-seed-demo-local LABEL=budo DRY_RUN=1       # write .arenaquest/demo-budo-local.sql + print the plan only
make db-seed-demo-staging LABEL=budo               # remote staging D1 — asks you to type its name
make db-seed-demo-staging LABEL=budo CONFIRM=1     # … without the prompt (CI / scripts)
node scripts/demo/ci-check.mjs                     # what CI runs (below)
```

- **No production.** There is no `db-seed-demo-prod`; `seed-demo.mjs` refuses
  `-e production` and any staging block naming a production D1 or bucket before
  it writes anything, and the production deploy guard rejects a database holding
  a demo account (`demo.<user>@<label>.demo.invalid`). Staging tolerates them.
- **Password.** Every demo account shares one password: `AQ_DEMO_PASSWORD` when
  exported, otherwise asked for on the terminal (hidden, typed twice, at least 8
  characters). With neither — no variable and no TTY, as in CI — a real run
  refuses before writing anything; a dry run needs no password.
- **Idempotent.** Ids are deterministic per label; a re-run changes no row
  count, uploads nothing and rotates the password hash to the current
  password.
- **Dataset.** `scripts/demo/dataset/base.json`, optionally overridden per label
  by `config/labels/<label>/demo.json`. Media are three public-domain files
  pinned by SHA-256, cached in `.arenaquest/demo-media/` after the first
  download (behind a proxy, set `NODE_USE_ENV_PROXY=1`). The local bucket is
  written in-process through wrangler's `getPlatformProxy`, so a converged local
  re-run takes seconds.
- **One label per local replica.** Labels share demo group names and tag slugs,
  so seeding a second label into the same local replica fails on a `UNIQUE`
  constraint; `make db-reset-local` before switching labels.
- **CI.** The *Demo seed check* job runs `scripts/demo/ci-check.mjs`: it applies
  every migration to a fresh throwaway D1, seeds each label twice (each label in
  its own copy of the store), and asserts the RFC counts, that every media object
  exists with its pinned SHA-256, the student XP and badges, `user_xp` = the
  `xp_events` ledger, and that the second run changed no row count. Media come
  from `scripts/demo/fixtures/` and any network request fails the check; the
  password is generated inside the script. It needs Node ≥ 22 (wrangler's floor).
  A migration that breaks the demo therefore fails the PR that adds it.

### Recovering staging (RFC 0021 §4)

Staging is disposable: when a candidate left it in a state nobody wants (an
abandoned migration, test rows, a half-applied schema), wipe it and reload the
demo instead of repairing it by hand.

```bash
# the seed step's password: AQ_DEMO_PASSWORD, or asked for before anything runs
make db-reset-staging LABEL=budo DRY_RUN=1         # print the plan — no wrangler call, no credentials
make db-reset-staging LABEL=budo                   # asks you to type the database name (budo-db-staging)
make db-reset-staging LABEL=budo CONFIRM=1         # … without the prompt (CI / scripts)
```

`scripts/db/reset-remote.mjs --label <l> -e staging` runs four steps, in this
order, each only if the previous one succeeded:

1. **Bookmark.** `wrangler d1 time-travel info <db> --json` records the current
   Time Travel bookmark and prints the exact undo command. If no bookmark can be
   read, the reset aborts before dropping anything.
2. **Drop.** Every table and view in `sqlite_master` except `sqlite_*` and
   `_cf_*` — `d1_migrations` included — is dropped in one batch that starts
   with `PRAGMA defer_foreign_keys = on` (D1 does not allow turning foreign keys
   off). A migration applied on staging but absent from your checkout is
   therefore forgotten along with its tables.
3. **Migrate.** `wrangler d1 migrations apply <db> --remote` from the current
   checkout.
4. **Seed.** `seed-demo.mjs --label <l> -e staging --yes` (the demo seed's own CLI).

The database is emptied **in place**, so its `database_id` never changes and
neither the label profile nor `wrangler.jsonc` needs an edit. The bucket is
**not** emptied: the demo re-uses its own objects, and anything else left there
becomes an orphan for the RFC 0018 storage audit.

**Undoing a reset.** Run the command the reset printed (it is also repeated in
the error if a later step fails), from the repo root:

```bash
pnpm --filter api exec wrangler d1 time-travel restore budo-db-staging \
     --bookmark=<bookmark> --env budo-staging
```

Time Travel keeps 30 days of history, so the bookmark is good for that long.

There is **no production variant and no flag that skips the refusals**: the
script rejects `-e production`, `-e local` (use `make db-reset-local`) and any
staging block naming a production D1 or bucket — the same target resolution the
demo seed uses — before any wrangler call.

---

## 4. The naming rule

This is the one thing worth internalising. Run `make help` and you will see it
in the header:

> **An unsuffixed target is always local. A target that touches a deployed
> environment names that environment in its own name.**

```bash
make dev                  # local
make test                 # local
make db-migrate-local     # local D1 replica

make db-migrate-staging   # REMOTE staging database
make deploy-staging       # staging

make db-migrate-prod      # REMOTE production database — asks you to confirm
make deploy-prod          # production — asks you to confirm
```

Three corollaries:

1. **`-api`, `-web` and `-shared` are scope, not environment.** `make lint-api`
   lints `apps/api`; it has nothing to do with where anything is deployed.
2. **There is no implicit production.** Every `-prod` target requires you to
   type `production` at a prompt. `CONFIRM=1` bypasses it for scripted use.
3. **`make deploy`, `make deploy-api` and `make deploy-web` no longer exist.**
   They used to mean production, silently. They now fail with a message
   pointing at `-staging` / `-prod`.

Before adding a migration, run `make check-migrations` (local, read-only; set
`BASE=<ref>` to compare with something other than `origin/main`): migrations on
`main` are frozen and new ones must be additive unless they carry a
`-- @contract: <reason>` header — see *Migrations: expand now, contract later* in
`CONTRIBUTING.md`.

### Renamed targets

The old names still work and print a pointer to the new one. They will be
removed eventually — prefer the new names in new code and docs.

| Old | New |
|---|---|
| `db-migrations-dev` | `db-migrate-local` |
| `db-seed-dev` | `db-seed-local` |
| `db-migrations-staging` | `db-migrate-staging` |
| `db-migrations-prod` | `db-migrate-prod` |
| `list-kv` | `list-kv-prod` |
| `create-db`, `create-db-staging`, `create-db-prod` | `set-new-label LABEL=<label>` |
| `create-kv`, `create-kv-staging`, `create-kv-prod` | `set-new-label LABEL=<label>` |
| `r2-cors-dev` | *(removed — it named a bucket that exists in no config)* |

The `create-*` targets are *superseded*, not renamed: they print a pointer and exit
non-zero rather than forwarding, because the replacement is label-scoped and needs a
`LABEL`. `create-kv-*` in particular was actively wrong — it created a namespace
titled `RATE_LIMIT_KV`, the binding name every tenant shares, which collides across
labels. The provisioner uses `<label>-rate-limit-<env>`.

### The deploy CLI (single code path)

The `make deploy-*` targets are thin wrappers — every release, local or in CI,
goes through one script: `scripts/cloudflare/deploy.mjs`. It resolves a label
profile from `config/labels/<label>.jsonc`, runs the fail-closed preflight and
the no-dev-seed guard, and then applies the D1 migrations, deploys the Worker
and builds + deploys the Pages project — baking the `NEXT_PUBLIC_BRAND_*` vars
from the resolved profile.

```bash
node scripts/cloudflare/deploy.mjs --label <label> -e <staging|production> \
     [--scope api|web|all] [--yes] [--dry-run]
```

- `--label` (required) — the profile in `config/labels/<label>.jsonc`
  (`arenaquest` is the stock brand the Makefile defaults to).
- `-e` / `--env` — `staging` (→ wrangler env `<label>-staging`) or `production`
  (→ wrangler env `<label>`).
- `--scope` — `api`, `web`, or `all` (default). `api` runs migrate + Worker
  deploy; `web` runs the brand-parametrised build + Pages deploy.
- `--dry-run` — print the exact commands (guard + steps) and execute nothing.
  Needs no credential and no confirmation — safe to run anywhere.
- `--yes` — skip the production confirmation prompt (same as `CONFIRM=1`);
  used by CI.

**Manual, CI-independent release.** You do not need GitHub Actions to ship.
With a `wrangler login` session (or `CF_API_TOKEN` set), running the CLI
directly performs a full production release — the same code path CI uses:

```bash
node scripts/cloudflare/deploy.mjs --label arenaquest -e production --scope all
# → guard → confirm (type the label) → migrate → deploy worker → build + deploy web
```

**Credential contract.** The Cloudflare credential is resolved by context and
never prompted for:

- **Locally** — an existing `wrangler login` OAuth session is used.
- **In CI** — set `CF_API_TOKEN` (and `CF_ACCOUNT_ID`) in the GitHub
  environment; the CLI exports them to the wrangler spawns. App runtime secrets
  (JWT_SECRET, R2_*, …) are never read — they persist on the Worker across
  deploys.

The staging workflow uses the same path: after a green CI on `main`,
`deploy-staging.yml` runs `deploy.mjs --label arenaquest -e staging --yes --scope all`,
guard included. `arenaquest` is the reference label for staging and previews; another
label's staging is deployed by dispatching that workflow with its `label` input.
Production is never deployed on a push: `deploy-production.yml` is manual, one label
per run.

Adding a brand is one entry in the `label` options of the deploy and preview
workflows plus a new `config/labels/<label>.jsonc` — no copied job stanza and no new
deploy config store.

**Staging sends no real e-mail.** Every label's staging profile uses `mail.driver: "console"`
(RFC 0021 §2.5): activation, password-reset and notification mails are written to the Worker log
instead of an inbox. Read them — and their links — with
`pnpm --filter api exec wrangler tail --env <label>-staging`. Production keeps `resend`.

### Previewing a candidate (RFC 0021 §1)

A candidate branch is tried on real URLs **as a preview of staging**, before it
merges: the API as a Workers Preview of the label's staging Worker, the web as a
Pages branch deployment of the staging Pages project. Both run on the label's
staging D1, KV and R2; the live staging Worker and the Pages production branch
are never touched.

```bash
make deploy-preview-staging LABEL=budo CANDIDATE=m21 DRY_RUN=1   # print the plan — no credentials
make deploy-preview-staging LABEL=budo CANDIDATE=m21             # deploy it
make deploy-preview-staging LABEL=budo                           # on feature/m21/candidate: CANDIDATE defaults to m21
make preview-delete-staging LABEL=budo CANDIDATE=m21             # after the candidate merges
# ≡ node scripts/cloudflare/deploy.mjs --label budo -e staging --preview m21 [--scope api|web|all] [--dry-run]
```

The run, in order (each step only if the previous one succeeded):

1. **Guard** (staging mode) — no dev-seed accounts in the staging D1.
2. **Migration lint** — `scripts/db/check-migrations.mjs --base origin/main`
   (fetch `main` first). A destructive migration without `-- @contract:` stops
   here, before anything touches the shared staging D1.
3. **Bookmark** — `wrangler d1 time-travel info <db> --json`; the restore
   command is printed right away and again in the report.
4. **Migrate** the staging D1 from the checkout.
5. **API preview** — `wrangler preview --env <label>-staging --name <name> --json
   --secrets-file <tmp>`; the Preview URL (`preview.urls[0]`) is captured from
   the JSON. The secrets file (0600, deleted as soon as wrangler exits) holds a
   `JWT_SECRET` generated for this deployment plus any `AQ_PREVIEW_<NAME>` you
   exported (see below).
6. **Web build** with `NEXT_PUBLIC_API_URL` = that URL,
   `NEXT_PUBLIC_SITE_URL=https://<name>.<pagesProject>.pages.dev`,
   `NEXT_PUBLIC_PREVIEW_NAME=<name>` and `NEXT_PUBLIC_PREVIEW_SHA=<short sha>`.
7. **Pages branch** — `wrangler pages deploy … --branch <name>`.
8. **Report** — web URL, API URL, bookmark and restore command.

Rules the CLI enforces before any step runs: `--preview` only with `-e staging`;
the name matches `[a-z0-9-]{1,20}`; and the web preview origin
`https://<name>.<pagesProject>.pages.dev` must be admitted by the staging
`ALLOWED_ORIGINS` (true when the staging `webOrigin` is the Pages host) — a label
on a custom staging domain is refused rather than shipped with a broken CORS.
`--scope web` rebuilds only the web and needs `--api-url <API preview URL>`
(`API_URL=` in Make). A preview has its own `JWT_SECRET`, regenerated on every
deploy, so log in again on each preview (and after each redeploy); activation and
reset links still point at the staging web.

**Preview secrets.** A Workers Preview deployment holds only the bindings uploaded
with it — none of the staging Worker's secrets and, as of wrangler 4.144, none of
the *Preview base config*'s either (verified live: a base config holding all four
secrets produced a deployment with zero). That is why the CLI ships the secrets
with every `wrangler preview`, and why the preflight does not check the staging
Worker's secrets for a preview. Email/password login needs nothing but the
generated `JWT_SECRET`. The external ones are optional and taken from your shell:

```bash
AQ_PREVIEW_R2_ACCESS_KEY_ID=… AQ_PREVIEW_R2_SECRET_ACCESS_KEY=… \
  make deploy-preview-staging LABEL=budo      # media presign on the preview
```

Unset, the run warns and the preview still boots: without the R2 keys only presigned
media uploads/downloads fail (the S3 client is built on first use), without
`AQ_PREVIEW_GOOGLE_CLIENT_SECRET` only Google sign-in is off.

**Cleanup.** `--preview <name> --delete` runs `wrangler preview delete` and then
deletes every *preview* deployment of that Pages branch (listed with
`wrangler pages deployment list --json`, deleted with `--force`).

**CI.** `.github/workflows/preview-candidate.yml` is `workflow_dispatch` only:
run it from the candidate branch with `label` (one label or `all`) and an
optional `candidate`; each leg runs the same CLI and writes both URLs and the
bookmark to the job summary (`--summary-file "$GITHUB_STEP_SUMMARY"`).

### Payments (RFC 0026)

Online payments are **off by default**: every environment is `PAYMENTS_PROVIDERS = none`
except **budo staging**, which binds Mercado Pago on sandbox credentials
(`mercadopago:pix+card`). With `none` there is no *Pay* button, the checkout routes and the
webhook answer `404`, and the hourly reconcile run records nothing — a fresh clone needs no
payment credential.

Everything an operator does with payments is in the runbook,
[`docs/operations/payments.md`](./operations/payments.md): enabling, retiring and rolling back
a provider, rotating secrets, the exceptions tab, refunds, disputes, the reconcile run, the
staging walk and the production go-live checklist. The four facts worth knowing before opening
it:

- **Two vars, two secrets.** `PAYMENTS_PROVIDERS` and `PAYMENTS_KEY_MODE` live in
  `apps/api/wrangler.jsonc` → `env.<label>[-staging].vars`; each bound provider needs
  `PAYMENTS_<PROVIDER>_SECRET_KEY` and `PAYMENTS_<PROVIDER>_WEBHOOK_SECRET` on the Worker, set
  with `bash scripts/create-secrets.sh <NAME> --env <label>[-staging]` (the value is typed at a
  hidden prompt). **Secrets first, list second:** a deployed list whose secrets are missing
  makes every payment route answer `500 PAYMENTS_CONFIG_INVALID`.
- **`make infra-check-<staging|production> LABEL=<label>` before a deploy.** It lists the
  secrets a committed list needs. The deploy CLI's preflight does not know about the provider
  list and will not stop the deploy.
- **`PAYMENTS_KEY_MODE` (`test` | `live`) is a declaration.** Nothing can tell a sandbox key
  from a live one — a Mercado Pago test user's credentials look exactly like production ones.
  Putting the right key in the right environment is the operator's check, in the runbook.
- **Previews run with payments off.** The preview vars carry no provider list, and the deploy
  CLI cannot ship the provider secrets to a preview yet (`AQ_PREVIEW_PAYMENTS_*` is ignored) —
  see the runbook's *Previews* section.

Locally, migration `0034` was edited in place before it reached `main`: run
`make db-reset-local` once on a replica created from an earlier build of this milestone.

### Bringing up a new tenant

Deploy assumes the tenant already exists. Creating it is the provisioner's job:
`scripts/cloudflare/provision-label.mjs`, wrapped by `make set-new-label`.

```bash
make label-new LABEL=acme                       # 1. write the profile skeleton
$EDITOR config/labels/acme.jsonc                # 2. fill the two anchors + brand block
make set-new-label LABEL=acme DRY_RUN=1         # 3. preview — no credential needed
make set-new-label LABEL=acme                   # 4. provision staging
make label-check LABEL=acme ENV=staging         # 5. what is still missing
```

Step 2 means `apiHost`, `webOrigin`, `worker`, `pagesProject`, the `d1`/`kv`/`r2`
names and the `brand` block. Leave the `id` fields as `<fill …>` — the provisioner
creates the resources and writes the real identifiers back into the profile, then
regenerates the label's `env.<label>` block in `apps/api/wrangler.jsonc`.

What one run does, in order:

| Step | What it creates |
|---|---|
| `d1` / `kv` / `r2` | The data plane. KV is titled `<label>-rate-limit-<env>`, never the shared binding name. |
| `subdomain` | Resolves the account's workers.dev subdomain and substitutes the `<acct>` placeholder in `apiHost`. |
| `profile` | Writes the resolved ids back and regenerates the wrangler env block. **Must precede every `--env` command** — wrangler resolves the target Worker name from that block. |
| `cors` | Applies R2 bucket CORS derived from `webOrigin`, so it cannot drift from the Worker's `ALLOWED_ORIGINS`. |
| `pages` | The Cloudflare Pages project. |
| `secrets` | Generates and sets `JWT_SECRET`. **Runs before the deploy** — `wrangler secret put` creates a draft Worker and deploys never delete secrets, so the first real deploy boots with a valid signing key. |
| `worker` | A real deploy, by spawning the deploy CLI (`--scope api`), which brings the guard, the preflight and `migrate`-before-`deploy` with it. |
| `domain` | Only with `WITH_DOMAIN=1`. Attaches the `apiHost` custom domain when its zone is already active; otherwise warns and keeps the workers.dev host. |

Flags: `PRODUCTION=1` (staging then production, behind the confirmation),
`CONFIRM=1` (bypass that prompt), `WITH_DOMAIN=1`, `DRY_RUN=1`, and
`ONLY=cors|secrets|worker|domain` for a targeted repair. An `ONLY` run targets a
single environment — `PRODUCTION=1` there means production *instead of* staging, so
`make r2-cors-prod` cannot quietly rewrite staging.

Re-running is a no-op: existing resources are detected, and an existing
`JWT_SECRET` is never overwritten.

**Provisioning secret contract.** This is where provisioning differs from deploy —
deploy never touches secrets at all, provisioning touches exactly one:

- `JWT_SECRET` is **generated** here (32 random bytes) per label *and* per
  environment, and handed to wrangler over stdin. A shared value would mean an
  access token minted for one tenant verifies on another, so `<label>` and
  `<label>-staging` each get their own. It is set only when absent; if the secret
  list cannot be read, the step *skips* rather than risk overwriting a good key.
- `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `GOOGLE_CLIENT_SECRET` and
  `RESEND_API_KEY` are only **detected by name** and reported with the exact
  `scripts/create-secrets.sh` command. Provisioning never writes them.
- No secret value ever reaches argv, disk or a log line.

**Still manual, and reported as follow-ups:** creating the Google OAuth client and
registering its redirect URI (`https://<apiHost>/auth/google/callback` — re-register
it whenever `apiHost` changes, or login fails *silently*), setting
`GOOGLE_CLIENT_ID` in the env block's `vars`, verifying the Resend sender domain,
adding and delegating the DNS zone, and attaching the Pages custom domain for
`webOrigin` (a separate API from Worker routes).

### Bulk-importing content

Seeding the first full catalogue by hand means driving the media uploader once
per file. `scripts/content/import-media.mjs` (wrapped by `make
import-media-staging` / `make import-media-prod`) does the same thing from a
folder tree — local or Google Drive — through the same public API the backoffice
calls.

```bash
export AQ_ADMIN_EMAIL=admin@arenaquest.app
read -rs AQ_ADMIN_PASSWORD; export AQ_ADMIN_PASSWORD   # never on the command line

make import-media-staging SOURCE=./content DRY_RUN=1   # preview, no credential read
make import-media-staging SOURCE=./content             # import into staging
make import-media-prod    SOURCE=./content LIMIT=5     # smoke-test production first
make import-media-prod    SOURCE=./content             # then the rest
```

Pass `DRIVE_FOLDER=<id|url>` instead of `SOURCE=` to read straight from Google
Drive (setup below) — exactly one of the two.

The mapping is positional, so the folder tree *is* the topic tree:

```
content/
  01 - Fundamentos/          -> topic "Fundamentos"      (draft)
    01 - Introducao.mp4      -> media on "Fundamentos"
    02_Postura.mp4           -> media on "Fundamentos"
    01-basico/               -> topic "basico" under "Fundamentos"
      tecnica-inicial.mp4    -> media on "basico"
  02 - Defesa/               -> topic "Defesa"           (draft)
```

A `NN -` / `NN_` / `NN.` prefix sets the order and is stripped from the title; a
punctuation separator is required, so "2024 Retrospectiva" keeps its number.
Topics are created as **drafts** — nothing reaches students until you publish
them from the backoffice.

Things worth knowing before a production run:

- **Preflight is local and total.** Every file is checked against the API's own
  limits (`video/mp4` ≤ 100 MB, `application/pdf` ≤ 25 MB, images ≤ 5 MB) before
  the first write, and the run aborts with a per-file report rather than failing
  on a 422 halfway through. `--skip-invalid` imports everything else instead.
  `.mov`, `.mkv` and `.webm` are **not** accepted by the API — convert first.
- **Re-running is safe and is the recovery path.** Topics reconcile on
  `(parentId, title)`, and files are tracked in `.arenaquest/import-<label>-<env>.jsonl`.
  A killed run resumes: finished files are skipped, a file whose bytes reached R2
  only needs its `finalize`, and one whose presigned URL expired has its stale
  `pending` row deleted before being redone. Delete the ledger only if you want
  the whole tree re-uploaded.
- **`--limit N` is the production smoke test.** Import a handful, check the
  backoffice, then re-run without it — the ledger continues instead of
  duplicating. Note that `--limit` bounds *files*; every topic is still created
  on the first run, so ordering is correct from the start.
- **Credentials come from the environment only.** `AQ_ADMIN_EMAIL` /
  `AQ_ADMIN_PASSWORD`, never argv, on an account holding `admin` or
  `content_creator` in *that* environment. Access tokens live 15 minutes; the
  script re-logins on its own, and the login rate limiter only counts failures.
- **Local testing.** `AQ_API_BASE_URL` retargets the importer at `make dev-api`,
  and is rejected unless it points at loopback — an ambient variable must never
  be able to redirect a staging or production import.

#### `README.md` describes the topic

A `README.md` inside a folder is never uploaded as media. Its markdown becomes
that topic's body, and an optional fenced block declares overrides:

````markdown
```arenaquest
{ "order": 9, "status": "draft", "estimatedMinutes": 90, "title": "9th Kyu" }
```

# 9th Kyu

Instructions the students will read…
````

Every field is optional and a malformed block is a warning, not a failure — the
prose still imports. A fenced block is used rather than `---` front-matter
because a Google Doc exported to markdown turns a lone `---` into a rule.

`order` is what fixes a tree whose folder names sort against their real
sequence — `9th Kyu` … `1st Kyu` → `Shodan` is ascending skill but descending
alphabet. It is applied after creation via `POST /v1/admin/topics/{id}/move`,
because the create endpoint does not accept an order.

Re-runs keep Drive as the source of truth without churning: a reused topic is
`PATCH`ed only when its README actually changed, and a sibling group already in
the declared order is not moved. A no-op re-run therefore performs no writes.

#### Reading from Google Drive

One-time setup, then it is just another source:

1. In the Google Cloud console, **enable the Google Drive API** and create an
   OAuth client of type **Desktop app**.
2. Export its id and secret, then mint a refresh token:

```bash
export AQ_GDRIVE_CLIENT_ID=...apps.googleusercontent.com
export AQ_GDRIVE_CLIENT_SECRET=...
node scripts/content/drive-source.mjs --login
```

   It prints a consent URL and waits. **Where your browser runs decides how the
   code comes back:**

   - *Browser on the same machine* — open the URL, approve, and the loopback
     callback is caught automatically. Nothing else to do.
   - *Browser elsewhere (the usual case over SSH)* — the redirect to
     `http://127.0.0.1:<port>/callback` lands on **your laptop's** loopback and
     shows a connection error. That is expected: the address bar still holds
     `?code=…`. Copy the whole URL and paste it into the prompt.
   - *Or forward the port* and let the automatic path work:

     ```bash
     ssh -L 5555:localhost:5555 you@server
     node scripts/content/drive-source.mjs --login --port 5555
     ```

   Either way it prints the refresh token **once**. Store it in your password
   manager; it is never written to disk and the importer never logs it.

   Google retired the out-of-band (`urn:ietf:wg:oauth:2.0:oob`) flow in 2022, so
   pasting the callback URL is the supported way to complete consent on a
   machine with no browser.

3. `export AQ_GDRIVE_REFRESH_TOKEN=...`, then run the import with
   `DRIVE_FOLDER=`.

The scope requested is `drive.readonly` — the importer can never modify your
Drive. Shared Drives are covered (`supportsAllDrives`), listing follows
pagination to the end, and a `README.md` stored as a *Google Doc* (which is what
Drive creates when you upload or author one) is fetched through the markdown
export endpoint rather than a raw download.

Two things behave differently from a local import:

- **A Drive dry run needs the Drive token**, because listing the folder is an
  authenticated call. It still writes nothing and never reads an ArenaQuest
  credential. A local dry run remains completely credential-free.
- **The ledger keys on the Drive file id**, not a path, so renaming or moving a
  file in Drive does not cause a re-upload. A changed file is detected by
  `md5Checksum`.

Native Google files that are *not* the README (a `.docx` exam, a Sheet) cannot
be uploaded as media and are reported with the fix: export them to PDF in Drive
first.

One known cosmetic gap, unrelated to the importer: the per-topic media counters
in the backoffice read 0 after an import, because `fetchMediaCount` in
`apps/api/src/adapters/db/d1-topic-node-repository.ts` buckets on `'video'` /
`'pdf'` while the column stores full MIME strings (`'video/mp4'`). The media
itself is correct.

### The AI admin assistant (aq-mcp)

`scripts/mcp/aq-mcp.mjs` is a **local MCP server** (RFC 0025) with two planes:
the **authoring** tools (Plane A) let Claude Code author **draft** topics and
upload local media through the public API, and the **ops** tools (Plane B, RFC
§5) answer "is the system healthy?", "was a backup made?" and "what do I do if
not?" in three tiers. It runs over stdio on the machine where Claude Code runs,
one registration per label and environment, and talks to the API as a dedicated
`content_creator` account through the same client the bulk importer uses
(`scripts/lib/api-client.mjs`). **Claude Code is the only supported client**
(RFC 0025, Resolved Decision 7).

**Install (any machine with the repo):**

```bash
git clone <repo> ArenaQuest && cd ArenaQuest
pnpm install --frozen-lockfile
# A dedicated content_creator account for the assistant (create it in the backoffice).
# Put its credentials in a .env you never commit, then export them in the shell
# that starts Claude Code:
export AQ_ADMIN_EMAIL=assistant@example.com
export AQ_ADMIN_PASSWORD='…'
# Optional: a READ-ONLY Cloudflare token for the tier-1 ops tools (see below).
export AQ_CF_READ_TOKEN='…'
claude mcp add aq-budo-prod -- node /abs/path/ArenaQuest/scripts/mcp/aq-mcp.mjs --label budo -e production
claude mcp add aq-budo-staging -- node /abs/path/ArenaQuest/scripts/mcp/aq-mcp.mjs --label budo -e staging
```

Credentials come from the environment **only** — never argv, never a tool
argument, never a log line. The server reads exactly four variables —
`AQ_ADMIN_EMAIL`, `AQ_ADMIN_PASSWORD`, `AQ_API_BASE_URL`, `AQ_CF_READ_TOKEN` —
and nothing else (a test wraps its environment in a `Proxy` and asserts the
access list): `CF_API_TOKEN`, `CLOUDFLARE_API_TOKEN` and the `R2_*` pair are
never read and never inherited by a child process. The target comes from
`config/labels/<label>.jsonc`; `AQ_API_BASE_URL` overrides it only towards
loopback (`make dev-api`), like the importer. Login is lazy (first tool call),
so registering against an unreachable API still lists the tools.
`node scripts/mcp/aq-mcp.mjs --help` prints the usage.

**The seven authoring tools:**

| Tool | Does | Annotation |
|---|---|---|
| `list_topics(parentId?)` | Topics with status, order, media count and tag names; a parent's children or the whole flat list | read |
| `read_topic(id)` | Title, markdown, status, tags, estimated minutes, media list, children | read |
| `topic_comments(id, since?)` | Student comments (deleted ones dropped) — **never** notes or submissions; a draft/archived topic answers an empty list with a note | read |
| `create_topic_draft(parentId?, title, markdown, tags?, estimatedMinutes?)` | Creates the topic; no `status` input exists, the API defaults to `draft`; creates are serialised | write |
| `update_topic_draft(id, title?, markdown?, tags?, estimatedMinutes?)` | Edits a draft; refused when the stored topic is not a `draft` | write |
| `upload_media(topicId, path)` | Local file → type/size preflight → `.mov` converted to `.mp4` → `presign → PUT → finalize`; refused unless the topic is a draft | write |
| `review_link(topicId)` | The backoffice URL (`/admin/topics`) with the title and status — select the topic by title there | read |

Reads carry `readOnlyHint: true`, writes `destructiveHint: false`, so Claude Code
can auto-approve reads and prompt on writes. A **refusal** (not a draft, over the
limit, no `ffmpeg`) is a normal result with `refused: true` and a reason, not an
error — the model reads it and tells you what to do.

**The eight ops tools, in three tiers** (RFC 0025 §5). Tier 1 *diagnoses*:
read-only facts the assistant may gather freely. Tier 2 *acts reversibly*:
creates something, destroys nothing, and only after the operator confirms a
printed plan. Tier 3 is *destructive*: the tool returns the exact command and
the runbook section — **it executes nothing**; a human types the command.

| Tool | Tier | Does | Annotation |
|---|---|---|---|
| `system_health()` | 1 | `GET /v1/admin/ops/health`: D1/KV/R2 probes with latency, newest migration, last run of every job | read |
| `job_runs(job?, since?, limit?)` | 1 | `GET /v1/admin/ops/job-runs`: the scheduled-job ledger, newest first | read |
| `backup_status()` | 1 | `scripts/backup/status.mjs --json` for the label's **production** data — the same report as `make backup-status-prod`; red/amber is data, not an error | read |
| `time_travel_status()` | 1 | The `timeTravel` slice of that report (bookmark + window note); reuses a report younger than 30 s | read |
| `infra_status(env?)` | 1 | `provision-label.mjs --check --json`: which resources exist and which secrets are set, **by name only** | read |
| `backup_now(confirmationId?)` | 2 | Runs `scripts/backup/export-d1.mjs` for the label's production D1 (first call: the `--dry-run` plan + an id; second call: `--yes`) | action |
| `bookmark_now(confirmationId?)` | 2 | Records a D1 Time Travel bookmark (`wrangler d1 time-travel info`) of the server's environment and returns the restore command **as text** | action |
| `restore_instructions(scenario, bookmark?)` | 3 | The restore command and the `docs/operations/backup-restore.md` anchor for `minutes-ago` (Time Travel), `database-lost` (restore a dump) or `object-deleted` (R2 copy-back), filled for the label; spawns nothing | read |

Tier 1 and tier 3 carry `readOnlyHint: true`; tier 2 carries `readOnlyHint:
false, destructiveHint: false`. The tools **wrap** the existing scripts (they
spawn them with `--json` and parse the output) — no tool assembles a wrangler
command of its own except the bookmark read the deploy CLI already uses.

**Two-call confirmation (tier 2).** The first call, without an id, returns the
plan and a `confirmationId`: random, **single-use**, bound to the tool and its
arguments, valid for **5 minutes**. The second call, carrying the id, executes.
A reused, expired or foreign id (one issued for `bookmark_now` cannot confirm
`backup_now`) is a refusal with `refused: true` and no process is started; ask
for a fresh plan. Ids live in the server process's memory only. Every call,
refusals included, lands in the audit log.

**Credentials per tier.** `AQ_CF_READ_TOKEN` is the **only** Cloudflare
credential the server loads: a token with read-only scopes (D1 read, R2 read on
the backup bucket, Workers read — minted as described under *Minting
`AQ_CF_READ_TOKEN`* below).
Tier-1 children receive it as `CLOUDFLARE_API_TOKEN` through their environment
object only (never argv, never a log line, never a tool result), on top of a
small allowlist (`PATH`, `HOME`, `NODE_*`, `PNPM_*`, `XDG_*`, `TMPDIR`); when it
is unset nothing fails — the tier-1 scripts fall back to your `wrangler login`
session and the result says so in a `note`. Tier-2 children get the same
allowlist **without any token**, so a confirmed action runs on your own
`wrangler login`, in your own process. Tier 3 has no executor at all. A static
guard (`scripts/mcp/no-destructive.test.mjs`) fails the suite if any code path
under `scripts/mcp/` spawns `time-travel restore`, `d1 execute`, `deploy`,
`delete` or `secret put`.

**What it never does:** publish, archive, delete or move a topic or media;
change a status or a visibility; run SQL; write to D1 or R2 directly; read
private note bodies or submission files; **restore, reset or deploy** anything —
tier 3 only prints the command. Publishing a topic is an admin act in the
backoffice (the API refuses `status: 'published'` from a `content_creator`).
To edit a published topic: **unpublish it in the backoffice (back to `draft`),
let the assistant edit, publish again** (Resolved Decision 3).

**Audit.** Every call appends one line — timestamp, tool, arguments minus content
bodies (a body is recorded as its byte length), outcome, duration — to
`.arenaquest/mcp-audit-<label>-<env>.jsonl` under the repository root
(gitignored). Uploads keep their own resume ledger next to it
(`.arenaquest/mcp-upload-<label>-<env>.jsonl`), and `.mov` conversions land in
`.arenaquest/mcp-convert/<label>-<env>/`.

**`ffmpeg`.** A `.mov` is remuxed or transcoded through `scripts/lib/convert.mjs`
(the rescue CLI's ladder). A missing `ffmpeg` is *detected and reported with its
install command* in the refusal — never installed.

**Home lab.** The transport is stdio, so Claude Code and `aq-mcp` always share a
machine. The expected production console is the home-lab server with the repo
cloned and Claude Code started over `ssh`: only media that is *new* has to sit on
that machine's disk; everything already deployed is read through the API. A
notebook driving an `aq-mcp` on another host would need a remote transport
(RFC 0025, Alternative 1 — deferred). The same machine holds the off-account backup
copy: `make backup-pull-prod LABEL=<label>` downloads the latest dump and the mirrored
media into `.arenaquest/backups/<label>-production/` with the read-only token alone, and
`make backup-restore-local LABEL=<label>` replays that copy on the local replica (never
staging or production) — see `docs/operations/backup-restore.md` §5–§6.

---

---

#### Minting `AQ_CF_READ_TOKEN`

The tier-1 ops tools hand this token to their `wrangler` children as
`CLOUDFLARE_API_TOKEN` (`scripts/mcp/tools/ops.mjs`) for `whoami`, `d1 list`,
`d1 time-travel info`, `r2 bucket list`, `r2 object get` on the backup bucket,
`kv namespace list`, `pages project list`, `secret list` and `deployments list`.
Those are reads, so the token carries **read permissions only** — six rows,
nothing else:

1. Dashboard → **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Name it after the machine (`arenaquest-read-<machine>`), one token per
   machine, so a lost laptop revokes one token and nothing else.
3. **Permissions** — every row at the *Account* level:

   | Level | Scope | Permission |
   |---|---|---|
   | Account | D1 | Read |
   | Account | Workers R2 Storage | Read |
   | Account | Workers Scripts | Read |
   | Account | Workers KV Storage | Read |
   | Account | Cloudflare Pages | Read |
   | Account | Account Settings | Read |

   No `Edit`/`Write` row, no zone row, no user row. `Account Settings · Read`
   is what lets `wrangler whoami` resolve the account; without it every tier-1
   call stops at "no account found".
4. **Account Resources** → *Include* → the one Cloudflare account. **Zone
   Resources**: none.
5. **Client IP Address Filtering** and **TTL**: optional. If you set an end
   date, an expired token is a `note` in the tool result (tier 1 falls back
   to your `wrangler login`), not a failure.
6. *Continue to summary* → *Create Token* → copy it **once**. Store it in the
   same untracked `.env` as `AQ_ADMIN_EMAIL` / `AQ_ADMIN_PASSWORD` — never in
   the repo, never on a command line, never in a tool argument.

**Verify** (from the repository root, with the token exported in the shell):

```bash
export AQ_CF_READ_TOKEN='…'
CLOUDFLARE_API_TOKEN="$AQ_CF_READ_TOKEN" pnpm --filter api exec wrangler whoami    # prints the six read scopes
CLOUDFLARE_API_TOKEN="$AQ_CF_READ_TOKEN" pnpm --filter api exec wrangler d1 list   # lists the databases
```

A `SELECT` is **expected to succeed** with this token: Cloudflare's API
reference lists `D1 Read` among the accepted permissions of the query endpoint
(RFC 0025, Resolved Decision 5). What must **fail** is a write — and checking
that is the two-minute empirical confirmation that decision asks the operator
for. Use the **staging** D1 of the label (`config/labels/<label>.jsonc` →
`environments.staging.d1.id`; the account id is in `wrangler whoami`):

```bash
Q="https://api.cloudflare.com/client/v4/accounts/<account_id>/d1/database/<staging_database_id>/query"
curl -sS -X POST "$Q" -H "Authorization: Bearer $AQ_CF_READ_TOKEN" \
     -H "Content-Type: application/json" --data '{"sql":"SELECT 1"}'
# expected: HTTP 200, "success": true

curl -sS -X POST "$Q" -H "Authorization: Bearer $AQ_CF_READ_TOKEN" \
     -H "Content-Type: application/json" --data '{"sql":"DELETE FROM job_runs WHERE 0"}'
# expected: HTTP 403 / "success": false with an authorization error
```

`WHERE 0` matches no row, so the second call is a no-op even if it goes
through. If it **does** go through, the token is not read-only on the query
endpoint: revoke nothing, but record it — RFC 0025 Resolved Decision 5 flips
to "no" and the `query` tool follow-up is dropped. Either way, nothing under
`scripts/mcp/` runs `d1 execute` or the query endpoint today (the static
guard), so `AQ_CF_READ_TOKEN` is never used to run SQL by any tool.

## 5. Troubleshooting

Start with `make doctor`. It exits `0` when clean, `1` on a hard gap (the stack
will not run), and `2` when only optional items are outstanding — the same
exit-code contract as `make label-check`. Every failure prints the target that
fixes it.

**Not logged in to wrangler.** Expected, and never a hard gap. Local
development is fully offline. Only run `wrangler login` when you need
staging or production.

**Sticky 401 after ~15 minutes, often mid-form.** Check `COOKIE_SAMESITE=Lax`
in `apps/api/.dev.vars`. The default of `None` is issued as
`SameSite=None; Secure`, which browsers refuse to store over plain
`http://localhost` — the silent token refresh then fails once the 15-minute
access token expires. `make doctor` flags this.

**All requests 404 with a doubled path (`/v1/v1/...`).** `NEXT_PUBLIC_API_URL`
in `apps/web/.env.local` must be a bare origin. `api-client.ts` injects the
`/v1` prefix itself. `make doctor` flags this too.

**Local database is in a bad state.**

```bash
make db-reset-local     # deletes the replica, re-migrates, re-seeds
```

The reset removes the whole local Worker state, including version-sensitive KV,
R2, cache and workflow data, before recreating D1.

**Port 3000 or 8787 already taken.** `make doctor` reports it. Find the holder
with `lsof -i :8787`.

**CORS errors from the browser.** `ALLOWED_ORIGINS` in `.dev.vars` must include
`http://localhost:3000`. The `*` full-wildcard form works locally but must
never be set in staging or production — see `CLAUDE.md` for the full policy.

---

## 6. Known issues

Pre-existing problems found while writing this guide. They are documented
rather than fixed, so they do not block you unexpectedly.

1. **`make bootstrap-admin` is broken.** `scripts/bootstrap-first-admin.sh`
   calls `pnpm run --silent gen-hash` in `apps/api`, but no `gen-hash` script is
   defined in `apps/api/package.json` — `apps/api/scripts/gen-hash.ts` exists
   but is unreachable. The script dies with "gen-hash returned empty output".
   For local work, use the seed accounts instead.
2. **That same script hashes at 210 000 PBKDF2 iterations**, while the Workers
   runtime caps `deriveBits` at 100 000 (`jwt-auth-adapter.ts:47`) and every
   seeded hash uses `pbkdf2:100000:`. A bootstrapped admin may be unable to
   log in even once issue 1 is fixed.
3. **Two divergent dev seeds exist** —
   `apps/api/migrations/seed/0001_test_users.sql` (the one `db-seed-local` uses,
   and the one documented here) and `apps/api/scripts/dev/0004_seed_dev_users.sql`,
   which is referenced by nothing.
4. **`db-migrations-staging-local`** (staging schema against a local replica)
   has no identified caller. It is kept but omitted from `make help`.
5. **Older checkouts may leave incompatible workerd state behind.** If
   `make db-reset-local` deletes only `.wrangler/state/v3/d1` and the API fails
   with an internal-table error such as `_cf_ALARM`, remove
   `apps/api/.wrangler/state` once or update to a checkout with the full reset.

---

## See also

- [`CONTRIBUTING.md`](../CONTRIBUTING.md) — branch strategy, commit style, PR flow
- [`CLAUDE.md`](../CLAUDE.md) — architecture, conventions, CORS policy
- [`docs/google-oauth-setup.md`](./google-oauth-setup.md) — Google sign-in setup
- [`docs/operations/payments.md`](./operations/payments.md) — payments runbook (providers, secrets, refunds, reconcile, go-live)
- [`docs/operations/payments-mercadopago.md`](./operations/payments-mercadopago.md) — Mercado Pago: which application, where each credential is, sandbox testing, reading its answers
- [`docs/operations/backup-restore.md`](./operations/backup-restore.md) — backup and restore runbook
- `make help` — the authoritative command list
