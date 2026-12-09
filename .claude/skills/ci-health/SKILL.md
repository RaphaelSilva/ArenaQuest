---
name: ci-health
description: Report the health of ArenaQuest's GitHub Actions and diagnose what is red — per workflow, the latest state on main, how long it has been failing, the failing job and step, the known cause and its fix. Use when asked "is CI green", "why is the pipeline failing", "check the actions", "what is failing on GitHub", "did the deploy workflow run", "did the backup run", "why is my PR red", before opening or merging a PR, and at the start of any session that will touch workflows, deploys or releases. Read-only — it never re-runs, cancels or edits a workflow.
Triggers: ci health, ci status, github actions failing, pipeline red, workflow failing, why is ci red, actions failing, check the pipeline, is main green, backup failed, deploy workflow failed
---

# ci-health

A red workflow that nobody reads stops being a signal. This skill turns the Actions tab
into one report and names the cause, so a failure is fixed the week it appears instead
of being found months later. It **reads only**.

## 1. Run the report

```bash
node .claude/skills/ci-health/scripts/ci-health.mjs                  # main, last 30 runs per workflow
node .claude/skills/ci-health/scripts/ci-health.mjs --branch <b>     # a PR or candidate branch
node .claude/skills/ci-health/scripts/ci-health.mjs --json           # machine-readable
```

Exit `0` all green · `1` at least one red · `2` `gh` failed (run `gh auth status`).

For each workflow it prints the latest decided state, the red streak and when it began,
the last green run, and for a red one the failing job → step, the matched **cause** and
**fix**, and the run URL. Cancelled runs neither break nor extend a streak.

## 2. What each workflow is for

A failure only makes sense against the workflow's role (`CONTRIBUTING.md` → *What a
merge deploys*):

| Workflow | Runs on | Red means |
|---|---|---|
| `CI` | every PR to `main`, every push to `main` | the code does not verify — nothing should merge or deploy |
| `Deploy Staging` | a green CI on `main`, or manual | staging no longer follows `main` |
| `Preview Candidate` | manual, from a candidate branch | that candidate has no preview |
| `Deploy Production` | manual, from `main` | a release an operator started did not finish — check what was applied |
| `Backups` | daily / weekly | production has no fresh backup or the restore drill failed |

`Deploy Staging` is triggered by a CI run, so a red CI on `main` means it does not run at
all: no staging run after a merge is a symptom of CI, not of the deploy.

## 3. When the cause is unknown

The script prints *no known signature* when the log matches nothing in `SIGNATURES`.

1. `gh run view <id> --log-failed` — read the **first** error, not the last line (the last
   line is usually `Process completed with exit code N`).
2. Reproduce locally with the step's own command (`make lint`, `make test-scripts`,
   `make test-api`, `pnpm --filter api dump-openapi`, the deploy CLI with `--dry-run`).
3. A step that fails early hides every step after it. Once it is fixed, run the later
   steps locally too before claiming the workflow is fixed.
4. **Add the signature** to `SIGNATURES` in `scripts/ci-health.mjs` (with a line in
   `ci-health.test.mjs`) in the same PR as the fix, so the next occurrence is diagnosed
   on sight.

Classify the failure before proposing a fix:

- **Code** (a test, lint, a stale generated file) → a PR fixes it.
- **Configuration** (a workflow trigger, a missing `environment:`, a path) → a PR fixes it.
- **Operator-side** (a Cloudflare resource that does not exist, a GitHub environment
  secret that is not set) → no PR fixes it. Report the exact command or setting and who
  must run it; never write a secret yourself.

## 4. Report — in the user's language

One line per workflow, red first: state, since when, failing step, cause, fix, and
whether the fix is a PR or an operator action. Say plainly when everything is green.
Quote the run URL for anything red.

## 5. Non-negotiables

- **Read-only.** Never `gh run rerun`, `gh run cancel`, `gh workflow run` or
  `gh workflow disable` from this skill; ask first if a re-run would help.
- **Never "probably flaky".** A failure is reported with its log line or as
  *undiagnosed* — not explained away.
- **Never print a secret**, and never suggest pasting one into a workflow file.
- **Green means the latest run on that branch is green** — not that an older one was.
