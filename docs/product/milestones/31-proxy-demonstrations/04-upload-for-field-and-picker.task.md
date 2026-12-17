# Task 04 — Frontend: Upload for someone else on the Demonstrations page (Phase 2)

**Status:** 📝 Open
**Milestone:** [31 — Proxy demonstrations](./milestone.md)
**RFC:** [RFC 0027](../../RFCs/0027-proxy-demonstrations-staff-upload-a-submission-on-behalf-of-.md)
**Team:** Frontend Web
**Depends On:** [Task 02](./02-proxy-presign-and-uploader-rights.task.md), [Task 03](./03-upload-candidates-route.task.md)

## Summary

Puts the proxy upload on the existing *Demonstrations* page. In the upload form, an `admin` or
`content_creator` sees a first field, *Upload for*, with **Myself** selected by default and
**Someone else** revealing a searchable picker over the candidates route. With someone chosen,
the visibility switch gives way to a line saying the upload is private and only that person can
share it, the submit button names them, and the upload runs through the same presign, PUT and
finalize with `onBehalfOf` set. Afterwards the uploader sees a notice naming the owner, and
wherever a submission was sent by someone else its card says *Uploaded by ⟨name⟩* — on the
owner's card and on the staff card. Students see no new control.

## Dependencies

- [Task 02](./02-proxy-presign-and-uploader-rights.task.md) — the presign field, the uploader's
  finalize and cancel, and `uploadedBy` on the responses.
- [Task 03](./03-upload-candidates-route.task.md) — the candidates route the picker calls.
- Extends `apps/web/src/lib/submissions-api.ts` and the existing `UploadForm`, `MineTab`,
  `SubmissionCard` and `StaffSubmissionCard`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/lib/submissions-api.ts` and the regenerated `apps/web/src/lib/api-types.gen.ts`
    — `onBehalfOf` on presign, the `candidates` call, `uploadedBy` on the types.
  - `apps/web/src/components/catalog/submissions/{UploadForm,MineTab,SubmissionCard,StaffSubmissionCard}.tsx`.
  - `apps/web/src/components/catalog/submissions/StudentPicker.tsx` — new.
  - `apps/web/src/components/catalog/submissions/submission-errors.ts` — the new error code.
  - `apps/web/src/components/catalog/submissions/__tests__/**` — tests and fixtures.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (and `types.ts` if keys are typed).
- **Same page, same form.** *Demonstrations* is a tab of the topic shell since M32; this task
  adds no route, tab or dialog, and does not touch the shell; `SubmissionsPage` and the tab set are
  not changed.
- **Staff only.** The field renders for `admin` and `content_creator`; a student or a tutor
  gets the form exactly as it is today.
- **Quota preflight.** The summary describes the caller, so the client-side quota check is
  skipped for a proxy upload; type and size checks stay. A `409 SUBMISSION_QUOTA` is rendered
  with the `used` and `limit` from the response, worded for the chosen person.
- **Picker.** Debounced, fires from 2 characters, loads further pages on demand, shows name and
  groups, marks staff rows, and is a keyboard-operable combobox with proper roles and labels.
- **i18n.** No hardcoded user-facing string; both dictionaries keep identical keys;
  `check-i18n-coverage.js` must pass.
- **Responsive & accessible.** Usable at phone width with the sticky upload bar; the chosen
  person's name is part of the submit button's accessible name.
- **Cloud-agnostic.** The UI calls the existing client only.

## Scope

In:
- Client: `onBehalfOf` on presign, the `candidates` call with its cursor, `uploadedBy` on the
  submission types.
- `StudentPicker`: search, results, loading, empty and error states, selection and clearing.
- `UploadForm`: the *Upload for* field, the private-only line in place of the visibility
  switch, the button label, the skipped quota preflight, the proxy quota error, and *Cancel*
  deleting the pending proxy row.
- `MineTab`: the notice naming the owner after a proxy upload, with no reload of the caller's
  own list or quota line.
- `SubmissionCard` and `StaffSubmissionCard`: the *Uploaded by ⟨name⟩* line when `uploadedBy`
  is set.
- Dictionary keys in both languages.
- Component tests: the field is absent for a student and present for staff; the default
  upload sends no `onBehalfOf`; choosing someone sends it and never sends `shared`; the
  private-only line replaces the switch; the notice names the owner; the quota error shows the
  owner's numbers; both cards render the *Uploaded by* line only when set.

Out:
- Any backend change — Tasks 01 to 03.
- Bulk upload, a recent-people shortcut, notifying the owner.
- Any change to the *All* tab's listing or to the per-student staff list beyond the card line.

## Acceptance Criteria

- [ ] A student and a tutor see the upload form with no *Upload for* field.
- [ ] Staff see *Upload for* with **Myself** selected; uploading as-is issues a presign without
      `onBehalfOf` and behaves as before.
- [ ] Choosing **Someone else**, typing 2 or more characters and picking a result issues a
      presign carrying that user's id and no `shared` visibility.
- [ ] With someone chosen, the visibility switch is not rendered, the private-only line is, and
      the submit button names the person.
- [ ] After a proxy upload the notice names the owner, the file is absent from the uploader's
      *Mine*, and present in *All* with *Uploaded by ⟨uploader⟩*.
- [ ] The owner, signed in, sees the file in *Mine* as private with *Uploaded by ⟨name⟩*.
- [ ] A `409 SUBMISSION_QUOTA` on a proxy upload shows the owner's `used` and `limit`.
- [ ] *Cancel* during a proxy upload aborts the PUT and removes the pending row.
- [ ] No hardcoded user-facing string; the new keys exist in both `dict-en.ts` and
      `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] The picker is keyboard-operable and the form is usable at phone width.
- [ ] Changed files lint clean; `make test-web` green for the affected component tests.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev` with the local seed; as a content creator open a topic's Demonstrations page,
   upload for yourself, then for a student, then for a staff colleague.
2. Sign in as the student and confirm the file, its privacy and the *Uploaded by* line; share
   it and confirm the uploader could not have.
3. Exercise the errors: an over-quota student, a search with no results, a cancelled upload.
4. Toggle `NEXT_PUBLIC_LANGUAGE` between `pt` and `en`; confirm every new label translates.
5. `make test-web` and `check-i18n-coverage.js`.
6. Run the `qa` skill pass at desktop and phone widths.
7. `git diff --stat` confirms only scope-guardrail files changed.
