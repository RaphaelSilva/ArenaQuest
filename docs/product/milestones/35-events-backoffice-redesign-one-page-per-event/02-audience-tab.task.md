# Task 02 — Frontend: Público tab (Phase 2)

**Status:** 📝 Open
**Milestone:** [35 — Events backoffice redesign: one page per event](./milestone.md)
**RFC:** [RFC 0032](../../RFCs/0032-events-backoffice-redesign-one-page-per-event.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-event-shell-tab-routes-and-content-tab.task.md)

## Summary

Give the audience and the WhatsApp contact their own tab, *Público*, at `/admin/events/{id}/audience`. They share a tab because the `public` warning is about the WhatsApp number. The tab reuses `AudienceSelector` and `WhatsappFields` unchanged and has its own *Salvar*, which writes the event's audience and contact fields and then, for a `restricted` event, the grants — keeping today's separate message when only the grants fail.

## Dependencies

- [Task 01](./01-event-shell-tab-routes-and-content-tab.task.md) — the shell, the tab table, the context and the unsaved-changes wiring.
- `AudienceSelector`, `WhatsappFields`, the suggestion logic of today's `EventForm` and `adminEvents.replaceAudience`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/events/[eventId]/audience/page.tsx` (new) and its tests.
  - `apps/web/src/components/admin/events/**` — the *Público* form, the tab table entry, removing the audience and contact sections from below *Conteúdo*; `AudienceSelector` and `WhatsappFields` only re-homed or given a prop.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **Its own fields only.** *Salvar* sends `audience`, `whatsappNumber`, `whatsappMessage` and `contactLabel`, then `PUT …/audience` only when the audience is `restricted`.
- **Grants fail apart.** A grant failure after the event was saved shows today's grants message, never "could not save the event", and the event shown reflects the saved fields.
- **The prefill rules hold.** A saved event's message starts as a human's decision: it is never overwritten on load; *Usar sugestão* composes the template from the **stored** title and start.
- **Pickers only for `restricted`**, and the `public` warning stays, as `AudienceSelector` does today.
- **The title-change note** in *Conteúdo* now links to this tab.
- Unsaved indicator, sticky save bar on a phone and navigation guard, as in *Conteúdo*.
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
- The *Público* route and its tab-bar entry, second in the order.
- The form around `AudienceSelector` and `WhatsappFields`, its save and its two error messages.
- Removing the audience and contact sections from below *Conteúdo*; repointing the title-change note.
- Dictionary keys and tests: the saved body, the grants call only for `restricted`, the grants failure, *Usar sugestão*, the guard.

Out:
- Changing the audience levels, the pickers or the WhatsApp normalisation.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/events/{id}/audience` opens the tab after a reload; the tab bar shows *Conteúdo*, *Público*.
- [ ] *Salvar* sends one `PATCH` whose body has only `audience`, `whatsappNumber`, `whatsappMessage` and `contactLabel`; for `restricted` it then sends `PUT /admin/events/{id}/audience` with the picked ids; for `public` and `members` it does not.
- [ ] A failed grants call after a successful `PATCH` shows the grants message and the new audience is shown as saved.
- [ ] Choosing `public` shows the warning; the pickers appear only for `restricted`.
- [ ] Opening a saved event leaves its stored message untouched; *Usar sugestão* fills it from the stored title and date.
- [ ] The note in *Conteúdo* links to this tab.
- [ ] With unsaved edits, leaving the tab asks first.
- [ ] Usable at 390 px with no horizontal scroll.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, restrict an event to a group, save, reload; switch it to `public` and read the warning.
2. Stub a failing grants call and read the message.
3. Edit the message, leave the tab, decline; use *Usar sugestão*.
4. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
