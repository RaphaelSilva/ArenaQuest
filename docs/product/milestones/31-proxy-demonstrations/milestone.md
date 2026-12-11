# Milestone 31 — Proxy demonstrations

**Status:** 📝 Draft
**Scope:** `packages/shared` (`uploadedBy` on the submission record and entity, the topic-to-users read on the enrollment port), `apps/api` (one additive migration, proxy presign, uploader finalize and cancel, the proxy rate limiter, the mission hook keyed on the author, the candidates route), `apps/web` (the *Upload for* field and student picker in the existing upload form, the *Uploaded by* line), `docs` (`CLAUDE.md`, RFC 0020 amendment note). Derived from [RFC 0027](../../RFCs/0027-proxy-demonstrations-staff-upload-a-submission-on-behalf-of-.md).

> **Hard scope guardrail — read before opening any task.** This milestone may touch **only**: one new migration `apps/api/migrations/00NN_add_submission_uploaded_by.sql` (the next free number when its task opens — `0034` today, since M32 took `0033`; later if M29 or M30 land first — holding a single `ALTER TABLE topic_submissions ADD COLUMN uploaded_by`); in `packages/shared`: `ports/i-submission-repository.ts` (`uploadedBy` / `uploadedByName` on the record, `uploadedBy` on `CreatePendingSubmission`), `ports/i-enrollment-repository.ts` (**one added read**, `listUsersWithTopicAccess`) and `types/entities.ts` (`Entities.Engagement.Submission.uploadedBy`); on the API: `src/adapters/db/d1-submission-repository.ts`, `src/adapters/db/d1-enrollment-repository.ts` (the added read only), `src/controllers/submissions.controller.ts`, `src/routes/submissions.router.ts`, `src/container.ts` (the second limiter), `src/openapi/components/entities.ts`, `apps/api/openapi.json`, and the matching specs under `apps/api/test/**`; on the web: `src/lib/submissions-api.ts`, the regenerated `src/lib/api-types.gen.ts`, `src/components/catalog/submissions/{UploadForm,MineTab,SubmissionCard,StaffSubmissionCard}.tsx`, new `src/components/catalog/submissions/StudentPicker.tsx`, `src/components/catalog/submissions/submission-errors.ts`, their tests, and `src/i18n/dict-{en,pt}.ts`; on docs: `CLAUDE.md` (the submissions paragraph), an amendment note in `docs/product/RFCs/0020-student-submissions.md`, `docs/ReleaseNotes.md`, the RFC 0027 status line with its `docs/product/RFCs/README.md` row (closeout only), and this milestone folder. **Deliberately unchanged:** a staff upload with no `onBehalfOf` (its existing tests pass unmodified), the quota SQL in `createPending` beyond the extra column, every mission rule, evidence query and reward key, `routes/admin/**`, the pending-row sweep, the demo seed. It is **not** an opportunity to: change how staff upload for themselves; enrol staff in missions or make them earn rewards; give `tutor` proxy upload or any power over other students; give the uploader any right over a `ready` row (edit, move, share, delete, an undo window); add bulk upload; notify the student; add an accept step before the file becomes the student's; add a separate recordings table; expose e-mail addresses in the picker; or open `/v1/admin/users/*` to content creators. If a refactor opportunity is spotted outside this scope, file a separate task — do not bundle it.

---

## 1. Objectives

