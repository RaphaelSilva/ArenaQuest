---
name: release-production
description: Walk an ArenaQuest production release for one label from start to finish — preflight, D1 Time Travel bookmark, the deploy CLI, smoke test and a release record. Production is released by hand, by the owner; this skill prepares, checks and reports, and the owner runs the command that writes. Use when asked to "release to production", "deploy <label> to prod", "publish production", "ship main", "prepare the production deploy", "what will this release change", "roll back the release". Never releases on its own and never from anything but a clean `main`.
Triggers: release production, deploy prod, deploy production, production release, ship to production, publish prod, go live, make deploy-prod, rollback release, release checklist
---

# release-production

Nothing in this repository deploys production on a push. A release is an operator's act:
one label, from a clean `main`, through the deploy CLI. This skill makes that act
repeatable — the same checks, the same rollback handle, the same record every time.

**Who runs what.** The skill runs everything that only reads. The commands that write to
production (§3) are **prepared and handed to the owner**, who runs them in their own
terminal — or, when the owner says so explicitly in this conversation, are run here after
an `AskUserQuestion` confirmation naming the label and the commit.

## 1. Preflight — must be GO

```bash
git fetch origin && git status          # root checkout, on main, clean, equal to origin/main
node .claude/skills/deploy-preflight/scripts/preflight.mjs --label <label> --target production
```

A NO-GO stops the release; report it (see `deploy-preflight` §3). Staging should already
run this commit — *Deploy Staging* runs after every green CI on `main`; check it with
`node .claude/skills/ci-health/scripts/ci-health.mjs`.

## 2. Say what the release changes

Before any write, tell the owner:

- **Commits** since the last release of this label:
  `pnpm --filter api exec wrangler deployments list --env <label>` gives the time of the
  current deployment; `git log --oneline --since="<that time>" origin/main` lists what is new.
- **Migrations** that will be applied — the `migrations-pending` line of the preflight.
  A migration is the one part of a release a redeploy cannot undo.
- **Scope** — `all`, or `api` / `web` when only one side changed.

## 3. Release — the owner's commands

```bash
# 1. Rollback handle for the database, taken BEFORE the deploy migrates it.
pnpm --filter api exec wrangler d1 time-travel info <db> --env <label> --json

# 2. The plan, executed by nobody.
node scripts/cloudflare/deploy.mjs --label <label> -e production --scope <scope> --dry-run

# 3. The release. Prompts for confirmation; runs guard → migrate → Worker → web build → Pages.
node scripts/cloudflare/deploy.mjs --label <label> -e production --scope <scope>
```

Record the bookmark from step 1 before step 3 runs. `<db>` comes from
`config/labels/<label>.jsonc` (`environments.production.d1.name`), not from memory.
`make deploy-prod` wraps step 3 with `DEPLOY_LABEL=<label>` (it defaults to `arenaquest`,
so the CLI form above is the one that cannot release the wrong label by omission).
The *Deploy Production* workflow (Actions, from `main`) runs the same CLI behind the
environment approval; it does **not** print a bookmark first, so take step 1 by hand.

One label per release. Releasing several labels is several releases, each with its own
bookmark and smoke test.

## 4. Smoke test — read-only, right after

Hosts come from the profile (`environments.production.apiHost` / `webOrigin`).

| Check | Expect |
|---|---|
| `GET https://<apiHost>/health` | `200` |
| `GET https://<webOrigin>/` | `200` |
| `OPTIONS https://<apiHost>/v1/topics` with `Origin: https://<webOrigin>` | `204` + that origin echoed |
| `GET https://<apiHost>/v1/events` (anonymous surface) | `200` |
| one route added by this release, no token | `401` (a `404` means the API is not this commit) |
| `pnpm --filter api exec wrangler d1 migrations list <db> --env <label> --remote` | *No migrations to apply* |

Never log in to production with a real account from here, and never create data to test.

## 5. If something is wrong

- **The Worker or the web is broken, the schema is fine** → roll the code back:
  `pnpm --filter api exec wrangler rollback --env <label>`, and redeploy the previous
  Pages deployment from the dashboard. Fast, no data loss.
- **A migration damaged data** → the Time Travel bookmark from §3:
  `pnpm --filter api exec wrangler d1 time-travel restore <db> --bookmark=<bookmark> --env <label>`.
  It discards **every write since the bookmark**, students' included — the owner decides,
  never this skill (`docs/operations/backup-restore.md`).
- Either way, stop and report first. Do not stack a second deploy on a broken one.

## 6. Release record — fixed template, in the user's language

```
Release <label> production — <short sha> (<date, UTC>)

Escopo: <all|api|web>
Commits: <n> desde <previous sha> — <one line each, or the PR numbers>
Migrations aplicadas: <list | nenhuma>
Bookmark D1 (antes): <bookmark>
  desfazer: pnpm --filter api exec wrangler d1 time-travel restore <db> --bookmark=<bookmark> --env <label>
Smoke test: API <code> · web <code> · CORS <ok|falhou> · eventos <code> · <feature route> <code>
Pendências: <warn/skip from the preflight, e.g. sem bucket de backup>
```

## 7. Non-negotiables

- **Never without a GO preflight**, and never from a branch, a dirty tree or a `main`
  behind `origin/main`.
- **Never a production write on inference.** No `-e production` command that writes runs
  here without the owner's explicit instruction for *this* label and *this* commit.
- **Bookmark before migrate.** A release with pending migrations and no recorded bookmark
  is not started.
- **Never `--yes` / `CONFIRM=1` on a production target** unless the owner typed that
  instruction; the confirmation prompt is theirs.
- **Secrets by name only.** Never write, print or pass a secret value.
- **No demo seed, no reset, no import** as part of a release — the CLI refuses the demo
  seed on production, and this skill never asks.
