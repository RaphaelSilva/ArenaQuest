# ==============================================================================
# ArenaQuest — Monorepo Makefile
# Stack: pnpm workspaces + Turborepo | apps/web (Next.js) | apps/api (Wrangler)
# ==============================================================================
#
# NAMING RULE — read this once and you never have to guess again:
#
#   * An unsuffixed target is ALWAYS local.        make dev · make test
#   * A target that touches a deployed environment
#     NAMES that environment in its own name.      make db-migrate-staging
#   * `-api` / `-web` / `-shared` are SCOPE,
#     not environment.                             make lint-api
#   * There is no implicit production. Every
#     `-prod` target asks you to type it out.      make deploy-prod
#
# Old names (db-migrations-dev, db-seed-dev, ...) still work but print a
# deprecation pointer. `deploy`, `deploy-api` and `deploy-web` deliberately do
# NOT: they used to mean production, and that is the trap this file removes.
#
# ==============================================================================

.DEFAULT_GOAL := help

.PHONY: help setup doctor install \
        dev dev-api dev-web dev-web-arenaquest dev-web-srd dev-web-budo \
        build build-api build-web \
        lint lint-api lint-web lint-shared \
        test test-api test-web test-scripts check-migrations convert-skipped \
        worktree-open worktree-sweep \
        db-migrate-local db-seed-local db-reset-local db-seed-demo-local \
        db-seed-demo-staging db-reset-staging \
        db-migrate-staging db-migrate-prod db-migrations-staging-local \
        bootstrap-admin cf-typegen \
        deploy deploy-api deploy-web \
        deploy-staging deploy-api-staging deploy-web-staging \
        deploy-preview-staging preview-delete-staging \
        deploy-prod deploy-api-prod deploy-web-prod \
        drive-login import-media-staging import-media-prod \
        migrate-drive-links-staging migrate-drive-links-prod \
        r2-cors-staging r2-cors-prod \
        create-db-staging create-db-prod create-kv-staging create-kv-prod \
        list-kv-staging list-kv-prod cf-info-staging cf-info-prod \
        secret-staging secret-prod create-google-oauth-secret \
        label-new label-scaffold label-check \
        set-new-label infra-check-staging infra-check-production \
        backup-d1-prod backup-r2-prod backup-status-prod backup-pull-prod backup-restore-local \
        clean clean-cache clean-all \
        confirm-prod guard-no-dev-seed-staging guard-no-dev-seed-prod \
        db-migrations-dev db-migrations-staging db-migrations-prod db-seed-dev \
        create-db create-kv list-kv r2-cors-dev

