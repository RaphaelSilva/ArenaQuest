# Task 06 — Frontend: Billing at /billing and settings removed (Phase 1)

**Status:** ✅ Done
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Frontend Web
**Depends On:** [Task 03](./03-billing-address-constant.task.md), [Task 04](./04-profile-page-password-dialog-nav-chip.task.md)

## Summary

Removes `/settings` from the product. The student's billing page moves, unchanged, from `/settings/billing` to `/billing`; its back link returns to `/profile` and reads *Voltar para o perfil*. Every web link to billing reads the shared `WEB_BILLING_PATH`. The old settings page — whose password form already lives in the dialog — and the `settings/` folder are deleted. Neither old address redirects. The three documents that quote the address are updated. Contract: RFC 0031 §9.

## Dependencies

- [Task 03](./03-billing-address-constant.task.md) — the shared constant and the API builders; **same release, API first**.
- [Task 04](./04-profile-page-password-dialog-nav-chip.task.md) — `/profile` must exist before the back link points to it and before the old page is deleted.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/billing/**` — `page.tsx`, `use-checkout-return.ts` and `__tests__/`, moved from `settings/billing/`.
  - `apps/web/src/app/(protected)/settings/**` — deleted.
  - `apps/web/src/components/billing/standing-banner.tsx`, `apps/web/src/components/dashboard/PaymentDueCard.tsx`, `apps/web/src/components/profile/AccountCards.tsx` — the link.
  - `apps/web/src/lib/post-login-destination.ts` (comment only) and its test; `apps/web/src/app/robots.ts` and its test.
  - `apps/web/src/**/__tests__/**` that assert the billing address.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` — `backLink`, and the `settings.*` keys left without a consumer.
  - `CLAUDE.md`, `docs/operations/payments.md`, `docs/product/FEATURES.md` — the address they quote.
- **App Router conventions.** Client Components only where state requires it; dynamic pages declare the edge runtime like the other dynamic pages under `(protected)`.
- **Styling.** The app's inline-style conventions and `--aq-*` tokens, both themes; no new styling system. The canvas linked from RFC 0031 is the reference for layout, spacing and copy.
- **i18n.** No hardcoded user-facing string; every label reads from the dictionary through `useDict()`; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` passes.
- **Cloud-agnostic.** The UI calls the API client, which targets `NEXT_PUBLIC_API_URL`.
- **Responsive & accessible.** One fluid layout from 360 px to desktop, no user-agent checks; controls at least 44 px tall; every input has a visible label; keyboard-usable.
- **A move is a move.** Inside the billing page only the back link changes; its content, checkout flow and API calls are untouched.
- **No redirect and no alias**, from `/settings` or from `/settings/billing` (owner decision).
- **Dictionary keys.** `settings.changePassword.*` stays — the dialog reads it. Only keys with no consumer are removed, from both dictionaries.

## Scope

In:
- The folder move and the back link.
- Web links reading `WEB_BILLING_PATH`.
- `robots.ts`: `/settings` out of the disallowed paths, `/profile` and `/billing` in.
- The `settings/` folder deleted.
- Tests and the three documents updated.

Out:
- Any change under `apps/api/src/` — the linked Backend task owns the contract.
- The API builders and the recorded payment fixtures — Task 03.
- Any change to the billing page beyond its back link.

## Acceptance Criteria

- [x] `/billing` serves the statement; with `?checkout=…` and no session, signing in returns to it.
- [x] Billing's back link goes to `/profile` and reads *Voltar para o perfil* / its English twin.
- [x] The *Financeiro* card, the standing banner and the dashboard payment card all link to `/billing`.
- [x] `/settings` and `/settings/billing` render the not-found page.
- [x] `apps/web/src/app/(protected)/settings/` does not exist.
- [x] `grep -rn "settings/billing"` over the repository finds nothing outside `docs/product/RFCs` and `docs/product/milestones`.
- [x] `robots.txt` disallows `/profile` and `/billing` and no longer names `/settings`.
- [x] No hardcoded user-facing string; the new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] Changed files lint clean; `make test-web` green for the affected component tests.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev` — walk dashboard card → `/billing` → back link → `/profile` → *Financeiro* card.
2. Open `/settings` and `/settings/billing` and confirm the not-found page.
3. On a label with the stub or sandbox provider locally, start a checkout and confirm the return lands on `/billing`.
4. Run the repository search above; `make test-web`; `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
