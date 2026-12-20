# Task 04 — Frontend: Ajustes tab and the event actions menu (Phase 3)

**Status:** 📝 Open
**Milestone:** [35 — Events backoffice redesign: one page per event](./milestone.md)
**RFC:** [RFC 0032](../../RFCs/0032-events-backoffice-redesign-one-page-per-event.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-event-shell-tab-routes-and-content-tab.task.md)

## Summary

Add the *Ajustes* tab at `/admin/events/{id}/settings` and the menu that acts on the event itself. *Ajustes* holds, in sections: *Status* with today's transitions and the `admin`-only publish shown honestly; *Endereço público* — the slug behind its explicit unlock, with its own save; the event id with a copy button; and *Arquivar* with a confirmation. The shell gains an actions menu with *Renomear*, *Arquivar* (or *Voltar para rascunho* on an archived event), *Copiar ID* and, on a published event only, *Abrir no mural*. `PublishControls` is deleted.

## Dependencies

- [Task 01](./01-event-shell-tab-routes-and-content-tab.task.md) — the shell, the tab table and the context.
- `PublishControls` and `SlugField` behaviour, the `forbidden` / `errorTransition` / `errorSlugConflict` messages, and the shared settings section, id-copy section, confirm dialog, toast and `ActionMenu`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/events/[eventId]/settings/page.tsx` (new) and its tests.
  - `apps/web/src/components/admin/events/**` — the settings sections, the actions menu, the rename dialog, the archive flow, the tab table entry; `PublishControls.tsx` and its tests deleted; `SlugField` re-homed or given a prop; removing the status section from below *Conteúdo*.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **Today's transitions, unchanged.** A draft offers *Publicar* and *Arquivar*; a published event *Voltar para rascunho* and *Arquivar*; an archived event *Publicar* and *Voltar para rascunho*. Each sends `PATCH { status }` alone and saves at once.
- **The publish gate shown, not re-derived.** A content creator sees *Publicar* disabled with today's reason; a `403` that still arrives shows the *forbidden* message.
- **The slug.** Locked on a saved event; sent only after the explicit unlock and only when it differs; the produced address `/events/{slug}` is shown; `SlugConflict` shows today's message. This section has its own *Salvar*, unsaved indicator and guard.
- **Archive asks first** through `ConfirmDialog`, saying the event leaves the public board and can be brought back, from the tab and from the menu, through the same call. `window.confirm` is no longer used.
- **Rename saves the title alone**; an open *Conteúdo* follows it unless its title field is being edited.
- ***Abrir no mural*** opens `/events/{slug}` in a new tab and is offered only while the event is published (RFC 0032, R6).
- **Sections, not one long form**, so a later setting is added without restructuring the tab.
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
- The *Ajustes* route and its tab-bar entry, fourth, before *Cobranças*.
- Status, *Endereço público*, event id and *Arquivar* sections.
- The shell's actions menu with its four entries and the rename dialog.
- Deleting `PublishControls` and the status section below *Conteúdo*.
- Dictionary keys and tests: each status case per role, the `403`, slug lock / unlock / conflict, copy, archive, rename, *Abrir no mural* visibility.

Out:
- Changing any transition or who may publish.
- The row menu of the start screen — Task 05.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/events/{id}/settings` opens the tab after a reload.
- [ ] Each status shows exactly today's transitions; each sends a `PATCH` whose body has only `status`.
- [ ] As `content_creator`, *Publicar* is disabled with its reason; a stubbed `403` shows the *forbidden* message.
- [ ] The slug field is locked until unlocked; saving an unchanged slug sends no `slug`; a `SlugConflict` shows its message and keeps the typed value.
- [ ] The copy button, in the tab and in the menu, puts the id on the clipboard and confirms it.
- [ ] *Arquivar*, from the tab and from the menu, sends nothing until confirmed, then `PATCH { status: 'archived' }` once; `window.confirm` no longer appears under `admin/events`.
- [ ] *Renomear* sends a `PATCH` whose body has only `title`, and the shell shows the new title.
- [ ] *Abrir no mural* appears only on a published event and targets `/events/{slug}` in a new tab.
- [ ] `PublishControls.tsx` no longer exists.
- [ ] The tab and the menu are usable at 390 px and by keyboard alone.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, publish a draft, open it on the board from the menu, move it back to draft, archive it, restore it.
2. Unlock and change a slug; try one already taken.
3. As `content_creator`, read the disabled *Publicar*; archive and restore an event.
4. Rename and copy the id from the menu; keyboard only; 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
