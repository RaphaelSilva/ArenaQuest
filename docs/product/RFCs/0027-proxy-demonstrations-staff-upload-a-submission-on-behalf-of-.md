# RFC 0027: Proxy demonstrations: staff upload a submission on behalf of a student

**Date:** 2026-12-03
**Status:** Draft
**Author:** raphaelsilva
**Affected:**
- `apps/api/migrations/0034_add_submission_uploaded_by.sql` (new — `topic_submissions.uploaded_by`)
- `packages/shared/ports/i-submission-repository.ts` (`uploadedBy` / `uploadedByName` on the record, `uploadedBy` on `CreatePendingSubmission`)
- `packages/shared/ports/i-enrollment-repository.ts` (new `listUsersWithTopicAccess` — the student picker's query)
- `packages/shared/types/entities.ts` (`Entities.Engagement.Submission` gains `uploadedBy`)
- `apps/api/src/adapters/db/d1-submission-repository.ts` (write and read the new column)
- `apps/api/src/adapters/db/d1-enrollment-repository.ts` (implement the picker query)
- `apps/api/src/controllers/submissions.controller.ts` (`presign` accepts `onBehalfOf`; the uploader may finalize and cancel a pending row; new `candidates`)
- `apps/api/src/routes/submissions.router.ts` (body field, new candidates route, mission hook keyed on the **author**)
- `apps/api/src/container.ts` (a second presign limiter for proxy uploads)
- `apps/api/src/openapi/components/entities.ts` (schemas)
- `apps/web/src/lib/submissions-api.ts` (`onBehalfOf`, `candidates`)
- `apps/web/src/components/catalog/submissions/UploadForm.tsx` (the *Upload for* selector)
- `apps/web/src/components/catalog/submissions/StudentPicker.tsx` (new)
- `apps/web/src/components/catalog/submissions/{SubmissionCard,StaffSubmissionCard,MineTab}.tsx` (the *Uploaded by* line, the post-upload notice)
- `apps/web/src/i18n/dict-en.ts`, `apps/web/src/i18n/dict-pt.ts` (new keys)
- `CLAUDE.md`, `docs/product/RFCs/0020-student-submissions.md` (document the proxy path; fix the stale "staff get `403` on presign" line)

---

## Summary

On the *Demonstrations* page of a topic, a logged-in `admin` or `content_creator` can upload a
file **for a student**, next to the upload for themselves that already exists. The row is the
student's in every respect — author, storage prefix, quota, visibility, mission evidence, XP —
and one new nullable column, `uploaded_by`, records who actually sent it. A proxy upload is
always created `private`: only the student can share it. Nothing else about submissions
changes.

## Motivation

In a dojo the phone that records a kata is usually the instructor's. Today that recording can
only reach the platform if the instructor sends the file to the student by some other channel
and the student uploads it — which, for a child or a student without a device at hand, mostly
means it never arrives, and the mission step it would have satisfied stays open.

| Case | Today | With this RFC |
|---|---|---|
| Instructor films a student in class and wants it on the student's record | Send the file outside the platform; the student uploads it | Instructor picks the student and uploads from the same page |
| The upload should count for the student's mission step and XP | Only if the student uploads it | Counts exactly as if the student had uploaded it |
| The student should control whether the class sees the video | Student's choice at upload | Lands `private`; only the student can share |
| Staff upload their **own** demonstration | Already supported (RFC 0020 §7, amended 2026-10-01) | Unchanged — it is the selector's default |
| Student wonders where a video came from | — | The card shows *Uploaded by ⟨name⟩* |

## Goals & Non-Goals

**Goals**
- `admin` and `content_creator` can start an upload for another user from the existing
  *Demonstrations* page, with the existing form.
- The submission belongs to the student: `author_id`, the `submissions/{authorId}/` key, both
  quotas, every listing and every later action are the student's.
- A proxy upload is created `private`, and the uploader has no way to share it.
- Mission evidence and rewards flow to the **student**, through the hook that already runs at
  finalize.
- `uploaded_by` is stored and shown to the student and to staff.

**Non-Goals**
- **Any change to staff uploading for themselves.** It works today and stays as it is.
- **Staff as mission participants.** `auto` enrollment still skips `admin` and
  `content_creator` (RFC 0022); a staff member's own upload earns nothing new.
- **`tutor` uploading for students.** A tutor remains a student here (RFC 0020 §7); decided,
  see Resolved Decisions.
- **Uploader rights after the upload.** Once `ready`, the uploader has no more power over the
  row than any other staff member — no edit, no move, no delete.
- **Bulk upload** (one file per student for a whole class in one action).
- **Notifying the student** — there is no notification system yet.
- **An accept step** before the file becomes the student's (Alternative 3).

## Current State (for reference)

- **Presign always authors as the caller.** `submissions.controller.ts` `presign` builds
  `storageKey = submissions/${caller.userId}/…` and inserts `authorId: caller.userId`; the body
  (`PresignSubmissionInput`) has no way to name anyone else.
- **Staff already upload for themselves.** `presign` applies "the same gate — for them
  published and not archived — and the same limits as a student" (comment citing RFC 0020 §7,
  amended 2026-10-01). `CLAUDE.md` still says staff "get `403` on presign"; that line is stale.
