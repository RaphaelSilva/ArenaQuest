# AGENTS.md

Lean operating guide for Antigravity / Gemini agents working in **ArenaQuest**.

> **Single source of truth:** Detailed architecture, Makefile targets, Cloudflare/D1/R2/backup/payment internals, and deferred product decisions live in [`CLAUDE.md`](./CLAUDE.md). Read the relevant sections of `CLAUDE.md` (and [`CONTRIBUTING.md`](./CONTRIBUTING.md)) on demand rather than duplicating them here.

## Environment Policy: Linux-First Project, Windows for Docs

- **The project is designed for Linux.** All runtime environments, CI workflows, `Makefile` targets, shell scripts, and documented commands assume Linux / POSIX `bash`. Never rewrite the `Makefile`, scripts, or documented examples to be Windows-specific unless explicitly requested.
- **Documentation on Windows:** Antigravity / Gemini is frequently run on **Windows (`pwsh`)** for documentation and planning tasks (`docs/`, RFCs, milestones, tasks, backlog items, status audits).
  - Prefer running the repository's cross-platform **Node.js `.mjs` scripts directly** (e.g. `node scripts/git/worktree.mjs ...`, `node .claude/skills/write-rfc/new-rfc.mjs ...`) instead of assuming `make` or `bash` are installed on Windows.
  - Always write **POSIX forward-slash paths** (`/`) and **Linux/bash commands** inside committed docs, RFCs, milestones, and tasks. Never commit Windows paths (`C:\...`, backslashes) into project docs.
  - Keep **LF** line endings in new/edited files and avoid formatting churn on untouched lines.
  - If a task requires Linux-only tooling, local Workers/Wrangler runtime, or `bash` scripts that are unavailable on Windows, state that clearly instead of improvising fragile Windows workarounds.

## Always-On Guardrails

- **`main` is PR-only.** Never commit, merge, or push directly to `main`. Open a PR only after explicit confirmation.
- **One git worktree per feature/planning unit.** Keep the root checkout on `main` clean. Open planning or feature worktrees under `.worktrees/` (via `make worktree-open` on Linux or `node scripts/git/worktree.mjs` on Windows). Never modify or remove a worktree you did not open.
- **Planning ships before code.** Every new request starts in `doc-start-briefing`, which decides the route: either the **light route** (backlog `.task.md` files) or the **heavy route** (`write-rfc` → `write-feature` → `write-tasks`). Planning merges in a docs-only PR before implementation begins.
- **No implicit production & no secret exposure.** Every production or destructive action requires explicit confirmation. Never print secret values to stdout, logs, or docs.
- **Check deferred decisions.** Before changing an area mentioned in `CLAUDE.md` → *Deferred product decisions*, surface the parked decision to the user instead of resolving it silently.
- **Keep skill diagrams in sync.** If a workflow step in `.claude/skills/*/SKILL.md` changes, update [`.claude/skills/README.md`](./.claude/skills/README.md) in the same PR.

## Project Skills

All 15 project skills live in [`.claude/skills/`](./.claude/skills/README.md) and are registered for Antigravity via [`.agents/skills.json`](./.agents/skills.json).

### Primary Documentation & Planning Skills (Windows-friendly, Node `.mjs`)

| Skill | Purpose | Direct Node scripts (Windows / Linux) |
|---|---|---|
| `doc-start-briefing` | Planning conductor: route gate, planning branch, open questions, refutation, approval, delegation | none of its own; calls `scripts/git/worktree.mjs` and the scripts below |
| `write-rfc` | Scaffold & validate RFCs (`docs/product/RFCs/`) | `new-rfc.mjs`, `check-rfc.mjs` (under `.claude/skills/write-rfc/`) |
| `write-feature` | Derive & validate a milestone from an RFC | `new-feature.mjs`, `check-feature.mjs` (under `.claude/skills/write-feature/`) |
| `write-tasks` | Break a milestone into `NN-<slug>.task.md` files | `new-task.mjs`, `check-task.mjs` (under `.claude/skills/write-tasks/`) |
| `write-backlog-task` | Standalone backlog `.task.md` files (light route) | `new-backlog-task.mjs`, `check-backlog-task.mjs` (under `.claude/skills/write-backlog-task/`) |
| `verify-doc-status` | Audit & reconcile doc statuses against code (never edits code) | `driver.mjs` (under `.claude/skills/verify-doc-status/`) |