# ── Colours ────────────────────────────────────────────────────────────────────
CYAN   := \033[0;36m
GREEN  := \033[0;32m
YELLOW := \033[1;33m
RED    := \033[0;31m
DIM    := \033[2m
RESET  := \033[0m
BOLD   := \033[1m

# ── Default Values ──────────────────────────────────────────────────────────────
DEPLOY_LABEL ?= arenaquest
# The demo seed's label when LABEL is unset (RFC 0021). Deliberately not a
# global `LABEL ?=`: set-new-label and label-new must keep refusing a missing LABEL.
DEMO_LABEL = $(or $(LABEL),arenaquest)

# ── Reusable guards ────────────────────────────────────────────────────────────

# Announce that an old target name is deprecated, then run the new one.
# Usage:  $(call deprecated,old-name,new-name)
define deprecated
	@printf "$(YELLOW)  ⚠  '$(1)' is deprecated → use '$(BOLD)make $(2)$(RESET)$(YELLOW)'$(RESET)\n"
	@$(MAKE) --no-print-directory $(2)
endef

# A target superseded by the label provisioner. It cannot auto-forward, because
# the replacement is label-scoped and needs a LABEL.
# Usage:  $(call superseded,old-name)
define superseded
	@printf "$(YELLOW)  ⚠  '$(1)' is superseded by the label provisioner.$(RESET)\n"
	@printf "$(YELLOW)     Resources are created from config/labels/<label>.jsonc:$(RESET)\n"
	@printf "$(YELLOW)     $(BOLD)make set-new-label LABEL=<label>$(RESET)$(YELLOW)  (add PRODUCTION=1 for production)$(RESET)\n"
	@exit 1
endef

# ==============================================================================
##@ 📖 HELP
# ==============================================================================
help: ## Show this help message
	@printf "\n$(BOLD)ArenaQuest — available commands$(RESET)\n"
	@printf "$(DIM)Unsuffixed targets are always local. Deployed environments are named.$(RESET)\n"
	@awk 'BEGIN {FS = ":.*?## "} \
		/^##@ / { printf "\n$(BOLD)%s$(RESET)\n", substr($$0, 5); next } \
		/^[a-zA-Z0-9_-]+:.*?## / { printf "  $(CYAN)%-26s$(RESET) %s\n", $$1, $$2 }' \
		$(MAKEFILE_LIST)
	@printf "\n"

# ==============================================================================
##@ 🩺 LOCAL — first run & diagnosis (no Cloudflare account needed)
# ==============================================================================
setup: ## Bring a fresh machine to a working local stack (idempotent)
	@bash scripts/setup-local.sh

doctor: ## Diagnose this machine's local environment (read-only)
	@bash scripts/doctor.sh

install: ## Install all workspace dependencies
	pnpm install

# ==============================================================================
##@ 🚀 LOCAL — development servers
# ==============================================================================
dev: ## Start all apps in parallel (Turborepo)
	pnpm turbo run dev

dev-api: ## Start only apps/api (Wrangler dev server, :8787)
	pnpm --filter api dev --ip 0.0.0.0

dev-web: ## Start only apps/web (Next.js dev server, :3000)
	pnpm --filter web dev 

dev-web-arenaquest: ## Start apps/web with the stock ArenaQuest brand, in English
	NEXT_PUBLIC_LANGUAGE=en $(MAKE) dev-web

dev-web-srd: ## Start apps/web with the Spazio RD white-label brand
	NEXT_PUBLIC_BRAND_ACCENT="#238ac5" \
	NEXT_PUBLIC_BRAND_SIGLA="SRD" \
	NEXT_PUBLIC_BRAND_NAME_PREFIX="Spazio" \
	NEXT_PUBLIC_BRAND_NAME_ACCENT="RD" \
	NEXT_PUBLIC_BRAND_POWERED_BY="true" \
	$(MAKE) dev-web

dev-web-budo: ## Start apps/web with the Budo Taijutsu white-label brand
	# NEXT_PUBLIC_BRAND_ACCENT="#8423c5" \
	NEXT_PUBLIC_BRAND_SIGLA="BUD" \
	NEXT_PUBLIC_BRAND_NAME_PREFIX="Tai" \
	NEXT_PUBLIC_BRAND_NAME_ACCENT="Budo" \
	NEXT_PUBLIC_BRAND_POWERED_BY="true" \
	NEXT_PUBLIC_BRAND_WHATSAPP="5519999991155" \
	$(MAKE) dev-web

# ==============================================================================
##@ 🏗️  LOCAL — build, lint, test
# ==============================================================================
build: ## Build all apps and packages (Turborepo)
	pnpm turbo run build

build-api: ## Build only apps/api
	pnpm turbo build --filter api

build-web: ## Build only apps/web
	pnpm turbo build --filter web

lint: ## Lint all workspaces (Turborepo)
	pnpm turbo run lint

lint-api: ## Lint only apps/api
	pnpm turbo lint --filter api

lint-web: ## Lint only apps/web
	pnpm turbo lint --filter web

lint-shared: ## Lint only packages/shared
	pnpm turbo lint --filter @arenaquest/shared

test: test-scripts ## Run all tests
	pnpm turbo run test

test-scripts: ## Run the operational script unit tests (node:test — no network, no wrangler)
	node --test scripts/makefile.test.mjs \
		scripts/label.test.mjs \
		scripts/deploy/core.test.mjs \
		scripts/cloudflare/deploy.test.mjs \
		scripts/cloudflare/provision-label.test.mjs \
		scripts/content/import-media.test.mjs \
		scripts/content/drive-source.test.mjs \
		scripts/content/migrate-drive-links.test.mjs \
		scripts/media/convert-skipped.test.mjs \
		scripts/git/worktree.test.mjs \
		scripts/demo/ids.test.mjs \
		scripts/demo/dataset.test.mjs \
		scripts/demo/hash.test.mjs \
		scripts/demo/sql.test.mjs \
		scripts/demo/seed-demo.test.mjs \
		scripts/demo/media.test.mjs \
		scripts/demo/gamification.test.mjs \
		scripts/demo/extensions.test.mjs \
		scripts/demo/ci-check.test.mjs \
		scripts/db/reset-remote.test.mjs \
		scripts/db/check-migrations.test.mjs \
		scripts/backup/manifest.test.mjs \
		scripts/backup/export-d1.test.mjs \
		scripts/backup/health.test.mjs \
		scripts/backup/s3.test.mjs \
		scripts/backup/mirror-r2.test.mjs \
		scripts/backup/drill.test.mjs \
		scripts/backup/status.test.mjs \
		scripts/backup/pull.test.mjs \
		scripts/backup/restore-local.test.mjs \
		scripts/lib/api-client.test.mjs \
		scripts/lib/convert.test.mjs \
		scripts/mcp/aq-mcp.test.mjs \
		scripts/mcp/audit.test.mjs \
		scripts/mcp/tools/authoring.test.mjs \
		scripts/mcp/confirm.test.mjs \
		scripts/mcp/tools/ops.test.mjs \
		scripts/mcp/no-destructive.test.mjs \
		.claude/skills/ci-health/scripts/ci-health.test.mjs \
		.claude/skills/deploy-preflight/scripts/preflight.test.mjs

# Migration lint (RFC 0021 §2.1): base migrations are frozen, new ones additive
# unless their header carries `-- @contract: <reason>`. Compares with BASE
# (default origin/main) — run `git fetch origin main` first for a fresh base.
check-migrations: ## Lint apps/api/migrations against BASE (default origin/main): frozen + additive
	node scripts/db/check-migrations.mjs $(if $(BASE),--base $(BASE),)

test-api: ## Run apps/api tests (Vitest + Cloudflare Workers pool)
	pnpm turbo test --filter api

test-web: ## Run apps/web tests (Vitest + JSDOM)
	pnpm turbo test --filter web

# ==============================================================================
##@ 🗄️  LOCAL — database
# ==============================================================================
db-migrate-local: ## Apply all D1 migrations to the local replica
	pnpm --filter api exec wrangler d1 migrations apply arenaquest-db --local

# WARNING: LOCAL DEVELOPMENT ONLY — never run against staging or production.
db-seed-local: ## Seed the local D1 with test accounts (Admin, Student, Professor), a billing ledger, an events board, event extras, example notes, a tagged catalog and example demonstrations
	pnpm --filter api exec wrangler d1 execute arenaquest-db --local \
		--file ./migrations/seed/0001_test_users.sql
	pnpm --filter api exec wrangler d1 execute arenaquest-db --local \
		--file ./migrations/seed/0002_billing_local.sql
	pnpm --filter api exec wrangler d1 execute arenaquest-db --local \
		--file ./migrations/seed/0003_events_local.sql
	pnpm --filter api exec wrangler d1 execute arenaquest-db --local \
		--file ./migrations/seed/0004_event_charges_local.sql
	pnpm --filter api exec wrangler d1 execute arenaquest-db --local \
		--file ./migrations/seed/0004_notes_local.sql
	pnpm --filter api exec wrangler d1 execute arenaquest-db --local \
		--file ./migrations/seed/0004_catalog_tags_local.sql
	pnpm --filter api exec wrangler d1 execute arenaquest-db --local \
		--file ./migrations/seed/0005_submissions_local.sql
	@# Placeholder objects for the three ready seed submissions (keys must match
	@# 0005_submissions_local.sql). An overwriting put, so a re-run is a no-op.
	@for k in 23b1-mae-geri 23b2-oi-tsuki 23b3-age-uke; do \
		pnpm --filter api exec wrangler r2 object put \
			"arenaquest-media/submissions/seed-student-0000-0000-0000-0000-000000000002/00000000-0000-4000-8000-00000000$$k.mp4" \
			--local --file ./test/fixtures/submissions/sample.mp4 --content-type video/mp4 || exit 1; \
	done

db-reset-local: ## Delete local Worker state, re-migrate and re-seed D1
	@printf "$(YELLOW)  ⚠  Deleting apps/api/.wrangler/state ...$(RESET)\n"
	rm -rf apps/api/.wrangler/state
	@$(MAKE) --no-print-directory db-migrate-local
	@$(MAKE) --no-print-directory db-seed-local
	@printf "$(GREEN)  ✔  Local database reset.$(RESET)\n"

# Demo seed (RFC 0021): the password is AQ_DEMO_PASSWORD when exported, else asked for
# on the terminal (never a make variable).
db-seed-demo-local: ## Seed the demo dataset into the local replica (LABEL=arenaquest|budo|spaziord; DRY_RUN=1 writes SQL + plan only)
	node scripts/demo/seed-demo.mjs --label $(DEMO_LABEL) -e local \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

# Replay production locally (RFC 0025 §4.3): the dump pulled by backup-pull-prod is
# verified against the pulled manifest, then applied to the local D1 replica
# (apps/api/.wrangler/state/v3/d1 is removed first) and the pulled media is put into
# wrangler's local bucket in-process. Local only: -e staging/-e production and any
# production- or staging-named --persist-to are refused before any write. The CLI
# confirms (the replica holds real student data); CONFIRM=1 passes --yes.
backup-restore-local: ## Replace the local D1 replica + local bucket with a pulled production backup (LABEL=x; FROM=dir, PERSIST_TO=dir, SKIP_MEDIA=1, DRY_RUN=1 plans only; CONFIRM=1 skips the prompt)
	node scripts/backup/restore-local.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e local \
		$(if $(FROM),--from $(FROM),) \
		$(if $(PERSIST_TO),--persist-to $(PERSIST_TO),) \
		$(if $(filter 1,$(SKIP_MEDIA)),--skip-media,) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,) \
		$(if $(filter 1,$(CONFIRM)),--yes,)

bootstrap-admin: ## Interactively create the first admin (prompts for local/staging/prod)
	@bash scripts/bootstrap-first-admin.sh

cf-typegen: ## Regenerate Cloudflare Worker binding types (wrangler types)
	pnpm --filter api cf-typegen

# ==============================================================================
##@ 📥 LOCAL — content import (Google Drive consent)
# ==============================================================================
drive-login: ## Mint the Google Drive refresh token for the importer (CLIENT_ID=..., PORT=n to pin the loopback port)
	node scripts/content/drive-source.mjs --login \
		$(if $(CLIENT_ID),--client-id $(CLIENT_ID),) \
		$(if $(PORT),--port $(PORT),)

convert-skipped: ## Convert the files an import skipped, locally (REPORT=path SOURCE=folder; ONLY=mov, OUT=dir, LIMIT=n, CRF=n, DRY_RUN=1, FORCE=1, CONFIRM=1)
	@test -n "$(REPORT)" || { printf "$(RED)  ✖  REPORT is required — e.g. make convert-skipped REPORT=.arenaquest/skipped-budo-production.jsonl SOURCE=./content$(RESET)\n"; exit 1; }
	@test -n "$(SOURCE)" || { printf "$(RED)  ✖  SOURCE is required — the folder holding the original files$(RESET)\n"; exit 1; }
	node scripts/media/convert-skipped.mjs --report $(REPORT) --source $(SOURCE) \
		$(if $(OUT),--out $(OUT),) \
		$(if $(ONLY),--only $(ONLY),) \
		$(if $(LIMIT),--limit $(LIMIT),) \
		$(if $(CONCURRENCY),--concurrency $(CONCURRENCY),) \
		$(if $(CRF),--crf $(CRF),) \
		$(if $(MANIFEST),--manifest $(MANIFEST),) \
		$(if $(filter 1,$(FORCE)),--force,) \
		$(if $(filter 1,$(CONFIRM)),--yes,) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

# ==============================================================================
##@ 🌳 LOCAL — git worktrees (one per feature, see CONTRIBUTING.md)
# ==============================================================================
worktree-open: ## Open (or reuse) a feature worktree from origin/main (KIND=rfc|docs|milestone|chained|epic|backlog; NUMBER, SLUG, MILESTONE, EPIC, TOPIC, FEATURE; ADOPT=1)
	@test -n "$(KIND)" || { printf "$(RED)  ✖  KIND is required — e.g. make worktree-open KIND=milestone MILESTONE=21$(RESET)\n"; exit 1; }
	node scripts/git/worktree.mjs open --kind $(KIND) \
		$(if $(NUMBER),--number $(NUMBER),) \
		$(if $(SLUG),--slug $(SLUG),) \
		$(if $(MILESTONE),--milestone $(MILESTONE),) \
		$(if $(EPIC),--epic $(EPIC),) \
		$(if $(TOPIC),--topic $(TOPIC),) \
		$(if $(FEATURE),--feature $(FEATURE),) \
		$(if $(filter 1,$(ADOPT)),--adopt,)

worktree-sweep: ## Remove managed worktrees whose PR is merged into main (DRY_RUN=1 to preview; needs gh auth)
	node scripts/git/worktree.mjs sweep $(if $(filter 1,$(DRY_RUN)),--dry-run,)

# ==============================================================================
##@ 🟡 STAGING — remote (requires wrangler login)
# ==============================================================================
deploy-staging: ## Deploy BOTH apps to staging (forwards to the deploy CLI)
	node scripts/cloudflare/deploy.mjs --label $(DEPLOY_LABEL) -e staging --scope all

deploy-api-staging: ## Deploy apps/api to staging Workers (forwards to the deploy CLI)
	node scripts/cloudflare/deploy.mjs --label $(DEPLOY_LABEL) -e staging --scope api

deploy-web-staging: ## Build and deploy apps/web to staging Pages (forwards to the deploy CLI)
	node scripts/cloudflare/deploy.mjs --label $(DEPLOY_LABEL) -e staging --scope web

# Candidate previews of staging (RFC 0021 §1): a Workers Preview of LABEL's staging
# Worker + a Pages branch deployment, both on staging's data. The live staging Worker
# and the Pages production branch are never touched. An empty CANDIDATE takes m<N>
# from a feature/m<N>/candidate branch. There is no -prod variant, by design.
deploy-preview-staging: ## Deploy the current checkout as preview CANDIDATE of LABEL's staging (lint → bookmark → migrate → API + web previews; SCOPE=, API_URL= for SCOPE=web, DRY_RUN=1)
	node scripts/cloudflare/deploy.mjs --label $(DEMO_LABEL) -e staging --preview "$(CANDIDATE)" \
		$(if $(SCOPE),--scope $(SCOPE),) \
		$(if $(API_URL),--api-url $(API_URL),) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

preview-delete-staging: ## Delete preview CANDIDATE of LABEL's staging: the Worker preview and the Pages branch deployments (DRY_RUN=1)
	node scripts/cloudflare/deploy.mjs --label $(DEMO_LABEL) -e staging --preview "$(CANDIDATE)" --delete \
		$(if $(SCOPE),--scope $(SCOPE),) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

db-migrate-staging: ## Apply D1 migrations to the REMOTE staging database
	pnpm --filter api exec wrangler d1 migrations apply $(DEPLOY_LABEL)-db-staging --env staging --remote

db-seed-demo-staging: ## Seed the demo dataset into the REMOTE staging D1 of LABEL (prompts for the database name; CONFIRM=1, DRY_RUN=1)
	node scripts/demo/seed-demo.mjs --label $(DEMO_LABEL) -e staging \
		$(if $(filter 1,$(CONFIRM)),--yes,) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

# Disposable staging (RFC 0021 §4): bookmark → drop every table → migrate → demo seed.
# The demo password is AQ_DEMO_PASSWORD or asked for. There is no -prod variant, by design.
db-reset-staging: ## Wipe LABEL's REMOTE staging D1 in place, re-migrate, re-seed the demo (prompts for the database name; CONFIRM=1, DRY_RUN=1)
	node scripts/db/reset-remote.mjs --label $(DEMO_LABEL) -e staging \
		$(if $(filter 1,$(CONFIRM)),--yes,) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

r2-cors-staging: ## Apply the profile-derived CORS rules to the staging bucket
	node scripts/cloudflare/provision-label.mjs $(DEPLOY_LABEL) --only cors

migrate-drive-links-staging: ## Replace Drive links in topic Markdown with media markers on staging (LABEL=x; TOPIC=uuid, DRY_RUN=1, REPORT=path, SNAPSHOT=path, ROLLBACK=snapshot)
	node scripts/content/migrate-drive-links.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e staging \
		$(if $(TOPIC),--topic $(TOPIC),) \
		$(if $(REPORT),--report $(REPORT),) \
		$(if $(SNAPSHOT),--snapshot $(SNAPSHOT),) \
		$(if $(ROLLBACK),--rollback $(ROLLBACK),) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

import-media-staging: ## Import a media tree into staging (LABEL=x, SOURCE=path | DRIVE_FOLDER=id; MANIFEST=path, DRY_RUN=1, LIMIT=n, SKIP_INVALID=1, ROOT_TOPIC=uuid, SKIPPED_REPORT=path)
	@test -n "$(SOURCE)$(DRIVE_FOLDER)" || { printf "$(RED)  ✖  SOURCE or DRIVE_FOLDER is required — e.g. make import-media-staging SOURCE=./content$(RESET)\n"; exit 1; }
	@test -z "$(SOURCE)" -o -z "$(DRIVE_FOLDER)" || { printf "$(RED)  ✖  Pass SOURCE or DRIVE_FOLDER, not both$(RESET)\n"; exit 1; }
	node scripts/content/import-media.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e staging \
		$(if $(SOURCE),--source $(SOURCE),) \
		$(if $(DRIVE_FOLDER),--drive-folder $(DRIVE_FOLDER),) \
		$(if $(MANIFEST),--manifest $(MANIFEST),) \
		$(if $(ROOT_TOPIC),--root-topic $(ROOT_TOPIC),) \
		$(if $(SKIPPED_REPORT),--skipped-report $(SKIPPED_REPORT),) \
		$(if $(LIMIT),--limit $(LIMIT),) \
		$(if $(filter 1,$(SKIP_INVALID)),--skip-invalid,) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

list-kv-staging: ## List staging KV namespaces
	pnpm --filter api exec wrangler kv namespace list --env staging

cf-info-staging: ## List staging R2 buckets, D1 databases and KV namespaces
	@bash scripts/info.sh --env staging

secret-staging: ## Set a staging Worker secret (NAME=JWT_SECRET)
	@test -n "$(NAME)" || { printf "$(RED)  ✖  NAME is required — e.g. make secret-staging NAME=JWT_SECRET$(RESET)\n"; exit 1; }
	@bash scripts/create-secrets.sh $(NAME) --env staging

# ==============================================================================
##@ 🔴 PRODUCTION — remote (every target asks for confirmation)
# ==============================================================================
# A release that touches the API migrates the production D1, so it takes a
# database backup first: a dump in the label's backup bucket, verified before the
# deploy CLI even asks for its confirmation. SKIP_BACKUP=1 releases without one
# (e.g. the backup bucket is not provisioned yet) — say so in the release record.
define backup-before-release
	@if [ "$(SKIP_BACKUP)" = "1" ]; then \
		printf "$(YELLOW)  ⚠  SKIP_BACKUP=1 — releasing $(DEPLOY_LABEL) without a database backup.$(RESET)\n"; \
	else \
		printf "$(CYAN)  →  Database backup of $(DEPLOY_LABEL) before the release (SKIP_BACKUP=1 skips)$(RESET)\n"; \
		node scripts/backup/export-d1.mjs --label $(DEPLOY_LABEL) -e production --yes || { \
			printf "$(YELLOW)  ✖  Backup failed — nothing was deployed. Fix it (node scripts/backup/health.mjs --label $(DEPLOY_LABEL)) or rerun with SKIP_BACKUP=1.$(RESET)\n"; exit 1; }; \
	fi
endef

deploy-prod: ## Back up the D1, then deploy BOTH apps to production (DEPLOY_LABEL=x; SKIP_BACKUP=1; CLI runs guard + confirmation)
	$(backup-before-release)
	node scripts/cloudflare/deploy.mjs --label $(DEPLOY_LABEL) -e production --scope all

deploy-api-prod: ## Back up the D1, then deploy apps/api to production Workers (DEPLOY_LABEL=x; SKIP_BACKUP=1; CLI runs guard + confirmation)
	$(backup-before-release)
	node scripts/cloudflare/deploy.mjs --label $(DEPLOY_LABEL) -e production --scope api

deploy-web-prod: ## Build and deploy apps/web to production Pages (CLI runs guard + confirmation)
	node scripts/cloudflare/deploy.mjs --label $(DEPLOY_LABEL) -e production --scope web

db-migrate-prod: confirm-prod ## Apply D1 migrations to the REMOTE production database
	pnpm --filter api exec wrangler d1 migrations apply $(DEPLOY_LABEL)-db --remote

r2-cors-prod: confirm-prod ## Apply the profile-derived CORS rules to the production bucket
	node scripts/cloudflare/provision-label.mjs $(DEPLOY_LABEL) --production --only cors --yes

# Off-database backup (RFC 0025 §4.1): gzipped D1 dump + SHA-256 + row counts
# into the label's backup bucket, then d1/production/manifest.json. Read-only on
# D1 (the export and two SELECTs); the script itself never prompts — the
# confirmation is confirm-prod, which passes --yes. Staging/local are refused.
backup-d1-prod: confirm-prod ## Export a label's production D1 to its backup bucket (LABEL=x; DRY_RUN=1 plans only; CONFIRM=1 skips the prompt)
	node scripts/backup/export-d1.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e production --yes \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

# R2 media mirror (RFC 0025 §4.2): incremental server-side copy of the production
# media bucket into the backup bucket under r2/production/, diffed by key + ETag.
# A removed object is tombstoned (kept 90 days, backup.retention.tombstoneDays)
# and pruned only after the window; the source is never written. Needs
# R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY in the environment (never argv).
backup-r2-prod: confirm-prod ## Mirror a label's production media bucket into its backup bucket (LABEL=x; DRY_RUN=1 plans only; MAX_BYTES=n MAX_SECONDS=n bound the run; CONFIRM=1 skips the prompt)
	node scripts/backup/mirror-r2.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e production --yes \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,) \
		$(if $(MAX_BYTES),--max-bytes $(MAX_BYTES),) \
		$(if $(MAX_SECONDS),--max-seconds $(MAX_SECONDS),)

# Backup status (RFC 0025 §4.5): dump age, size delta, last drill, mirror lag,
# Time Travel bookmark and the age of the last home-lab pull on this machine,
# each line green/amber/red with the command that fixes it — printed, never run.
# Read-only (r2 object get + d1 time-travel info): no confirmation, the
# read-only token is enough. Exit 0 green, 1 any red, 2 amber only.
backup-status-prod: ## Report a label's production backup state with fix commands (LABEL=x; JSON=1 prints the report as JSON)
	node scripts/backup/status.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e production \
		$(if $(filter 1,$(JSON)),--json,)

# Home-lab pull (RFC 0025 §4.3, Resolved Decision 4): the latest dump (SHA-256
# verified against the manifest) and every mirrored object not yet on disk, from
# the BACKUP bucket only (never the media bucket, never D1) into
# .arenaquest/backups/<label>-production/. Read-only on the cloud, so no
# confirmation and the read-only token is enough; resumable (a second run
# downloads nothing). Writes the ledger backup-status-prod's home-lab line reads.
backup-pull-prod: ## Pull a label's latest dump + mirrored media from its backup bucket to this machine (LABEL=x; OUT=dir, CONCURRENCY=n, DRY_RUN=1 plans only)
	node scripts/backup/pull.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e production \
		$(if $(OUT),--out $(OUT),) \
		$(if $(CONCURRENCY),--concurrency $(CONCURRENCY),) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

import-media-prod: ## Import a media tree into production (LABEL=x, SOURCE=path | DRIVE_FOLDER=id; MANIFEST=path; CLI confirms; LIMIT=n, SKIP_INVALID=1, ROOT_TOPIC=uuid, SKIPPED_REPORT=path)
	@test -n "$(SOURCE)$(DRIVE_FOLDER)" || { printf "$(RED)  ✖  SOURCE or DRIVE_FOLDER is required — e.g. make import-media-prod SOURCE=./content$(RESET)\n"; exit 1; }
	@test -z "$(SOURCE)" -o -z "$(DRIVE_FOLDER)" || { printf "$(RED)  ✖  Pass SOURCE or DRIVE_FOLDER, not both$(RESET)\n"; exit 1; }
	node scripts/content/import-media.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e production \
		$(if $(SOURCE),--source $(SOURCE),) \
		$(if $(DRIVE_FOLDER),--drive-folder $(DRIVE_FOLDER),) \
		$(if $(MANIFEST),--manifest $(MANIFEST),) \
		$(if $(ROOT_TOPIC),--root-topic $(ROOT_TOPIC),) \
		$(if $(LIMIT),--limit $(LIMIT),) \
		$(if $(filter 1,$(SKIP_INVALID)),--skip-invalid,) \
		$(if $(filter 1,$(CONFIRM)),--yes,) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

migrate-drive-links-prod: ## Replace Drive links in topic Markdown with media markers on production (LABEL=x; CLI confirms; TOPIC=uuid, DRY_RUN=1, REPORT=path, SNAPSHOT=path, ROLLBACK=snapshot)
	node scripts/content/migrate-drive-links.mjs --label $(or $(LABEL),$(DEPLOY_LABEL)) -e production \
		$(if $(TOPIC),--topic $(TOPIC),) \
		$(if $(REPORT),--report $(REPORT),) \
		$(if $(SNAPSHOT),--snapshot $(SNAPSHOT),) \
		$(if $(ROLLBACK),--rollback $(ROLLBACK),) \
		$(if $(filter 1,$(CONFIRM)),--yes,) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

list-kv-prod: ## List production KV namespaces (read-only — no confirmation)
	pnpm --filter api exec wrangler kv namespace list

cf-info-prod: ## List production R2 buckets, D1 databases and KV namespaces
	@bash scripts/info.sh

secret-prod: confirm-prod ## Set a production Worker secret (NAME=JWT_SECRET)
	@test -n "$(NAME)" || { printf "$(RED)  ✖  NAME is required — e.g. make secret-prod NAME=JWT_SECRET$(RESET)\n"; exit 1; }
	@bash scripts/create-secrets.sh $(NAME) --env prd

create-google-oauth-secret: ## Set GOOGLE_CLIENT_SECRET on the staging Worker
	@bash scripts/create-google-oauth-secret.sh

# ==============================================================================
##@ 🏷️  WHITE-LABEL BRING-UP (RFC 0007)
# ==============================================================================
label-new: ## Create a label profile skeleton (LABEL=spaziord)
	node scripts/label.mjs new $(LABEL)

label-scaffold: ## Generate wrangler/workflow/env boilerplate (LABEL=spaziord)
	node scripts/label.mjs scaffold $(LABEL)

label-check: ## Checklist of what's missing for a label (LABEL=spaziord ENV=staging)
	node scripts/label.mjs check $(LABEL) --env $(or $(ENV),staging)

set-new-label: ## Provision a label end-to-end (LABEL=x; PRODUCTION=1, WITH_DOMAIN=1, ONLY=cors|secrets|worker|domain)
	node scripts/cloudflare/provision-label.mjs $(LABEL) \
		$(if $(filter 1,$(PRODUCTION)),--production,) \
		$(if $(filter 1,$(CONFIRM)),--yes,) \
		$(if $(filter 1,$(WITH_DOMAIN)),--with-domain,) \
		$(if $(ONLY),--only $(ONLY),) \
		$(if $(filter 1,$(DRY_RUN)),--dry-run,)

# Read-only: which staging/production resources exist and which secrets are set
# (by name) for a label, each gap with its fix command. No confirmation: nothing
# is created, written or deployed. JSON=1 prints the machine-readable report.
infra-check-staging: ## Read-only report of a label's staging resources + secret names (LABEL=x; JSON=1)
	node scripts/cloudflare/provision-label.mjs --label $(LABEL) -e staging --check \
		$(if $(filter 1,$(JSON)),--json,)

infra-check-production: ## Read-only report of a label's production resources + secret names (LABEL=x; JSON=1)
	node scripts/cloudflare/provision-label.mjs --label $(LABEL) -e production --check \
		$(if $(filter 1,$(JSON)),--json,)

# ==============================================================================
##@ 🧹 CLEAN
# ==============================================================================
clean: ## Remove build artefacts (.next, .vercel, dist) from all apps
	@printf "$(CYAN)Cleaning build artefacts...$(RESET)\n"
	rm -rf apps/web/.next apps/web/.vercel
	rm -rf apps/api/dist
	@printf "Done.\n"

clean-cache: ## Remove the Turborepo cache (.turbo)
	@printf "$(CYAN)Cleaning Turborepo cache...$(RESET)\n"
	rm -rf .turbo apps/**/.turbo
	@printf "Done.\n"

clean-all: clean clean-cache ## Remove build artefacts AND the Turborepo cache

# ==============================================================================
# 🛡️  INTERNAL GUARDS (not listed in help)
# ==============================================================================

# Require the operator to type "production". CONFIRM=1 bypasses (CI / scripts).
confirm-prod:
	@if [ "$(CONFIRM)" != "1" ]; then \
		printf "\n$(RED)$(BOLD)  ⚠  PRODUCTION$(RESET)  target: $(BOLD)$(MAKECMDGOALS)$(RESET)\n"; \
		printf "  Type $(BOLD)production$(RESET) to continue (anything else aborts): "; \
		read -r reply; \
		if [ "$$reply" != "production" ]; then \
			printf "$(YELLOW)  ⚠  Aborted.$(RESET)\n"; exit 1; \
		fi; \
		printf "$(GREEN)  ✔  Confirmed.$(RESET)\n"; \
	fi

# Refuse to deploy over a database that still contains the dev-seed accounts.
# The guard's mode is explicit: `--target staging` tolerates demo accounts
# (RFC 0021), production — also the default when absent — rejects them.
guard-no-dev-seed-staging:
	@printf "$(CYAN)  →  Checking staging DB for dev-seed accounts ...$(RESET)\n"
	@pnpm --filter api exec tsx scripts/check-no-dev-seed.ts \
		--db arenaquest-db-staging --env staging --target staging

guard-no-dev-seed-prod:
	@printf "$(CYAN)  →  Checking production DB for dev-seed and demo accounts ...$(RESET)\n"
	@pnpm --filter api exec tsx scripts/check-no-dev-seed.ts --db arenaquest-db --target production

# ==============================================================================
# ⛔ REMOVED — these used to mean PRODUCTION implicitly.
# ==============================================================================
deploy deploy-api deploy-web:
	@printf "\n$(RED)  ✖  '$@' no longer exists.$(RESET)\n\n"
	@printf "  It used to deploy to $(BOLD)production$(RESET) with no confirmation.\n"
	@printf "  Name the environment explicitly:\n\n"
	@printf "    $(CYAN)make $@-staging$(RESET)   (staging)\n"
	@printf "    $(CYAN)make $@-prod$(RESET)      (production, asks to confirm)\n"
	@printf "\n"
	@exit 1

# ==============================================================================
# 🕰️  DEPRECATED ALIASES — still work, print a pointer to the new name.
# ==============================================================================
db-migrations-dev:
	$(call deprecated,db-migrations-dev,db-migrate-local)

db-migrations-staging:
	$(call deprecated,db-migrations-staging,db-migrate-staging)

db-migrations-prod:
	$(call deprecated,db-migrations-prod,db-migrate-prod)

db-seed-dev:
	$(call deprecated,db-seed-dev,db-seed-local)

create-db:
	$(call deprecated,create-db,create-db-prod)

create-kv:
	$(call superseded,create-kv)

# The create-* targets predate the provisioner. They created resources whose
# names/titles the label profile no longer agrees with — in particular a KV
# namespace literally titled 'RATE_LIMIT_KV' (the shared binding name), which
# collides across tenants. 'make set-new-label LABEL=x' creates every resource
# for a label from its profile, idempotently. They cannot auto-forward because
# the replacement needs a LABEL.
create-db-staging:
	$(call superseded,create-db-staging)

create-db-prod:
	$(call superseded,create-db-prod)

create-kv-staging:
	$(call superseded,create-kv-staging)

create-kv-prod:
	$(call superseded,create-kv-prod)

list-kv:
	$(call deprecated,list-kv,list-kv-prod)

r2-cors-dev:
	@printf "$(YELLOW)  ⚠  'r2-cors-dev' targeted bucket 'arenaquest-media-dev', which exists in no wrangler config.$(RESET)\n"
	@printf "$(YELLOW)     Use '$(BOLD)make r2-cors-staging$(RESET)$(YELLOW)' or '$(BOLD)make r2-cors-prod$(RESET)$(YELLOW)'.$(RESET)\n"
	@exit 1

# Staging schema against a LOCAL replica. No known caller — kept, undocumented.
db-migrations-staging-local:
	pnpm --filter api exec wrangler d1 migrations apply arenaquest-db-staging --env staging --local