- **Finalize, edit and delete are author-only.** `findOwn` answers `404` to a student and `403`
  to staff when `record.authorId !== caller.userId`.
- **The mission hook is keyed on the caller.** `submissions.router.ts` calls
  `runMissionHook(slice, { kind: 'submission', userId: c.get('user').sub, … })` after finalize,
  edit and delete. Correct while caller and author are always the same person.
- **The quota lives in the insert.** `D1SubmissionRepository.createPending` checks the
  per-topic count and per-author bytes in the same `INSERT … SELECT … WHERE`, keyed on
  `author_id`.
- **Presign is rate limited per caller**: `rl:submissions:`, 30 per hour (`container.ts`).
- **No user lookup is open to a content creator.** `/v1/admin/users/*` is `ADMIN`-only, and
  `IEnrollmentRepository` resolves user → topics (`getEffectiveAccessTopicIds`), not
  topic → users.
- **The page.** Since RFC 0028 (M32) *Demonstrations* is a tab of the topic shell, still at
  `/catalog/[id]/submissions`. `SubmissionsPage.tsx` gives staff the tabs *All* and *Mine*; `MineTab` hosts
  `UploadForm`, which has file, title, description and a visibility switch.

## Proposed Design

### 1. Schema

```sql
-- Migration 0034: who actually sent the file, when it was not its author.
-- NULL = the author uploaded it. ON DELETE SET NULL, like moderated_by / removed_by:
-- deleting a staff account must not fail on, or delete, a student's submission.
ALTER TABLE topic_submissions ADD COLUMN uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL;
```

No index: nothing lists by uploader. `SubmissionRecord` gains `uploadedBy: string | null` and
`uploadedByName: string | null` (a `LEFT JOIN users`, as `removedByName` is resolved today).

### 2. Presign for someone else

`POST /v1/topics/{id}/submissions/presign` accepts one new optional field:

```ts
interface PresignSubmissionInput {
  // …existing fields
  /** Proxy upload: the user who will own the submission. Staff only. */
  onBehalfOf?: string;
}
```

`onBehalfOf` absent, or equal to the caller's id, is today's path, untouched. Otherwise, in
this order:

| Check | Failure |
|---|---|
| Caller is `admin` or `content_creator` | `403 Forbidden` |
| `visibility` is absent or `private` | `400 SUBMISSION_PROXY_PRIVATE_ONLY` |
| Target user exists, is active, and the topic is readable **by the target** — the catalog gate evaluated with the target's id and roles | `404 NotFound` |
| Proxy rate limit (§4) | `429 TooManyRequests` |
| Type and size, as today | `400` / `422 FileTooLarge` |
| Quota-guarded insert, on the **target's** counts | `409 SUBMISSION_QUOTA` (`reason`, `used`, `limit` — the target's) |

The row is written with `author_id = target`, `uploaded_by = caller`, `visibility = 'private'`
and `storage_key = submissions/{target}/{uuid}-{name}`. `createPending` needs no new SQL logic —
the quota subqueries already key on `author_id` — only the extra column in the insert.

Evaluating the gate for the target is what keeps the rule "a student never holds a submission
on a topic they cannot read" true: staff bypass the access set for themselves, and must not be
able to lend that bypass to a student.

### 3. Finishing and cancelling the upload

The browser that holds the file is the uploader's, so the uploader must be able to complete
what they started — and nothing more:

- **Finalize**: allowed when `record.authorId === caller.userId` **or**
  `record.uploadedBy === caller.userId`. The topic gate at finalize is evaluated for the
  caller, as today.
- **Delete**: the uploader may delete the row **only while it is `pending`** — that is the
  form's *Cancel*, which aborts the PUT and deletes the pending row. On a `ready` row the
  uploader gets the usual staff `403`.
- **Edit, move, share**: author only, unchanged.

`findOwn` grows one branch for this; every other path keeps its current answer.

### 4. Rate limit

Thirty presigns an hour is right for one student and wrong for an instructor uploading a
class. Proxy presigns use a second limiter, `rl:submissions-proxy:`, keyed on the caller,
**120 per hour**, with the same fail-open behaviour. The caller's own 30 per hour is not
consumed by proxy uploads. The student's quotas still bound storage.

### 5. Missions and rewards

After a successful finalize, edit or delete the router calls the mission hook with the
**record's author**, not the caller:

