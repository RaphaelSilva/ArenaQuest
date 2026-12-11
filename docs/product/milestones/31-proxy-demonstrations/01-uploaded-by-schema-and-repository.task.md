# Task 01 — Backend: Uploaded-by column, ports and repository (Phase 1)

**Status:** 📝 Open
**Milestone:** [31 — Proxy demonstrations](./milestone.md)
**RFC:** [RFC 0027](../../RFCs/0027-proxy-demonstrations-staff-upload-a-submission-on-behalf-of-.md)
**Team:** Backend API

## Summary

Adds the one piece of data the milestone needs: a nullable `uploaded_by` on `topic_submissions`
that records who sent a file when it was not its author. The column is added by one additive
migration, carried through the submission port (`uploadedBy` and the resolved `uploadedByName`
on the record, `uploadedBy` on the pending-insert input), written by the quota-guarded insert
and read by every repository read that already returns a record. The public `Submission` entity
gains `uploadedBy` (`id`, `name`) or `null`. No behaviour changes yet: nothing sets the column
to a value, so every existing row and every existing response reads `null`. Task 02 builds the
proxy path on top of this.

## Dependencies

- None — independent.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/api/migrations/00NN_add_submission_uploaded_by.sql` — one additive migration, taking
    the next free number when this task opens (`0034` today, since M32 took `0033`; M29 or M30 may claim it first).
    Default `NULL`, no backfill; rollback is dropping the column.
  - `packages/shared/ports/i-submission-repository.ts` — the record and pending-insert fields.
  - `packages/shared/types/entities.ts` — `Entities.Engagement.Submission.uploadedBy`.
  - `apps/api/src/adapters/db/d1-submission-repository.ts` — write and read the column.
  - `apps/api/src/controllers/submissions.controller.ts` — only the record-to-entity mapping.
  - `apps/api/src/openapi/components/entities.ts` and `apps/api/openapi.json` — the schema field.
  - `apps/api/test/db/{d1-submission-repository,topic-submissions-schema}.spec.ts` and any
    fixture or contract spec that enumerates the record's fields.
- **Ports & Adapters.** The field belongs to `ISubmissionRepository`; only the D1 adapter knows
  the column and the join that resolves the uploader's name.
- **Cloud-agnostic.** No D1 symbol outside `apps/api/src/adapters/`.
- **Migration safety.** Additive and non-breaking. The reference to `users` is `ON DELETE SET
  NULL`, like `moderated_by` and `removed_by`: deleting a staff account must neither fail on nor
  delete a student's submission. No index — nothing lists by uploader.
- **Quota statement untouched.** The quota-guarded insert gains the extra column and nothing
  else; its count and byte guards stay keyed on the author.

## Scope

In:
- The migration.
- `uploadedBy` / `uploadedByName` on `SubmissionRecord`; optional `uploadedBy` on
  `CreatePendingSubmission`, absent meaning the author uploaded it.
- The adapter writing the column on insert and returning both fields from every read that
  returns a record (single read, topic listings, author listings, moves, moderation).
- `uploadedBy` on the `Submission` entity and its OpenAPI schema, mapped from the record.
- Tests: the schema spec asserts the column, its nullability and its delete rule; the
  repository spec asserts a row inserted with an uploader reads back with id and name, a row
  inserted without one reads `null`, and deleting the uploader's account leaves the row with
  `null`.

Out:
- Any rule about who may set the field or who may see it — Task 02.
- The picker query on the enrollment port — Task 03.
- Any frontend change — Task 04.

## Acceptance Criteria

- [ ] After the migration, `topic_submissions.uploaded_by` exists, is nullable, references
      `users(id)` with `ON DELETE SET NULL`, and every existing row holds `NULL`.
- [ ] A pending row created with an uploader reads back with `uploadedBy` and `uploadedByName`;
      one created without reads back with both `null`.
- [ ] Deleting the uploader's user leaves the submission in place with `uploadedBy` `null`.
- [ ] The existing submission specs pass with no change other than the added field where a
      spec enumerates the record's shape.
- [ ] No provider-specific (D1/R2) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make db-migrate-local` on a fresh local replica and on one that already holds submissions;
   inspect the column, its reference and the untouched rows.
2. `make test-api` — the schema and repository specs pass.
3. `node scripts/demo/ci-check.mjs` — the demo seed still applies on top of the new migration.
4. `git diff --stat` confirms only scope-guardrail files changed.
