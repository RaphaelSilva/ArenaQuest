# Task 05 — Frontend: Start screen and create dialog; the old screens are removed (Phase 4)

**Status:** 📝 Open
**Milestone:** [36 — Events backoffice redesign: one page per event](./milestone.md)
**RFC:** [RFC 0032](../../RFCs/0032-events-backoffice-redesign-one-page-per-event.md)
**Team:** Frontend Web
**Depends On:** [Task 02](./02-audience-tab.task.md), [Task 03](./03-flyer-and-charges-tabs.task.md), [Task 04](./04-settings-tab-and-actions-menu.task.md)

## Summary

Replace the list at `/admin/events` with the start screen and creation with a dialog, then remove what the new pages replace. The start screen loads **every** event (today's screen shows the first 50 of `total`), searches title, location and slug, filters by status, marks past events *Realizado*, groups archived events after the live ones under the shared toggle, and gives each row a ⋯ menu with *Renomear*, *Arquivar* and *Copiar ID*. *Novo evento* opens a dialog asking for title, start and timezone, with the slug derived, and creates a draft identical to today's. `/admin/events/new` opens that dialog. `EventForm`, the old list and the old create page are deleted.

## Dependencies

- [Task 02](./02-audience-tab.task.md), [Task 03](./03-flyer-and-charges-tabs.task.md) and [Task 04](./04-settings-tab-and-actions-menu.task.md) — every section of `EventForm` has its tab before the form is deleted.
- `adminEvents.list` paging, `formatEventWhen`, `EventStatePanel`, `slugifyTitle`, `brand.whatsapp`, the message template, and the shared search normaliser, `ShowArchivedToggle`, `ActionMenu` and dialogs.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/events/page.tsx`, `new/page.tsx` and `__tests__/**`.
  - `apps/web/src/components/admin/events/**` — the start screen, its rows and row menu, the create dialog; `EventForm.tsx` and its tests deleted.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (unused keys removed from both).
- **The whole list.** Page `GET /admin/events` with `limit: 100` until `total`; search and filter run over the loaded list; the count shown is the number of loaded events.
- **Order and marker.** Rows keep the API's order (newest start first). *Realizado* uses the API's predicate: the end has passed, or, with no end, one day after the start has passed. No grouping by date (RFC 0032, R5).
- **Row menu** offers *Renomear*, *Arquivar* and *Copiar ID* — no *Publicar* (R4). *Arquivar* asks first.
- **Archived** rows are dimmed and grouped after the live ones under the shared *Mostrar arquivados* toggle and its stored choice.
- **The create dialog** is full screen under 640 px. It sends the same create body the old form sends — typed title, start and timezone, the derived (or typed) slug, audience `restricted`, `whatsappNumber` from `brand.whatsapp`, the message composed from the template with this title and date — and opens `/admin/events/{newId}`. A `SlugConflict` keeps it open with today's message.
- **`/admin/events/new`** lands on `/admin/events` with the dialog open.
- **States.** Loading; a failed load with retry, never presented as an empty list; no events; no match.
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
- The start screen with the paged list, search, filter, count, rows, *Realizado*, row menu and archived toggle.
- The create dialog and the `new/` redirect.
- Deleting `EventForm.tsx`, the old list markup and the old create page; removing dictionary keys no screen uses.
- Tests: paging, search, filter, marker, row menu, toggle, create body, slug conflict, redirect, states.

Out:
- Any change to the event tabs.
- Any backend change.

## Acceptance Criteria

- [ ] With 120 events stubbed, the screen requests offsets 0 and 100, lists 120 rows and shows a count of 120.
- [ ] Search matches title, location and slug, ignoring case and accents; the status filter narrows the loaded list without a request.
- [ ] A past event shows *Realizado* and a future one does not, with and without `endsAt`.
- [ ] The row menu offers *Renomear*, *Arquivar* and *Copiar ID* and no *Publicar*; *Arquivar* sends nothing until confirmed.
- [ ] Archived events are dimmed, after the live ones, and the toggle hides them and is remembered on the device.
- [ ] The create dialog sends `POST /admin/events` with the typed title, start and timezone, the slug, audience `restricted` and the same WhatsApp prefills as the old form, and lands on `/admin/events/{newId}`; a `SlugConflict` keeps the dialog open with its message.
- [ ] `/admin/events/new` shows the start screen with the dialog open.
- [ ] A failed load shows the error with a retry, not the empty state.
- [ ] `EventForm.tsx` and the old list and create markup no longer exist.
- [ ] Usable at 390 px with no horizontal scroll.
- [ ] No hardcoded user-facing string; keys are identical in `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; seed more than 50 events locally (or stub the client) and compare the count with the rows.
2. Search by a location and a slug; filter; hide and show archived; rename and archive from a row.
3. Create an event from the dialog and from `/admin/events/new`; try a taken slug.
4. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