```ts
if (result.ok) await runMissionHook(slice, { kind: 'submission', userId: result.data.authorId, topicIds: [id] });
```

For the delete route, which returns no body, the controller returns the deleted record's
`authorId` alongside the result. With that one change a proxy upload satisfies
`submissions_on_topic` for the student and grants the step and mission rewards exactly as a
self-upload does. No mission rule, evidence query or reward key changes: they all read
`author_id`.

### 6. Who sees `uploaded_by`

`Submission` gains `uploadedBy: { id: string; name: string | null } | null`, populated for the
**author** and for **staff**, and `null` in the `class` scope — a classmate looking at a shared
video has no use for who held the phone.

A `pending` proxy row is visible to its author (as every pending row is) and so appears in the
student's *Mine* as an interrupted upload if the instructor's browser dies mid-way. The student
may delete it; otherwise the daily sweep does after 24 h. No new state.

### 7. The student picker

```
GET /v1/topics/{id}/submissions/candidates?q=<text>&cursor=
```

Staff only (`403` otherwise); the topic must be published and not archived (`404`). Returns
every active user who can read the topic — students and tutors whose effective access set
contains it, plus the other `admin` and `content_creator` accounts, who read any published
topic — except the caller, whose name matches `q` (minimum 2 characters, case-insensitive substring), ordered by name, pages of 20, keyset
cursor (`routes/_shared/cursor.ts`):

```ts
{ data: Array<{ id: string; name: string; groups: string[]; staff: boolean }>, nextCursor: string | null }
```

A colleague is a valid target in both directions (an admin for a content creator and the
reverse): one staff member often films another. `staff` lets the picker label those rows. The
set the picker lists is exactly the set §2 accepts.

`groups` disambiguates homonyms without exposing e-mail addresses to a content creator. It is
backed by a new `IEnrollmentRepository.listUsersWithTopicAccess(topicId, { q, page })` — the
reverse of the recursive CTE behind `getEffectiveAccessTopicIds`: the topic's ancestors, joined
to user grants and group grants, unioned with the staff roles. It sits on the submissions router, not under
`/v1/admin/users`, which is `ADMIN`-only. The response carries `Cache-Control: private,
no-store` like the rest of the router.

### 8. Frontend

All on the existing *Demonstrations* tab of the topic page (`/catalog/[id]/submissions`), in
the existing form:

- **`UploadForm`** — for staff only, a first field *Upload for*: **Myself** (default) or
  **Someone else**, the latter revealing `StudentPicker` (a combobox over the candidates
  endpoint, debounced, keyboard-navigable). Students never see the field.
- With someone else selected, the visibility switch is replaced by a line of text — *"Private.
  Only ⟨name⟩ can share it."* — and the button reads *Upload for ⟨name⟩*, so the target is
  named on the control that commits it.
- The client's quota preflight is skipped for a proxy upload (the summary describes the
  caller); type and size preflight stay. A `409 SUBMISSION_QUOTA` is rendered with the
  student's `used` / `limit` from the response.
- After a proxy upload, `MineTab` shows *"Sent to ⟨name⟩'s demonstrations"* and the list is
  not reloaded — the file is not the caller's. It appears in *All*.
