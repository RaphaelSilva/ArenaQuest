# Task 04 — Frontend: Profile page, password dialog and nav chip (Phase 1)

**Status:** 📝 Open
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-profile-data-and-own-profile-routes.task.md)

## Summary

Delivers the profile page at `/profile` and everything around it that does not need a photo upload or an e-mail change. The user sees their photo slot (initials for now), edits name, phone, the WhatsApp and Telegram marks and *Sobre mim*, and saves them with one button through `PATCH /v1/me/profile`. *Sobre mim* opens rendered, with *Editar texto* to reach the Markdown source and *Pré-visualizar* to return. Two account cards sit beside the form (below it on a phone): *Financeiro*, a link, and *Senha*, which opens today's password form in a dialog. A `ProfileContext` loads the profile once per session and feeds a profile chip in the navigation that replaces the *Configurações* link. Design: the *Perfil*, *Modal · Alterar senha* and the two *Celular* artboards; RFC 0031 §1, §2, §3 and §7.

## Dependencies

- [Task 01](./01-profile-data-and-own-profile-routes.task.md) — the `GET` / `PATCH /v1/me/profile` contract.
- Existing pieces reused: the password form and its `settings.changePassword.*` keys in `apps/web/src/app/(protected)/settings/page.tsx`, `MarkdownViewer`, `components/layout/nav.tsx`, the API client.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/profile/page.tsx` (new) and its tests.
  - `apps/web/src/app/(protected)/layout.tsx` — mounting `ProfileContext`.
  - `apps/web/src/app/(protected)/settings/page.tsx` — only to lift the password form out; the page keeps working until Task 06 deletes it.
  - `apps/web/src/components/profile/ProfileForm.tsx`, `AccountCards.tsx`, `ChangePasswordDialog.tsx` (new) and tests.
  - `apps/web/src/components/layout/nav.tsx` and its tests.
  - `apps/web/src/context/profile-context.tsx`, `apps/web/src/lib/profile-api.ts` (new), `apps/web/src/lib/api-types.gen.ts` (regenerated).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **App Router conventions.** Client Components only where state requires it; dynamic pages declare the edge runtime like the other dynamic pages under `(protected)`.
- **Styling.** The app's inline-style conventions and `--aq-*` tokens, both themes; no new styling system. The canvas linked from RFC 0031 is the reference for layout, spacing and copy.
- **i18n.** No hardcoded user-facing string; every label reads from the dictionary through `useDict()`; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` passes.
- **Cloud-agnostic.** The UI calls the API client, which targets `NEXT_PUBLIC_API_URL`.
- **Responsive & accessible.** One fluid layout from 360 px to desktop, no user-agent checks; controls at least 44 px tall; every input has a visible label; keyboard-usable.
- **Shared rules.** The form validates with `normalizePhone`, `sanitizeProfileBio` and the limits from `packages/shared` — the functions the API enforces.
- **Auth context untouched.** Roles and identity keep coming from the token; the profile is a separate context.
- **The chip never shows an e-mail address.** While the profile loads it is a neutral circle with no name.

## Scope

In:
- The page: title, form card (photo row with initials and no buttons, *Dados pessoais*, *Sobre mim*, footer with the save button and the saved message) and the side column.
- The form: one save for name, phone, marks and bio; disabled until something differs from the loaded profile and while saving; field errors under their field from `meta.field`; the marks disabled while the phone is empty and unticked when it is cleared; *E-mail* read-only with its helper line.
- *Sobre mim*: opens rendered with *Editar texto*; the textarea with its `n / 500` counter and *Pré-visualizar*; switching never saves or discards; an empty text opens in the textarea.
- The two lines that say who reads what, under *Dados pessoais* and above *Sobre mim*.
- *Financeiro* card linking to the billing address the app serves at the time (`/settings/billing` until Task 06 switches it); *Senha* card with the dialog, or the Google-only explanation when `hasPassword` is false.
- The dialog: today's fields, validations, loading state and success toast; focus moves in, is trapped and returns; closes on *Cancelar*, ×, `Esc` and success, not on the backdrop; reopening starts empty.
- `ProfileContext` (`profile`, `refresh`, `setProfile`) and the nav chip on desktop and in the phone top bar; the drawer entry renamed *Perfil*; `layout.nav.settings` replaced by `layout.nav.profile`.
- The fluid layout rules of RFC §2 at every width.
- Component tests: form payload and disabled states, bio state switches, dialog focus and close rules, chip states.

Out:
- Any change under `apps/api/src/` — the linked Backend task owns the contract.
- *Trocar foto* / *Remover* and any upload — Task 08.
- The editable e-mail field and its pending state — Task 10.
- `/profile/{userId}` — Task 05. Moving billing and deleting `settings/` — Task 06.

## Acceptance Criteria

- [ ] `/profile` shows the loaded name, phone, marks and bio; saving sends only the changed fields and shows *Alterações salvas*, which clears on the next edit.
- [ ] *Salvar alterações* is disabled with nothing changed and while a save is in flight.
- [ ] A phone the API would refuse is refused in the form, under the field, before any request.
- [ ] With the phone emptied both checkboxes are unticked and disabled.
- [ ] *Sobre mim* opens rendered (`**x**` bold); *Editar texto* shows the source and the counter; *Pré-visualizar* keeps an unsaved edit; an empty bio opens in the textarea.
- [ ] The dialog changes a password with today's rules and messages, closes on `Esc`, stays open on a backdrop click and returns focus to *Alterar senha*.
- [ ] With `hasPassword: false` the *Senha* card shows the explanation and no dialog opens.
- [ ] After a reload the nav chip shows the first name and the initials; while loading it shows neither a name nor an e-mail.
- [ ] At 390 px: one column in the order form, *Financeiro*, *Senha*; no horizontal scroll; every control at least 44 px tall; the save button full width; the marks on one row; the dialog inside the viewport. At 1280 px the page matches the *Perfil* artboard. Both themes.
- [ ] No hardcoded user-facing string; the new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green for the affected component tests.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev` and open `/profile` as each seeded role; edit, save, reload.
2. Exercise the field errors and a failed save.
3. Open the dialog by keyboard only; change a password; confirm the other session is signed out as today.
4. Build with `NEXT_PUBLIC_LANGUAGE=en` and confirm every label translates; run `check-i18n-coverage.js`.
5. `make test-web`; then the `qa` skill at 1280 px and 390 px against the canvas, dark and light.
6. `git diff --stat` confirms only scope-guardrail files changed.
