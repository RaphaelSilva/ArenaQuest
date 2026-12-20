# Task 06 — Frontend: Parity pass (Phase 4)

**Status:** 📝 Open
**Milestone:** [36 — Events backoffice redesign: one page per event](./milestone.md)
**RFC:** [RFC 0032](../../RFCs/0032-events-backoffice-redesign-one-page-per-event.md)
**Team:** Frontend Web
**Depends On:** [Task 05](./05-start-screen-and-create-dialog.task.md)

## Summary

Prove that nothing was lost. Map each of the 23 rows of RFC 0032 *Capability parity* to at least one web test whose name carries the row number, fill any gap with a test (or with the smallest fix inside the event screens), and run the browser checks at 390 px and 1280 px as `admin` and as `content_creator`. This task changes no behaviour it does not have to.

## Dependencies

- [Task 05](./05-start-screen-and-create-dialog.task.md) — every screen of the milestone exists.
- The `qa` skill's browser runner and the `.envs.test` accounts for both roles.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/events/**/__tests__/**` and `apps/web/src/components/admin/events/__tests__/**`.
  - `apps/web/src/app/(protected)/admin/events/**` and `apps/web/src/components/admin/events/**` — only a fix a parity test proves necessary.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` — only for such a fix.
  - `docs/architecture/web/design-system-spec.md` — only §7's opening line, which names the menus the pattern applies to.
- **One named test per row.** Each test title starts with `parity #N` (1–23), so a reviewer can list them.
- **Both roles.** Rows 16, 19 and 22 are tested as `content_creator` as well as `admin`.
- **The links in.** Row 21 is proven with the storage-browser and billing charge-dialog links, whose own tests stay unchanged.
- **Neighbours untouched.** The topic and task tests pass with no change to their assertions.
- **No backend change.** The screens call the existing admin event routes, and for `admin` the billing reads, through `useApiClient()`; `apps/api/**`, `packages/shared/**`, `apps/api/openapi.json` and `apps/web/src/lib/api-types.gen.ts` stay untouched.
- **Shared components, not forks.** Dialogs, menus, toasts, sections, the tab bar, the save bar and the unsaved-changes guard come from `apps/web/src/components/admin/shared/` (M34). A missing prop is added there, with a test, and the topic and task tests stay green; nothing is copied into `components/admin/events/`.
- **App Router conventions.** The admin event routes are client components; every dynamic route file declares the edge runtime, as the topic and task routes do. Add no server data fetching.
- **Access.** Every route keeps today's guard: `admin` and `content_creator`, anyone else sent to the dashboard.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Design reference.** No canvas (RFC 0032, R7): the topic pages (M33) and task pages (M34); design tokens only.
- **Touch targets.** Every interactive control is at least 44 px in both dimensions at phone width.
- **No new dependency.**
- **File size.** No source file under `admin/events/` or `components/admin/events/` exceeds about 300 lines.

## Scope

In:
- A parity test per row, and the fixes they expose inside the event screens.
- The browser run: create, date, restrict to a group, flyer, archive at 390 px; every tab at 1280 px; both roles.
- Ticking the milestone's §3 boxes this task proves.
- Adding *Eventos* to the menus `design-system-spec.md` §7 says the pattern applies to.

Out:
- New behaviour, restyling, or changes outside the event screens.
- Any backend change.

## Acceptance Criteria

- [ ] For each N in 1–23 at least one test titled `parity #N …` exists and passes.
- [ ] At 390 px: creating an event, setting its date, restricting it to a group, uploading a flyer and archiving it each finish with no horizontal page scroll and every control used at least 44 px.
- [ ] At 390 px the content creator's tab bar shows its four tabs with no sideways scroll.
- [ ] At 1280 px no event screen scrolls sideways.
- [ ] The topic and task test suites pass unchanged.
- [ ] `design-system-spec.md` §7 names *Eventos* among the menus the pattern applies to.
- [ ] No source file under `admin/events/` or `components/admin/events/` exceeds about 300 lines, tests excluded.
- [ ] `apps/api/**`, `packages/shared/**`, `apps/api/openapi.json` and `apps/web/src/lib/api-types.gen.ts` are unchanged across the milestone.
- [ ] `check-i18n-coverage.js` passes; `make lint`, `make test-api` and `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `grep -rn "parity #" apps/web/src` lists rows 1–23.
2. Run the `qa` skill at 390 px and 1280 px as `admin` and `content_creator`; keep the screenshots with the PR.
3. `make test-web`, `make test-api`, `make lint`; run `check-i18n-coverage.js`.
4. `git diff --stat origin/main` over the milestone shows nothing under `apps/api/` or `packages/shared/`.
5. `git diff --stat` confirms only scope-guardrail files changed.