### Planning Worktree Workflow on Windows (`pwsh`, no `make` required)

For `write-rfc` → `write-feature` → `write-tasks` (one planning worktree and one docs PR to `main`; no `make setup` needed):

```powershell
# 1. Check next RFC number (include open remote RFC branches)
git fetch origin
git ls-tree --name-only origin/main docs/product/RFCs/
git branch -r --list "origin/docs/rfc-*"

# 2. Open the planning worktree from the clean main root checkout
node scripts/git/worktree.mjs open --kind rfc --number <NNNN> --slug <slug>
# -> branch docs/rfc-<NNNN>-<slug> at .worktrees/rfc-<NNNN>-<slug>

# Or for planning without a new RFC (e.g. milestone/tasks for an already-merged RFC):
node scripts/git/worktree.mjs open --kind docs --slug <slug>
# -> branch docs/<slug> at .worktrees/docs-<slug>

# 3. After the planning PR is merged into main, sweep merged worktrees (requires `gh auth login`)
node scripts/git/worktree.mjs sweep --dry-run
node scripts/git/worktree.mjs sweep
```

Engineering and operations skills (`developer`, `backend-developer`, `frontend-developer`, `qa`, `ci-health`, `deploy-preflight`, `preview-candidate`, `release-production`, `ops-runbook`) are also loaded automatically; see [`.claude/skills/README.md`](./.claude/skills/README.md) for the full lifecycle map.

## Adapting Claude Code Primitives in `.claude/skills/`

Because `.claude/skills/` is shared with Claude Code, translate harness-specific names when running in Antigravity / Gemini:

| Reference in `SKILL.md` | Equivalent in Antigravity / Gemini |
|---|---|
| `Agent` tool (`subagent_type`) | Native subagents (`invoke_subagent` / `send_message`) |
| `Skill` tool | Read the target skill's `SKILL.md` and follow its instructions |
| `AskUserQuestion` | `ask_question` tool (or plain-text question for simple yes/no) |
| `SessionStart` hook (`worktree-sweep`) | Not run automatically; run `node scripts/git/worktree.mjs sweep --dry-run` on demand |

## Per-skill Antigravity notes

After reading any `.claude/skills/<skill>/SKILL.md`, check whether
`.claude/skills/<skill>/references/antigravity.md` exists. If it does, read it
before acting. It holds only what differs under Antigravity / Gemini; on
anything about the environment (shell, paths, subagents, hooks) it wins over
`SKILL.md`. It never changes a project rule.

## Where to Look in `CLAUDE.md`

Consult [`CLAUDE.md`](./CLAUDE.md) when working outside pure docs:
- **Commands** — Makefile naming rules (`local` vs `-staging` vs `-prod`), worktrees, DB/Cloudflare, deploy, label provisioning, backups, `aq-mcp`, bulk media import, demo seed, previews, payments.
- **Architecture** — `packages/shared` (ports, entities, shared domain limits), `apps/api` (Hono Workers, adapters, CORS, events, notes, submissions, missions, payment gateway), `apps/web` (Next.js 15, React 19, Cloudflare Pages, SEO).
- **Key Conventions** — Conventional Commits, pnpm frozen lockfile, strict TypeScript, Web Crypto-only auth, build-time i18n (`dict-en.ts` / `dict-pt.ts` parity).
- **Deferred product decisions** — Parked owner decisions that must not be resolved silently.
