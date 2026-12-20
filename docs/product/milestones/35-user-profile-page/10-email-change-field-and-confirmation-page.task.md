# Task 10 — Frontend: E-mail change field and confirmation page (Phase 3)

**Status:** 📝 Open
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Frontend Web
**Depends On:** [Task 04](./04-profile-page-password-dialog-nav-chip.task.md), [Task 09](./09-email-change-request-and-confirmation.task.md)

## Summary

Makes the *E-mail* field on `/profile` changeable and adds the page the confirmation link opens. The user edits the address, is asked for the current password, and is told a link was sent to the new address while the old one stays in force. Until the link is opened the field shows the pending address with a *Cancelar* action. The link lands on `/auth/confirm-email`, which confirms the change and sends the user to sign in again. A Google-only account sees the field read-only with the reason. Contract: RFC 0031 §8.

## Dependencies

- [Task 09](./09-email-change-request-and-confirmation.task.md) — the request, cancel and confirm routes and `pendingEmail`.
- [Task 04](./04-profile-page-password-dialog-nav-chip.task.md) — the form and `ProfileContext`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/profile/ProfileForm.tsx` and a small `EmailChangeField.tsx` (new) with tests.
  - `apps/web/src/app/(auth)/auth/confirm-email/page.tsx` (new) and its tests.
  - `apps/web/src/lib/profile-api.ts` — request, cancel, confirm; `apps/web/src/lib/api-types.gen.ts` (regenerated).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **App Router conventions.** Client Components only where state requires it; dynamic pages declare the edge runtime like the other dynamic pages under `(protected)`.
- **Styling.** The app's inline-style conventions and `--aq-*` tokens, both themes; no new styling system. The canvas linked from RFC 0031 is the reference for layout, spacing and copy.
- **i18n.** No hardcoded user-facing string; every label reads from the dictionary through `useDict()`; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` passes.
- **Cloud-agnostic.** The UI calls the API client, which targets `NEXT_PUBLIC_API_URL`.
- **Responsive & accessible.** One fluid layout from 360 px to desktop, no user-agent checks; controls at least 44 px tall; every input has a visible label; keyboard-usable.
- **Separate from the form's save.** The e-mail is never part of *Salvar alterações*; it has its own action and its own password prompt.
- **The page never claims the change happened** before the link is opened: the header keeps the current address.
- **The password typed for the request is not kept** in state after the request ends.
- **The confirmation page works with no session**, like the activation and reset pages, and never echoes the token.

## Scope

In:
- The editable field, its password prompt, and the `202` message naming both addresses.
- The pending state from `pendingEmail`, with *Cancelar*.
- The read-only state with its explanation when `hasPassword` is false.
- Error feedback for a wrong password, an invalid address and the rate limit.
- The confirmation page: success (then to sign in), invalid or expired link, address taken.
- Component tests for each state and for the request payloads.

Out:
- Any change under `apps/api/src/` — the linked Backend task owns the contract.
- Any change to the login, activation or reset pages.
- Changing the e-mail of another user.

## Acceptance Criteria

- [ ] Submitting a new address with the current password shows that a link was sent to the new address and that the current one still applies.
- [ ] A wrong password shows the field error and the pending state does not appear.
- [ ] With `pendingEmail` set, the field shows it with *Cancelar*; cancelling returns the field to its normal state.
- [ ] With `hasPassword: false` the field is read-only with the Google explanation and no action.
- [ ] `/auth/confirm-email` with a valid token confirms and leads to sign-in; with an invalid or expired one it says so and offers the way back; it renders without a session.
- [ ] After confirmation the user is signed out and can sign in with the new address only.
- [ ] The field and its prompt are usable at 390 px with 44 px controls.
- [ ] No hardcoded user-facing string; the new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green for the affected component tests.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev` with the console mailer — request a change, read the link in the API console, open it, sign in again.
2. Exercise a wrong password, a cancel, an expired link and a Google-only account.
3. Build with `NEXT_PUBLIC_LANGUAGE=en`; run `check-i18n-coverage.js`.
4. `make test-web`; the `qa` skill at 390 px.
5. `git diff --stat` confirms only scope-guardrail files changed.
