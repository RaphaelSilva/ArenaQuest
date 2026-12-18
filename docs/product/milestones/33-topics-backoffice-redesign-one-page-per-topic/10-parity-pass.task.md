# Task 10 — Frontend: Parity pass (Phase 5)

**Status:** 📝 Open
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 07](./07-media-actions-at-phone-width.task.md), [Task 08](./08-start-screen-replaces-the-tree.task.md), [Task 09](./09-links-that-open-the-topic.task.md)

## Summary

Prove that nothing was lost. RFC 0029 promises that every action of the old screen still exists in the new ones; this task turns that promise into a checked list. Each of the 24 rows of *Capability parity* gets at least one web test whose name carries its row number, the whole flow is walked in a real browser at 390 px and at 1280 px, and the milestone's own acceptance criteria are confirmed one by one. Gaps found here are fixed here, inside the milestone's guardrail.

## Dependencies

- [Task 07](./07-media-actions-at-phone-width.task.md), [Task 08](./08-start-screen-replaces-the-tree.task.md) and [Task 09](./09-links-that-open-the-topic.task.md) — every screen and link is in place.
- RFC 0029 § *Capability parity* — the list of 24 rows — and the milestone's §3.
- The `qa` skill's browser runner and `.envs.test` accounts for the two widths.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - Test files under `apps/web/src/app/(protected)/admin/topics/**`, `apps/web/src/components/admin/topics/**`, `apps/web/src/components/admin/__tests__/` and `apps/web/src/context/__tests__/`.
  - Fixes for defects found, only in files the milestone's guardrail already lists.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` — only if a fix needs a label.
  - `docs/product/milestones/33-topics-backoffice-redesign-one-page-per-topic/**` and RFC 0029's status line — the parity table's results and the closeout.
- **One row, one named test.** A test covering row *N* has `parity #N` in its name, so a search for that text finds the proof; a row already covered by an earlier task's test is renamed, not duplicated.
- **A row is covered at the level it lives.** A capability that differs by width (rows 18 and 19) has a test for each layout.
- **No new feature.** A missing capability is a defect to fix; a wish is a backlog item.
- **The browser run targets localhost only**, with the accounts from `.envs.test`; findings are recorded with the width, the role and the step.
- **i18n.** `check-i18n-coverage.js` passes and both dictionaries hold identical keys, with no key left unused by the screens of this milestone.

## Scope

In:
- The mapping of the 24 parity rows to tests, recorded as a table in the milestone folder's closeout note, with the test file for each row.
- Tests added or renamed until every row is covered.
- A browser run as `admin` and as `content_creator` at 390 px and 1280 px, covering: create a subtopic, move a topic to another parent, rename and reorder a media item, move a media item to another topic, publish as `admin`, and the refusal a content creator meets.
- The file-size check for `admin/topics/` and `components/admin/topics/`.
- Fixes for defects found, each with a test.
- The milestone's §3 and §7 boxes ticked with a note where a criterion was met differently, and the task table's statuses brought up to date.

Out:
- Any capability the old screen did not have.
- Any backend change.
- Performance work on very large trees — deferred (RFC 0029, *Alternatives §5*).

## Acceptance Criteria

- [ ] Searching the web tests for `parity #` finds every number from 1 to 24 at least once, and all of those tests pass.
- [ ] The closeout note lists each parity row with its test file.
- [ ] At 390 px, as `admin`: creating a subtopic, moving a topic to another parent, renaming and reordering a media item and moving it to another topic each complete with no horizontal page scroll and with controls of at least 44 px.
- [ ] At 1280 px the same flows complete, and no screen scrolls sideways.
- [ ] As `content_creator`: editing and saving content works, *Published* is not offered on a draft, and no screen offers a way to publish.
- [ ] A topic address pasted into a new browser tab opens that topic on the same tab of the page.
- [ ] No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.
- [ ] `git diff` against the milestone's base shows no change under `apps/api/**` or `packages/shared/**`, nor to `apps/api/openapi.json` or `apps/web/src/lib/api-types.gen.ts`.
- [ ] `check-i18n-coverage.js` passes with identical keys in both dictionaries.
- [ ] `make lint`, `make test-api` and `make test-web` pass; `node --test 'scripts/mcp/**/*.test.mjs'` passes.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. List the parity rows and search the tests for `parity #`; write the missing ones and rename the existing ones.
2. `make dev`; run the `qa` skill's browser runner at 390 px and 1280 px as `admin` and as `content_creator` over the flows above; record each finding.
3. Fix what was found, with a test each, and re-run the affected flow.
4. Count lines of the source files under the two topic directories.
5. `make lint`, `make test-api`, `make test-web`, `node --test 'scripts/mcp/**/*.test.mjs'`, and `check-i18n-coverage.js`.
6. Tick the milestone's §3 and §7, write the closeout note, and `git diff --stat` to confirm only scope-guardrail files changed.
