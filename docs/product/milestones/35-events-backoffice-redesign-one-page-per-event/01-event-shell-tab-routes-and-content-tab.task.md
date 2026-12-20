# Task 01 — Frontend: Event shell, tab routes and the Conteúdo tab (Phase 1)

**Status:** 📝 Open
**Milestone:** [35 — Events backoffice redesign: one page per event](./milestone.md)
**RFC:** [RFC 0032](../../RFCs/0032-events-backoffice-redesign-one-page-per-event.md)
**Team:** Frontend Web
**Depends On:** [M34 Task 01](../34-tasks-backoffice-redesign-one-page-per-task/01-shared-backoffice-components-and-pattern.task.md)

## Summary

Give every event its own page. `/admin/events/{id}` becomes a shell — path, title, status, audience, date, tab bar — that finds the event once and shares it with every tab through `AdminEventContext`. Its first tab, *Conteúdo*, edits what the event is and when and where it happens: title, summary, start, end, timezone, location and the Markdown description with *Escrever* / *Visualizar*. It has its own *Salvar*, the unsaved indicator, the sticky save bar on a phone and the navigation guard. The sections not moved yet (audience, contact, flyer, status, charges) keep rendering below *Conteúdo* on the base address, so nothing is lost until Tasks 02–04 give them a tab.

## Dependencies

- **M34 Task 01** ([Shared backoffice components and the written pattern](../34-tasks-backoffice-redesign-one-page-per-task/01-shared-backoffice-components-and-pattern.task.md)) merged into `main` — `components/admin/shared/` must exist.
- Today's `[eventId]/page.tsx`, `EventForm.tsx`, `SlugField`, `event-datetime.ts` and `adminEvents.findById`.
- The topic and task shells as the pattern for the layout, the context and the tab table.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/events/[eventId]/layout.tsx` (new), `[eventId]/page.tsx` and their tests.
  - `apps/web/src/context/admin-event-context.tsx` (new) and its test.
  - `apps/web/src/components/admin/events/**` — the shell, the event tab table, the *Conteúdo* form, the parts of `EventForm` that keep rendering below it.
  - `apps/web/src/components/admin/shared/**` — only a prop a component lacks, with its test.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **One lookup per opening.** The layout calls `adminEvents.findById` once; switching tabs issues no request. The context exposes `event`, `loading`, `error`, `refresh` and `replace`; a write that returns the event hands it to `replace` instead of searching again.
- **Tab table.** The order is *Conteúdo*, *Público*, *Flyer*, *Ajustes*, then *Cobranças* for `admin` only (RFC 0032, R3). Only tabs whose route exists are listed, as M33 did; this task ships *Conteúdo* only. The base address is always *Conteúdo*, so the storage-browser and billing links keep working.
- **Conteúdo saves only its own fields** — `title`, `summary`, `content`, `location`, `startsAt`, `endsAt`, `timezone` — with today's validation (title and start required, end after start, wall time read in the chosen timezone). It never sends `slug`.
- **Title-change note.** When the stored WhatsApp message contains the stored title and the title field differs from it, a note says the message still names the old title and links to the *Público* tab (or, until Task 02 lands, to the contact section below).
- **Dates side by side from 640 px**, stacked below it.
- **Not found.** An id that matches no event shows the shared not-found state with a link to `/admin/events`.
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
- The `[eventId]` layout, `AdminEventContext`, the event tab table and the shell header (path, title, status badge, audience chip, date; on a phone one back link to the list).
- The *Conteúdo* tab with *Escrever* / *Visualizar*, its own save, the unsaved indicator, the sticky bar on a phone and the guard.
- The remaining `EventForm` sections rendered below the tab until their own tabs exist, with their save behaviour unchanged.
- Dictionary keys and tests: one lookup, the saved fields, validation, the title-change note, not found, the guard.

Out:
- The *Público*, *Flyer*, *Cobranças* and *Ajustes* tabs — Tasks 02–04.
- The actions menu — Task 04.
- The start screen and the create dialog — Task 05.

## Acceptance Criteria

- [ ] `/admin/events/{id}` shows the shell and *Conteúdo*; a reload lands on the same event.
- [ ] Opening the page pages `GET /admin/events` until the event is found and no further request is made while the page stays open without a write.
- [ ] Saving *Conteúdo* sends one `PATCH /admin/events/{id}` whose body has only `title`, `summary`, `content`, `location`, `startsAt`, `endsAt` and `timezone`, and does not search the list again.
- [ ] An empty title, an empty start, or an end before the start blocks the save with today's message.
- [ ] *Visualizar* renders the Markdown as the catalog does; *Escrever* returns to the text unchanged.
- [ ] With an edited title and a stored message that contains the stored title, the note appears and links to the contact section; it does not appear when the message lacks the title.
- [ ] With unsaved edits, following an in-app link asks before leaving, and declining keeps the text; *Alterações não salvas* shows while edited.
- [ ] An unknown id shows the not-found state with a link to `/admin/events`.
- [ ] The audience, contact, flyer, status and charges sections below *Conteúdo* still work as before.
- [ ] Usable at 390 px with no horizontal scroll; the save bar stays in view on a phone.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open an event from the list, edit its title, dates and description, use *Visualizar*, save, reload.
2. Rename an event whose WhatsApp message names it and read the note.
3. Type in *Conteúdo* and click the sidebar; decline, then accept.
4. Open `/admin/events/does-not-exist`; resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. Watch the network tab: one lookup on open, no repeat after the save.
6. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
7. `git diff --stat` confirms only scope-guardrail files changed.
