# doc-start-briefing — notes for Antigravity / Gemini

Read this **after** `SKILL.md`, and only when running under Antigravity / Gemini.
On anything about the environment, this file wins over `SKILL.md`. Claude Code
does not load it. The general translation of Claude Code primitives is in
`AGENTS.md` → *Adapting Claude Code Primitives*; this file only adds what is
specific to this skill.

## Shell (Windows, `pwsh`)

- No `make`, no `bash`: every command in `SKILL.md` is already a `git`, `gh` or
  `node …mjs` call and runs as written. If a step seems to need `make`, use the
  Node script behind it or stop and say so.
- Environment detection: read the variable with `$env:AQ_ENV`. A Windows
  workstation normally has neither `AQ_ENV=home` nor a `claude/` branch, so it
  lands on rule 3: worktree mode.
- Exit codes: check `$LASTEXITCODE` right after each `node …/check-*.mjs` call.
  `0` with `⚠` lines means "structure OK, content still to fill"; non-zero is a
  hard violation.
- Paths: use forward slashes in every file you write or commit, and in every
  command pasted into a document. Never commit `C:\…` or a backslash path.
- Line endings: LF in new and edited files. Do not reformat lines you did not
  change.

## Steps that differ

- **Step 0 (sweep).** There is no `SessionStart` hook here, so this step is the
  only thing that removes merged planning worktrees. It needs `gh auth status`
  to pass; if it does not, say so and continue without sweeping.
- **Step 1 (questions).** Use `ask_question`; for a single yes/no, plain text.
- **Step 6 (refutation).** Use a native subagent with a fresh context and send
  it `references/refuter-prompt.md` with the placeholders filled. If no
  subagent can be started, or the call fails twice, do **not** review the RFC
  yourself in this conversation: you wrote it and you know the briefing. Print
  the filled prompt and ask the owner to run it in a new conversation and paste
  the findings back. Then continue with the triage.
- **Step 8 (derivation).** Prefer native subagents, one at a time. Without
  them, run `write-feature` and then `write-tasks` inline, in that order, and
  run the check after each before starting the next.
- **Step 9 (PR).** Open the PR with `gh pr create` only after the owner's
  explicit yes.

## Model tiers

`SKILL.md` §1 names tiers, not products. Map them to what the session offers:
the conductor and the refuter on the strongest reasoning model available, the
derivation steps on a strong one, never the cheapest tier for any step of this
skill.

## Out of scope here

This skill ends at the planning PR. The delivery loop (`developer` and its
personas) assumes Linux tooling and is not run from this environment.
