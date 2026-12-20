# Task 08 — Frontend: Avatar field and photo surfaces (Phase 2)

**Status:** 📝 Open
**Milestone:** [35 — User profile page](./milestone.md)
**RFC:** [RFC 0031](../../RFCs/0031-user-profile-page-personal-data-photo-bio-and-account-access.md)
**Team:** Frontend Web
**Depends On:** [Task 04](./04-profile-page-password-dialog-nav-chip.task.md), [Task 05](./05-read-only-profile-page.task.md), [Task 07](./07-avatar-upload-lifecycle.task.md)

## Summary

Turns the photo slot into a working control and shows the photo wherever the profile is drawn. On `/profile`, *Trocar foto* lets the user pick an image, which the browser centre-crops to a square, scales to at most 512 px and re-encodes as JPEG before running `presign → PUT → finalize`; *Remover* deletes it. Both act immediately, outside the form's save. The photo then appears in the page, in the nav chip and in the read-only view of that person; without one, or when its URL fails, initials are shown. Design: the photo row of the *Perfil* artboards; RFC 0031 §6.

## Dependencies

- [Task 07](./07-avatar-upload-lifecycle.task.md) — the three avatar routes and `avatarUrl`.
- [Task 04](./04-profile-page-password-dialog-nav-chip.task.md) — the page, the chip and `ProfileContext`. [Task 05](./05-read-only-profile-page.task.md) — the read view that shows the photo.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/profile/AvatarField.tsx` (new) and tests; a small shared avatar element under `apps/web/src/components/profile/` if the three surfaces need one.
  - `apps/web/src/components/profile/ProfileForm.tsx`, `ProfileReadView.tsx`, `apps/web/src/components/layout/nav.tsx` — showing the photo.
  - `apps/web/src/context/profile-context.tsx` — the refresh of an ageing URL.
  - `apps/web/src/lib/profile-api.ts` — presign, finalize, remove; `apps/web/src/lib/api-types.gen.ts` (regenerated).
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **App Router conventions.** Client Components only where state requires it; dynamic pages declare the edge runtime like the other dynamic pages under `(protected)`.
- **Styling.** The app's inline-style conventions and `--aq-*` tokens, both themes; no new styling system. The canvas linked from RFC 0031 is the reference for layout, spacing and copy.
- **i18n.** No hardcoded user-facing string; every label reads from the dictionary through `useDict()`; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` passes.
- **Cloud-agnostic.** The UI calls the API client, which targets `NEXT_PUBLIC_API_URL`.
- **Responsive & accessible.** One fluid layout from 360 px to desktop, no user-agent checks; controls at least 44 px tall; every input has a visible label; keyboard-usable.
- **Resize before upload.** Nothing is requested from the API until the browser has produced the square JPEG; a file the browser cannot decode, or of a type outside JPEG, PNG and WebP, is refused locally with a message.
- **No new dependency** for cropping or encoding — the browser's canvas.
- **Expiry.** The profile is reloaded when the tab regains focus with a URL older than 50 minutes; an image error falls back to initials.

## Scope

In:
- The picker, the crop and resize, the three-step upload with progress and a clear failure message.
- *Remover*, shown only when a photo exists.
- The previous photo staying visible until finalize succeeds.
- The photo in the page header, the nav chip and the read-only view; initials otherwise.
- Component tests: the request sequence, the refusal of a bad file, the fallback on image error.

Out:
- Any change under `apps/api/src/` — the linked Backend task owns the contract.
- A crop tool the user controls — the crop is centred.
- Photos in comments, notes or the ranking.

## Acceptance Criteria

- [ ] A 4 MB photo is uploaded as a square JPEG of at most 512 px.
- [ ] After a successful upload the page and the nav chip show the photo without a reload, and another user sees it on the read-only view.
- [ ] A file the browser cannot decode produces a message and no request.
- [ ] A failed finalize shows a message and the previous photo remains.
- [ ] *Remover* returns the page and the chip to initials; it is absent when there is no photo.
- [ ] A broken or expired image URL shows initials, never a broken image.
- [ ] The photo actions fit one row at 390 px, each at least 44 px tall.
- [ ] No hardcoded user-facing string; the new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green for the affected component tests.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev` — upload a large phone photo, a PNG and a WebP; replace; remove.
2. Try a text file renamed `.jpg` and a HEIC file; confirm the messages.
3. Open the read-only view of that user from another account.
4. `make test-web`; `check-i18n-coverage.js`; the `qa` skill at 390 px.
5. `git diff --stat` confirms only scope-guardrail files changed.
