# Task 05 — Frontend: Read-only profile page (Phase 1)

**Status:** ✅ Done
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Frontend Web
**Depends On:** [Task 02](./02-read-only-profile-view.task.md), [Task 04](./04-profile-page-password-dialog-nav-chip.task.md)

## Summary

Delivers `/profile/{userId}`. With the caller's own id it renders the editable page from Task 04; with anyone else's it renders a read-only view of that person from `GET /v1/users/{id}/profile`: the photo (initials until Task 08), the name as the page title, and *Sobre mim* rendered from its Markdown. When the response carries `contact` — the caller is staff — a *Contato* block tagged *Visível só para a equipe* adds e-mail, phone and a pill per mark. Nothing in the product links to this address yet; it is reached by typing it. Design: the three *Leitura* artboards; RFC 0031 §10.

## Dependencies

- [Task 02](./02-read-only-profile-view.task.md) — the read route.
- [Task 04](./04-profile-page-password-dialog-nav-chip.task.md) — the editor it renders for the caller's own id, `profile-api.ts`, the dictionary namespace.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/profile/[userId]/page.tsx` (new) and its tests.
  - `apps/web/src/components/profile/ProfileReadView.tsx` (new) and tests.
  - `apps/web/src/lib/profile-api.ts` — `getUserProfile`; `apps/web/src/lib/api-types.gen.ts` (regenerated).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **App Router conventions.** Client Components only where state requires it; dynamic pages declare the edge runtime like the other dynamic pages under `(protected)`.
- **Styling.** The app's inline-style conventions and `--aq-*` tokens, both themes; no new styling system. The canvas linked from RFC 0031 is the reference for layout, spacing and copy.
- **i18n.** No hardcoded user-facing string; every label reads from the dictionary through `useDict()`; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` passes.
- **Cloud-agnostic.** The UI calls the API client, which targets `NEXT_PUBLIC_API_URL`.
- **Responsive & accessible.** One fluid layout from 360 px to desktop, no user-agent checks; controls at least 44 px tall; every input has a visible label; keyboard-usable.
- **The client picks a component, the server picks the data.** The id comparison only chooses between the editor and the read view; the page never hides a field it received, and never requests contact separately.
- **Markdown.** *Sobre mim* renders through `MarkdownViewer`; headings are styled as bold body text; links open in a new tab with `rel="noopener noreferrer nofollow"`.
- **The nav chip keeps showing the viewer**, not the person viewed.

## Scope

In:
- The dynamic page and the own-id / other-id decision.
- `ProfileReadView`: the card, the name as the single `<h1>` under the eyebrow *Perfil*, rendered bio, the staff *Contato* block as a description list with the mark pills.
- Empty states: *Ainda não escreveu sobre si.* for an empty bio, *Não informado* for a missing phone.
- The not-found state for a `404`, with no hint about why.
- Loading and error states.
- Component tests for the student view, the staff view, the own-id case and the not-found case.

Out:
- Any change under `apps/api/src/` — the linked Backend task owns the contract.
- Links to this page from comments, notes, the ranking or the admin user list.
- Any moderation control. Any edit control in the read view.
- The photo itself — Task 08 fills `avatarUrl`.

## Acceptance Criteria

- [x] `/profile/{ownId}` renders the editor of Task 04.
- [x] `/profile/{otherId}` renders no input, no *Salvar alterações*, no photo action, no *Financeiro* and no *Senha*.
- [x] A response with `contact: null` renders no *Contato* block and no placeholder for it.
- [x] A response with `contact` renders the block with its tag, the e-mail, the formatted phone and one pill per true mark.
- [x] A bio link renders with `target="_blank"` and `rel="noopener noreferrer nofollow"`; a `#` heading does not outrank the page title.
- [x] A `404` shows the not-found state; the page title and the nav chip never show the requested id.
- [x] At 390 px the card takes the full width, the contact pairs stack, nothing scrolls sideways; at 1280 px both views match their artboards. Both themes.
- [x] No hardcoded user-facing string; the new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] Changed files lint clean; `make test-web` green for the affected component tests.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev` — open another seeded user's id as a student, a tutor, a content creator and an admin.
2. Open the own id and confirm the editor; open a random UUID and an inactive user and confirm the same not-found state.
3. In the browser's network panel, confirm a student's response has `contact: null`.
4. `make test-web`; `check-i18n-coverage.js`; the `qa` skill at 1280 px and 390 px against the canvas.
5. `git diff --stat` confirms only scope-guardrail files changed.