- **`SubmissionCard`** (the student's view) and **`StaffSubmissionCard`** show *Uploaded by
  ⟨name⟩* when `uploadedBy` is set.
- Every string goes through `dict-en.ts` / `dict-pt.ts`.

## Alternatives Considered

1. **Staff impersonation ("act as student").** One switch would cover uploads and everything
   else. *Rejected*: it hands staff the student's whole session — sharing, notes, deleting —
   and erases the audit trail this RFC exists to keep.
2. **A one-time upload link or QR code the student's account issues.** No role change and
   authorship stays literal. *Rejected for now*: it needs the student's device in the room,
   which is the constraint that motivates the feature.
3. **An accept step** — the upload waits until the student accepts it, and only then counts.
   *Deferred*: it protects against a wrong-student upload, but it adds a state, a queue and a
   delay to a flow whose point is that it needs nothing from the student. Revisit if
   mis-attributed uploads turn out to be common.
4. **A separate `class_recordings` table.** Clean separation from student uploads. *Rejected*:
   the requirement is that the file behaves as a submission in every way — quota, sharing,
   missions — and a second table would have to re-implement all of it.
5. **A proxy upload that earns no evidence** (a keepsake only). *Rejected*: the decided rule is
   that rewards flow as if the student had uploaded. Staff can already close a `manual_check`
   step by hand, so this grants them no new authority.
6. **An undo window for the uploader** (delete within N minutes of `ready`). *Deferred*: the
   student can delete, and an admin can remove. Kept out to honour "leave everything else as
   it is".

## Implementation Plan

Total: **~3 dev days**, two shippable phases plus docs.

### Phase 1 — API (~1.5 days)
- Migration 0034 (`0033` went to RFC 0028's media columns; take the next free number when
  the task opens); port, record and entity fields; repository read/write.
- `presign` with `onBehalfOf` (§2), the proxy limiter (§4), `findOwn` for the uploader (§3),
  the hook keyed on the author (§5), `uploadedBy` redaction per scope (§6).
- `listUsersWithTopicAccess` and the candidates route (§7); OpenAPI schemas.
- Vitest: each row of the §2 table; uploader finalizes; uploader cannot edit, share or delete a
  `ready` row; quota counted on the student; a student's `submissions_on_topic` step closes
  from a proxy upload; candidates lists students with access and other staff, and excludes the caller, inactive
  users and students without access; a proxy upload for a staff colleague succeeds.

Ships alone: the API accepts proxy uploads, and no client sends `onBehalfOf` yet.

### Phase 2 — Web (~1 day)
- `StudentPicker`, the *Upload for* field, the private-only line, notices and the *Uploaded
  by* line (§8); both dictionaries; component tests; a QA pass at desktop and phone widths.

### Phase 3 — Docs (~0.5 day)
- `CLAUDE.md` (submissions paragraph: the proxy path, and the corrected staff-presign
  sentence), RFC 0020 §7 amendment note, demo seed left untouched (`uploaded_by` is nullable).

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| Upload attached to the wrong student; rewards are write-once, so XP granted is never taken back | The submit button names the student; the picker shows groups; the student or an admin can delete the file. The stray XP is accepted — staff can already grant a step by `manual_check` |
| Staff can fill a student's quota (10 per topic, 1 GiB) | The student can delete; `uploaded_by` shows who did it; the proxy limiter bounds the rate |
| The mission hook keeps using the caller somewhere and silently credits the staff member, or no one | §5 is covered by a test that asserts the *student's* step closes; staff are not enrolled, so a miss would show as "no evidence" |
| The candidates endpoint lets a content creator enumerate students | Only names and group names, only users with access to a topic the caller can already see the submissions of, minimum 2 characters, paginated; staff already read `authorName` on every submission |
| A stranded `pending` row shows up in the student's *Mine* | Existing behaviour for interrupted uploads: deletable by the author, swept after 24 h |
| The student does not know a video was added | *Uploaded by ⟨name⟩* on the card; notifications are out of scope |
| A minor's video is uploaded by an adult without the student acting | It lands `private` and cannot be shared by anyone but the student; this matches what staff may already see |

## Success Criteria

- A content creator uploads a video for a student from `/catalog/{id}/submissions`; it appears
  in the student's *Mine* as `private` with *Uploaded by ⟨name⟩*, and in the staff *All* tab.
- The object's key starts with `submissions/{studentId}/`, and the student's quota line counts
  it; the uploader's does not.
- `onBehalfOf` with `visibility: 'shared'` is `400`; sent by a student or a tutor it is `403`;
  naming a student without access to the topic is `404`.
- A student enrolled in a mission with a `submissions_on_topic` step on that topic has the step
  credited by the proxy upload, and the reward rows are the student's.
- The uploader gets `403` on PATCH and on DELETE of the `ready` row.
- A staff upload with no `onBehalfOf` behaves byte-for-byte as before (existing tests pass
  unmodified).
- `check-i18n-coverage` passes; the two dictionaries keep identical keys.

## Open Questions

None — see Resolved Decisions.

## Resolved Decisions

- **2026-12-03 — `tutor` does not get proxy upload** (raphaelsilva). Only `admin` and
  `content_creator` may upload for a student; a tutor remains a student here, as in RFC 0020 §7.
- **2026-12-03 — Staff are valid targets** (raphaelsilva). An `admin` or `content_creator` may
  upload for a staff colleague as well as for a student, since one colleague often records
  another. The picker lists them and the API accepts them; the same private-only rule applies.
- **2026-12-03 — The proxy presign ceiling is 120 per hour per staff member** (raphaelsilva).

## References

- Relevant code: `apps/api/src/controllers/submissions.controller.ts` (`presign`, `finalize`,
  `findOwn`, `isTopicReadable`), `apps/api/src/routes/submissions.router.ts` (mission hook
  calls), `apps/api/src/adapters/db/d1-submission-repository.ts` (`createPending`),
  `apps/api/migrations/0030_create_topic_submissions.sql`, `apps/api/src/container.ts`
  (`submissionRateLimiter`), `apps/web/src/components/catalog/submissions/UploadForm.tsx`,
  `apps/web/src/components/catalog/submissions/SubmissionsPage.tsx`
- Related RFCs: RFC 0020 (student submissions — the table, quotas, visibility and staff rules
  this extends), RFC 0022 (mission requirements — `submissions_on_topic` evidence and the hook)
