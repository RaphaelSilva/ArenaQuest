# Task 05 — Backend: Documentation and closeout (Phase 3)

**Status:** 📝 Open
**Milestone:** [31 — Proxy demonstrations](./milestone.md)
**RFC:** [RFC 0027](../../RFCs/0027-proxy-demonstrations-staff-upload-a-submission-on-behalf-of-.md)
**Team:** Backend API
**Depends On:** [Task 04](./04-upload-for-field-and-picker.task.md)

## Summary

Closes the milestone in the documentation. `CLAUDE.md`'s student-submissions paragraph gains the
proxy path — `onBehalfOf`, the private-only rule, what the uploader may and may not do, the
separate rate budget, the mission hook keyed on the author, the candidates route — and loses its
stale claim that staff get `403` on presign, which has been untrue since RFC 0020 §7 was amended
on 2026-10-01. RFC 0020 gets an amendment note pointing at RFC 0027, RFC 0027 moves to
`Implemented` in its header and in the RFCs index, and the closeout note records what shipped
against the milestone's acceptance criteria. No code changes.

## Dependencies

- [Task 04](./04-upload-for-field-and-picker.task.md) — and through it Tasks 01 to 03: the
  documentation describes what actually shipped.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `CLAUDE.md` — the **Student submissions** paragraph only.
  - `docs/product/RFCs/0020-student-submissions.md` — one amendment note in §7; no rewrite.
  - `docs/product/RFCs/0027-proxy-demonstrations-staff-upload-a-submission-on-behalf-of-.md` —
    the status line.
  - `docs/product/RFCs/README.md` — the RFC 0027 row.
  - `docs/product/milestones/31-proxy-demonstrations/**` — task statuses, the milestone status
    and the new `closeout-analysis.md`.
  - `docs/ReleaseNotes.md` — one entry, if the file is kept per milestone.
- **Docs describe the code.** Every sentence added is checked against the merged
  implementation, not against the RFC; a deviation is recorded in the closeout note.
- **No code.** No file under `apps/**`, `packages/**` or `scripts/**` changes. This task
  carries the Backend team label only because the skill has no documentation team.
- **Migration safety / Ports & Adapters / Cloud-agnostic.** Not applicable — documentation only.

## Scope

In:
- The corrected and extended `CLAUDE.md` paragraph, including the migration number the column
  actually landed in.
- The RFC 0020 §7 amendment note.
- RFC 0027 and its index row set to `Implemented`.
- `closeout-analysis.md`: each §3 acceptance criterion with its evidence, any deviation from
  the RFC, and the deferred items (accept step, undo window, bulk upload, notifications).
- Task and milestone statuses.

Out:
- Any behaviour change found necessary while documenting — file a backlog task instead.
- `docs/onboarding.md` — nothing in setup or operations changes.

## Acceptance Criteria

- [ ] `CLAUDE.md` no longer says staff get `403` on presign, and states that staff upload for
      themselves and, with `onBehalfOf`, for a student or a colleague.
- [ ] `CLAUDE.md` names the private-only rule, the uploader's finalize and pending-only delete,
      `rl:submissions-proxy:` at 120 per hour, the author-keyed mission hook and the
      candidates route.
- [ ] RFC 0020 §7 carries a dated note linking RFC 0027.
- [ ] RFC 0027's header and its `docs/product/RFCs/README.md` row read `Implemented`;
      `check-rfc.mjs`, `check-feature.mjs` and `check-task.mjs --milestone 31` pass.
- [ ] `closeout-analysis.md` exists and accounts for every §3 criterion of the milestone.
- [ ] `make lint`, `make test-api` and `make test-web` are green on the candidate with all
      tasks merged.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. Read the `CLAUDE.md` paragraph beside `submissions.controller.ts` and
   `submissions.router.ts`; every claim maps to code.
2. Run the three validators (`check-rfc.mjs`, `check-feature.mjs`, `check-task.mjs --milestone 31`).
3. `make lint`, `make test-api`, `make test-web` on the candidate.
4. `git diff --stat` confirms only scope-guardrail files changed.
