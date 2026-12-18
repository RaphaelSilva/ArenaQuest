---
name: deploy-preflight
description: Read-only GO / NO-GO check before any ArenaQuest deploy — a staging deploy, a candidate preview or a production release. Use before running `make deploy-staging`, `make deploy-preview-staging`, `make deploy-prod` or the deploy CLI, and when asked "can I deploy", "is it safe to release", "is staging ready", "check the label before deploying", "what is missing to deploy <label>", "why would the deploy fail". Checks the git state, CI on the exact commit, the label's Cloudflare resources and secret names, the migration lint and the pending migrations, the Pages production branch, preview URLs, and the deploy plan. Deploys nothing and writes nothing.
Triggers: deploy preflight, pre-deploy check, can I deploy, ready to deploy, is staging ready, release check, go no-go, deploy checklist, before deploy, infra check, what is missing to deploy
---

# deploy-preflight

Every deploy failure this project has had was knowable before the deploy started: a D1
that did not exist, a Pages project still serving `develop`, a Worker with preview URLs
switched off, a red CI. This skill asks those questions first. It **only reads**.

## 1. Run it

```bash
node .claude/skills/deploy-preflight/scripts/preflight.mjs --label <label> --target staging
node .claude/skills/deploy-preflight/scripts/preflight.mjs --label <label> --target preview
node .claude/skills/deploy-preflight/scripts/preflight.mjs --label <label> --target production
```

`--json` for a machine-readable result. Exit `0` **GO** · `1` **NO-GO** · `2` bad usage.
Run it from the checkout that will be deployed. `arenaquest` is the reference label for
staging and previews; production is always per label.

Cloudflare access: `wrangler login` is enough for the resource and migration checks. The
two API checks (Pages production branch, preview URLs) need `CF_API_TOKEN` +
`CF_ACCOUNT_ID` in the shell and are reported as *skip* without them.

## 2. What it checks

| Check | staging | preview | production |
|---|---|---|---|
| `git-clean` — no uncommitted change | fail | fail | fail |
| `git-ref` — the right branch, pushed | pushed (warn) | never `main` (fail) | `main` = `origin/main` (fail) |
| `ci` — CI on this exact commit | red fails; none warns | red fails; none warns | anything but green fails |
| `infra-*` — D1, KV, R2, Pages, Worker exist | fail | fail | fail |
| `secrets-worker` — Worker secret **names** | fail | fail | fail |
| `secrets-preview` — Preview base-config names | warn | warn | — |
| `infra-backup` — backup bucket | — | — | warn |
| `migrations-lint` — frozen + additive vs `origin/main` | fail | fail | (skipped on `main`) |
| `migrations-pending` — what the deploy will apply | listed | listed | listed as **warn** |
| `pages-branch` — Pages production branch is `main` | fail | warn | fail |
| `preview-urls` — `previews_enabled` on the Worker | — | fail | — |
| `plan` — the deploy CLI `--dry-run` | fail | — | fail |

Each check ends as **pass · warn · fail · skip**. *skip* means it could not be evaluated
and says why — it is not a pass.

## 3. Reading the result

- **GO** — no check failed. Report every *warn* and *skip* anyway; the owner decides.
- **NO-GO** — report each failing check with its fix, grouped by who can fix it:
  - **A commit** — dirty tree, unpushed branch, red CI, migration lint.
  - **The owner, on Cloudflare** — a missing resource (`make set-new-label LABEL=<l>`,
    add `PRODUCTION=1` for production), a Pages production branch (dashboard → the Pages
    project → Settings → Builds → production branch `main`), preview URLs (the Worker's
    Settings → Domains & Routes → Preview URLs).
  - **The owner, a secret** — name it and give `bash scripts/create-secrets.sh <NAME>
    --env <env>`; never write the value.
- A `migrations-pending` *warn* on production is the list of schema changes the release
  will apply. Read it out; the release takes a Time Travel bookmark first
  (`release-production`).
- `infra-kv` *warn* (*not found by name; the profile binds a namespace by id*) is a
  namespace created under an older name. It works; it is not a gap.

## 4. After it

A GO hands over to the skill that deploys — `preview-candidate` for a preview,
`release-production` for production, `make deploy-staging LABEL=<l>` (or the *Deploy
Staging* workflow) for staging. This skill never deploys.

## 5. Non-negotiables

- **Read-only.** No deploy, no `set-new-label` without `DRY_RUN=1`, no secret write, no
  setting changed through the Cloudflare API.
- **A skip is reported as a skip.** Never summarise a result with skipped checks as
  "all clear".
- **Never print a secret value** — names only, as the provisioner reports them.
- **The verdict is about this commit.** Re-run after any new commit.
