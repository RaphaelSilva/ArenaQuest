# Task 07 — Frontend: Parity pass (Phase 4)

**Status:** ✅ Done — topic-linking steps verified with stubbed link endpoints only (pre-existing API defect, see milestone §3)
**Milestone:** [34 — Tasks backoffice redesign: one page per task](./milestone.md)
**RFC:** [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md)
**Team:** Frontend Web
**Depends On:** [Task 06](./06-start-screen-replaces-the-list.task.md)

## Summary

Prove that nothing was lost and that the two menus now match. Each of the 16 rows of RFC 0030 *Capability parity* gets at least one web test whose name carries its row number, the whole flow is walked in a real browser at 390 px and at 1280 px as both staff roles, a topic page and a task page are compared side by side, and the milestone's own acceptance criteria are confirmed one by one. Gaps found here are fixed here, inside the milestone's guardrail.

## Dependencies

- [Task 06](./06-start-screen-replaces-the-list.task.md) — every screen is in place.
- RFC 0030 § *Capability parity* — the list of 16 rows — and the milestone's §3.
- The `qa` skill's browser runner and `.envs.test` accounts for the two widths.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - Test files under `apps/web/src/app/(protected)/admin/tasks/**`, `apps/web/src/components/admin/tasks/**`, `apps/web/src/components/admin/shared/**` and `apps/web/src/context/__tests__/`.
  - Fixes for defects found, only in files the milestone's guardrail already lists.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` — only if a fix needs a label.
  - `docs/product/milestones/34-tasks-backoffice-redesign-one-page-per-task/**` and RFC 0030's status line with its row in the RFC index — the parity results and the closeout.
- **One row, one named test.** A test covering row *N* has `parity #N` in its name, so a search for that text finds the proof; a row already covered by an earlier task's test is renamed, not duplicated.
- **Touch targets are measured, not assumed.** The browser run records the size of every control it uses at 390 px; M33 found controls under 44 px only at this step.
- **No new feature.** A missing capability is a defect to fix; a wish is a backlog item.
- **The browser run targets localhost only**, with the accounts from `.envs.test`; findings are recorded with the width, the role and the step.
- **The side-by-side comparison is part of the result**: header, tab bar, menus, dialogs and save bar of a topic page and a task page, at both widths.
- **No backend change.** The screens call the existing admin task and topic routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.

## Scope

In:
- The mapping of the 16 parity rows to tests, recorded as a table in the milestone folder's closeout note.
- Tests added or renamed until every row is covered.
- A browser run as `admin` and as `content_creator` at 390 px and 1280 px, covering: create a task, edit and save its content, add, reorder and delete stages, link a topic to the task and to a stage, a refused publish and a successful one, archive and return to draft.
- The file-size check for `admin/tasks/` and `components/admin/tasks/`.
- Fixes for defects found, each with a test.
- The milestone's §3 and §7 boxes ticked with a note where a criterion was met differently, and the task table's statuses brought up to date.

Out:
- Any capability the old screen did not have.
- Any backend change.
- Applying the pattern to another menu.

## Acceptance Criteria

- [x] Searching the web tests for `parity #` finds every number from 1 to 16 at least once, and all of those tests pass.
- [x] The closeout note lists each parity row with its test file.
- [ ] At 390 px, as `admin`: creating a task, adding and reordering stages, linking a topic and publishing each complete with no horizontal page scroll and with every measured control at least 44 px. _Open: every flow completes against the real API except linking a topic, which completes only with the link endpoints stubbed (API defect `topicNodeIds` vs `topicIds`, outside the guardrail); sizes and overflow are measured and met._
- [ ] At 1280 px the same flows complete, and no screen scrolls sideways. _Open: every flow completes against the real API except linking a topic, which completes only with the link endpoints stubbed (API defect `topicNodeIds` vs `topicIds`, outside the guardrail); sizes and overflow are measured and met._
- [ ] As `content_creator`: the same flows complete, publishing included. _Open: every flow completes against the real API except linking a topic, which completes only with the link endpoints stubbed (API defect `topicNodeIds` vs `topicIds`, outside the guardrail); sizes and overflow are measured and met._
- [x] A task address pasted into a new browser tab opens that task on the same tab of the page.
- [x] A topic page and a task page show the same header, tab bar, menus, dialogs and save bar at both widths.
- [x] No source file under `admin/tasks/` or `components/admin/tasks/` exceeds about 300 lines.
- [x] `git diff` against the milestone's base shows no change under `apps/api/**` or `packages/shared/**`, nor to `apps/api/openapi.json` or `apps/web/src/lib/api-types.gen.ts`.
- [x] `check-i18n-coverage.js` passes with identical keys in both dictionaries.
- [x] `make lint`, `make test-api` and `make test-web` pass.
- [x] Changed files lint clean; `make test-web` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. List the parity rows and search the tests for `parity #`; write the missing ones and rename the existing ones.
2. `make dev`; run the `qa` skill's browser runner at 390 px and 1280 px as `admin` and as `content_creator` over the flows above, measuring each control used; record each finding.
3. Fix what was found, with a test each, and re-run the affected flow.
4. Open a topic page and a task page side by side at both widths and compare the shared pieces.
5. Count lines of the source files under the two task directories.
6. `make lint`, `make test-api`, `make test-web` and `check-i18n-coverage.js`.
7. Tick the milestone's §3 and §7, write the closeout note, and `git diff --stat` to confirm only scope-guardrail files changed.
