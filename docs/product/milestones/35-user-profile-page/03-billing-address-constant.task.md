# Task 03 — Backend: Billing address constant and API link builders (Phase 1)

**Status:** 📝 Open
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Backend API

## Summary

Moves the address the API hands out for the student's billing page from `/settings/billing` to `/billing`, through one shared constant. `WEB_BILLING_PATH` becomes the only place the path is written; the pay line of the four billing reminder e-mails and the return address given to the payment provider at checkout are both built from `WEB_BASE_URL` plus that constant. No behaviour of billing or payments changes. Task 06 moves the page itself and ships in the same release. Contract: RFC 0031 §9.

## Dependencies

- None in code. **Release ordering:** ships together with [Task 06](./06-billing-route-and-settings-removal.task.md), API first.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `packages/shared/domain/billing/web-path.ts` (new) and its export.
  - `apps/api/src/core/billing/billing-service.ts` — the line that builds the reminder link.
  - `apps/api/src/core/payments/gateway-service.ts` — the line that builds the checkout return address.
  - `apps/api/test/**` that assert the address, including the three recorded `apps/api/test/fixtures/mercadopago/preference-*.json`.
- **Ports & Adapters.** No port changes. No D1 or R2 symbol appears in a port or in the controller.
- **Cloud-agnostic.** No provider SDK call outside `apps/api/src/adapters/`.
- **Validation & results.** Bodies are validated with `@ValidateBody` / `@Body()` on **strict** Zod objects (an unknown key is a `400`, never stripped); the controller returns `ControllerResult<T>` with explicit error branches.
- **Privacy.** No e-mail address, phone number, token or password reaches a log line or an error message.
- **A move, not a redesign.** Only the path changes: the query string of the checkout return, the wording of the pay line and every payment rule stay as they are.
- **No compatibility.** The old path is not kept as an alternative and nothing redirects (owner decision).

## Scope

In:
- The shared constant.
- The two builders reading it.
- The specs and recorded fixtures updated to the new address.

Out:
- Any change under `apps/web/` — the linked Frontend task owns the screen.
- `CLAUDE.md`, `docs/operations/payments.md`, `docs/product/FEATURES.md` and every web file — Task 06.
- Any change to checkout, webhook, reconcile or reminder logic.

## Acceptance Criteria

- [ ] A billing reminder's pay line links to `${WEB_BASE_URL}/billing`.
- [ ] A new checkout's return address is `${WEB_BASE_URL}/billing` with the same query it carries today.
- [ ] Searching `apps/api` and `packages/shared` for `settings/billing` finds nothing.
- [ ] The payment and billing specs pass with no assertion removed.
- [ ] No provider-specific (D1/R2) import leaks into a port or controller.
- [ ] Changed files lint clean; `make test-api` green for the affected specs.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make test-api` — billing, gateway and Mercado Pago adapter specs pass.
2. `grep -rn "settings/billing" apps/api packages/shared` returns nothing.
3. `make dev-api` with the console mailer — trigger a reminder locally and read the printed link.
4. `git diff --stat` confirms only scope-guardrail files changed.