- **Staff upload a demonstration for someone else.** An `admin` or `content_creator` starts an upload for a student or a staff colleague from the existing *Demonstrations* page, with the existing form (RFC Goals, §2, §8).
- **The submission belongs to its owner in every respect.** `author_id`, the `submissions/{authorId}/` key, both quotas, every listing and every later action are the target's, not the uploader's (RFC §2).
- **A proxy upload is always private.** It is created `private` and the uploader has no way to share it; only the owner can (RFC §2, §3).
- **The uploader finishes what they started and nothing more.** Finalize, and delete while `pending` (the form's *Cancel*), are open to the uploader; a `ready` row gives them the usual staff `403` (RFC §3).
- **Evidence and rewards flow to the owner.** The mission hook after finalize, edit and delete is keyed on the record's author, so a proxy upload credits the owner's `submissions_on_topic` step exactly as a self-upload does (RFC §5).
- **Who sent it is recorded and shown.** `uploaded_by` is stored and returned to the owner and to staff, never in the `class` scope (RFC §1, §6).
- **Staff can find the person.** A staff-only candidates route lists who can read the topic, by name and groups, without opening the admin users API to content creators (RFC §7).
- **A class fits in the rate limit.** Proxy presigns use their own budget of 120 per hour per staff member; the caller's own 30 per hour is not consumed (RFC §4).

Out of scope (explicit, from RFC 0027 Non-Goals):
- **Any change to staff uploading for themselves** — it works today (RFC 0020 §7, amended 2026-10-01) and stays as it is.
- **Staff as mission participants** — `auto` enrollment still skips `admin` and `content_creator` (RFC 0022).
- **`tutor` uploading for students** — decided against; a tutor remains a student here.
- **Uploader rights after the upload** — no edit, move, share or delete of a `ready` row; an undo window is RFC Alternative 6, deferred.
- **Bulk upload** — one file per student for a whole class in one action; not planned.
- **Notifying the student** — there is no notification system yet.
- **An accept step** — RFC Alternative 3, deferred until mis-attributed uploads prove common.

---

## 2. Functional Requirements

- `POST /v1/topics/{id}/submissions/presign` accepts an optional `onBehalfOf` user id. Absent, or equal to the caller, it behaves exactly as today.
- With `onBehalfOf` naming another user: the caller must be `admin` or `content_creator`; `visibility` must be absent or `private`; the target must exist, be active and be able to read the topic by the catalog gate evaluated for the **target**; the quota is checked on the target's counts.
- The created row has the target as author, the caller as `uploaded_by`, `private` visibility and a storage key under the target's prefix.
- A staff colleague is a valid target, in both directions.
- The uploader can finalize the row, and can delete it only while it is `pending`. The uploader cannot edit, move, share or delete it once `ready`.
- Proxy presigns are limited to 120 per hour per caller under `rl:submissions-proxy:`, failing open like the existing limiter.
- After finalize, edit or delete, mission evidence is evaluated for the submission's author.
- `uploadedBy` (`id`, `name`) is returned to the author and to staff, and is `null` to classmates.
- `GET /v1/topics/{id}/submissions/candidates?q=&cursor=` is staff-only; it returns active users who can read the topic (students and tutors with access, plus other staff), excluding the caller, matched on name with at least 2 characters, ordered by name, 20 per page, each with `id`, `name`, `groups` and `staff`.
- On the Demonstrations page staff see an *Upload for* field, **Myself** by default or **Someone else** with a searchable picker; students never see it.
- With someone else selected, the visibility switch is replaced by a line saying the upload is private and only that person can share it, and the submit button names the person.
- A quota refusal on a proxy upload shows the target's usage and limit.
- After a proxy upload the uploader sees a notice naming the owner; the file appears in *All*, not in the uploader's *Mine*.
- The owner's card and the staff card show *Uploaded by ⟨name⟩* when someone else sent the file.
- Every new string exists in both dictionaries.

---

## 3. Acceptance Criteria

- [ ] After the migration, `topic_submissions` has a nullable `uploaded_by` referencing `users(id)` with `ON DELETE SET NULL`; existing rows hold `NULL`.
- [ ] Presign with `onBehalfOf` by a student or a tutor answers `403`; with `visibility: 'shared'` answers `400 SUBMISSION_PROXY_PRIVATE_ONLY`; naming a missing, inactive or no-access user answers `404`.
- [ ] A successful proxy presign stores `author_id` = target, `uploaded_by` = caller, `visibility = 'private'`, and a key starting with `submissions/{targetId}/`.
- [ ] The target's quota counts the row and the uploader's does not; an over-quota target answers `409 SUBMISSION_QUOTA` with the target's `used` and `limit`.
- [ ] The uploader finalizes the row (`200`); on the `ready` row the uploader's PATCH and DELETE answer `403`; the uploader's DELETE on a `pending` row answers `204`.
- [ ] A student enrolled in a mission with a `submissions_on_topic` step on the topic has the step credited by a proxy upload, and the `xp_events` rows carry the student's id.
- [ ] The 121st proxy presign within an hour answers `429`; 31 own presigns still answer `429` on the 31st, independently.
- [ ] `uploadedBy` is populated in `scope=mine` for the owner and in `scope=all` for staff, and is `null` in `scope=class`.
- [ ] The candidates route answers `403` to a student, `404` on a draft or archived topic, and never returns the caller, an inactive user or a student without access; it returns other staff with `staff: true`.
- [ ] The existing submission tests pass unmodified.
- [ ] In the browser, at desktop and phone widths, a content creator uploads for a student and the student then sees the file in *Mine*, private, with *Uploaded by ⟨name⟩*.
- [ ] `check-i18n-coverage` passes and `dict-en.ts` / `dict-pt.ts` keep identical keys.
- [ ] `make lint`, `make test-api` and `make test-web` pass.
- [ ] No diff outside the scope declared in the guardrail.

---

## 4. Specific Stack

- **Backend:** Cloudflare Workers + Hono; per-request adapters in `buildApp(env)`; `SubmissionsController` returns `ControllerResult<T>`; a second `KvRateLimiter` in `container.ts`; keyset cursor from `routes/_shared/cursor.ts`; D1 migration with a single `ALTER TABLE … ADD COLUMN`.
- **Shared:** `ports/i-submission-repository.ts`, `ports/i-enrollment-repository.ts`, `types/entities.ts`.
- **Frontend:** Next.js 15 App Router, React 19, Tailwind CSS v4; `src/lib/submissions-api.ts`; both i18n dictionaries; `check-i18n-coverage.js`.
- **Tests:** Vitest + `@cloudflare/vitest-pool-workers` (API); Vitest + RTL (web); the `qa` skill for the browser pass.

---

## 5. Task Breakdown

| # | Task File | Phase | Team | Status |
|---|-----------|-------|------|--------|
| 01 | [Uploaded-by column, ports and repository](./01-uploaded-by-schema-and-repository.task.md) | 1 | Backend | ☐ Open |
| 02 | [Proxy presign, uploader finalize and author-keyed mission hook](./02-proxy-presign-and-uploader-rights.task.md) | 1 | Backend | ☐ Open |
| 03 | [Upload candidates route](./03-upload-candidates-route.task.md) | 1 | Backend | ☐ Open |
| 04 | [Upload for someone else on the Demonstrations page](./04-upload-for-field-and-picker.task.md) | 2 | Frontend | ☐ Open |
| 05 | [Documentation and closeout](./05-docs-and-closeout.task.md) | 3 | Backend | ☐ Open |

Dependency graph:

```
01 ──► 02 ──┐
            ├──► 04 ──► 05
03 ─────────┘
```

**Recommended execution order:** `01` → `02` → `03` → `04` → `05`. `03` is independent of
`01` and `02` and may run in parallel with them.

Each task is intended to land as an independent PR with `make lint`,
`make test-api`, and `make test-web` passing.

---

## 6. Decisions recorded (from RFC 0027 "Resolved Decisions")

1. **`tutor` does not get proxy upload** (raphaelsilva, 2026-12-03) — only `admin` and `content_creator`; a tutor remains a student here, as in RFC 0020 §7.
2. **Staff are valid targets, in both directions** (raphaelsilva, 2026-12-03) — one colleague often records another; the picker lists them and the API accepts them under the same private-only rule.
3. **The proxy presign ceiling is 120 per hour per staff member** (raphaelsilva, 2026-12-03) — separate from the caller's own 30 per hour.
4. **A proxy upload is always `private`** — only the owner shares; the uploader gets no visibility control.
5. **Rewards flow as if the owner had uploaded** — no "keepsake only" mode (RFC Alternative 5); staff can already close a `manual_check` step, so this grants no new authority.
6. **No uploader rights on a `ready` row and no undo window** — a wrong-target upload is fixed by the owner deleting it or an admin removing it; XP already granted stays (RFC Alternatives 3 and 6, deferred).
7. **The migration number is taken when its task opens** — `0034` today (M32 took `0033`); M29 and M30 may claim it first.

---

## 7. Definition of Done (milestone level)

- [ ] All tasks marked Done with every acceptance box checked.
- [ ] All milestone-level acceptance criteria in §3 pass.
- [ ] `make lint`, `make test-api`, and `make test-web` pass green.
- [ ] Closeout note written at `./closeout-analysis.md`.
- [ ] RFC 0027 status set to `Implemented` in its header and
      `docs/product/RFCs/README.md`; deferred items remain backlog.
- [ ] No diff outside the scope declared in the guardrail.
