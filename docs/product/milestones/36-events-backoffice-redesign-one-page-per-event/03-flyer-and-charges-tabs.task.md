# Task 03 — Frontend: Flyer and Cobranças tabs (Phase 2)

**Status:** 📝 Open
**Milestone:** [36 — Events backoffice redesign: one page per event](./milestone.md)
**RFC:** [RFC 0032](../../RFCs/0032-events-backoffice-redesign-one-page-per-event.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-event-shell-tab-routes-and-content-tab.task.md)

## Summary

Move the two surfaces that do not hold typed state into tabs of their own. *Flyer* (`/admin/events/{id}/flyer`) hosts `FlyerSection` unchanged — the ceiling stated before a file is picked, upload with progress, the current flyer — and confirms *Remover flyer* through the shared dialog; it saves at once and says so. *Cobranças* (`/admin/events/{id}/charges`) hosts today's read-only `EventChargesPanel` for `admin` only, last in the tab bar, and shows an empty state where the panel used to render nothing.

## Dependencies

- [Task 01](./01-event-shell-tab-routes-and-content-tab.task.md) — the shell, the tab table and the context.
- `FlyerSection`, `MediaUploader`, `use-event-flyer-target.ts`, `[eventId]/event-charges-panel.tsx` and `extrasTabHrefFor`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/events/[eventId]/flyer/page.tsx` (new), `[eventId]/charges/page.tsx` (new), `[eventId]/event-charges-panel.tsx` and their tests.
  - `apps/web/src/components/admin/events/**` — the tab table entries, `FlyerSection` (confirmation and re-homing only), removing the flyer and charges sections from below *Conteúdo*.
  - `apps/web/src/components/admin/shared/**` — only a prop for a role-hidden tab, with its test.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **Flyer behaviour unchanged** apart from the confirmation: the same endpoints, ceiling text and limits from `packages/shared/domain/media/limits.ts`. A finalized upload updates the page through `replace`; a removal through `refresh`.
- **Cobranças is `admin` only.** It is not in a content creator's tab bar; its address shows the shared not-found state for that role and makes no billing call.
- **Read-only.** The panel issues `GET`s only, as today; no money is written; the link to the *Extras* tab filtered on the event is kept.
- **Empty state.** An event with no price and no charge shows a short text and the same link instead of rendering nothing.
- **No save bar** on either tab; *Flyer* states that changes save at once.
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
- The *Flyer* and *Cobranças* routes and their tab-bar entries (*Flyer* third; *Cobranças* last, `admin` only).
- The removal confirmation; the charges empty state.
- Removing the flyer section and the charges panel from below *Conteúdo*.
- Dictionary keys and tests: upload, removal confirm, role-hidden tab, not-found for a content creator, empty state.

Out:
- Any change to what the charges panel reads or to the billing console.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/events/{id}/flyer` opens the tab after a reload and shows the ceiling before a file is picked.
- [ ] Uploading a flyer calls presign, `PUT` and finalize as today and the new flyer shows without a reload.
- [ ] *Remover flyer* sends nothing until confirmed, then `DELETE` once.
- [ ] As `admin`, the tab bar lists *Cobranças* last and the tab shows today's figures, counts, pending online payment line and *Extras* link.
- [ ] An event with no price and no charge shows the empty state with the *Extras* link.
- [ ] As `content_creator`, *Cobranças* is absent from the tab bar, `/admin/events/{id}/charges` shows not-found, and no `adminBilling` call is made.
- [ ] Usable at 390 px with no horizontal scroll.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, upload a flyer, remove it (cancel once, then confirm); open *Cobranças* on a priced and on a free event.
2. As `content_creator`, read the tab bar and open the charges address directly.
3. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
4. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
