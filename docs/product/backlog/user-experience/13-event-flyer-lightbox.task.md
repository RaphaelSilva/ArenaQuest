# Task 13 — Frontend: View full event flyer in a modal on click

**Status:** ✅ Done
**Kind:** Feature
**Team:** Frontend Web
**Priority:** Medium
**Found in:** Owner briefing (/events/[slug] detail page), 2026-12-20

## Summary

On `/events/[slug]`, anonymous visitors and signed-in members alike see the event flyer inside the standardized cropped frame (`16:9` on mobile, `3:2` on wider viewports) so the detail header keeps a predictable rhythm, and can now activate the flyer to inspect the entire uncropped poster inside an accessible in-page modal dialog. When an event has a loaded flyer on the detail page, the frame exposes a subtle corner expand indicator, pointer affordance, and keyboard focus; activating it opens a viewport-safe lightbox that fits portrait, square, and landscape flyers without cropping on both desktop and phone screens, and dismisses via its Close button, backdrop tap/click, or `Escape`. Events without a flyer (or whose flyer failed to resolve) keep their non-interactive placeholder, and flyer thumbnails on `/events` board cards keep navigating directly to `/events/[slug]`.

## Motivation

- Requested by the product owner during a `/events/[slug]` UX review (2026-12-20): standardizing the inline flyer frame keeps the event page tidy, but dojo event posters are frequently vertical (A4 or 9:16 story flyers) whose top and bottom text are cropped by the fixed aspect-ratio frame.
- Today there is no in-product way to read the cropped portions of an event poster without opening browser developer tools or the image context menu, which is awkward on desktop and effectively a dead end on mobile phones.

## Scope

In:
- Interactive detail flyer trigger on `/events/[slug]`: when `variant` is `detail` and the flyer image is present and has not failed to load, wrap the standardized cropped flyer in an accessible button trigger with a visible keyboard focus outline, pointer cursor, and a subtle corner expand badge/icon over the image.
- Full-flyer modal / lightbox dialog: activating the detail trigger opens a modal dialog (`role="dialog"`, `aria-modal="true"`, labelled from the dictionary) over a dimmed backdrop that renders the full flyer uncropped at its natural aspect ratio (`object-contain`) from the existing stable flyer route (`eventFlyerUrl(slug)`).
- Mobile-first viewport fit and dismissal: on narrow phone viewports (`100dvh`, portrait and landscape posters alike), the dialog fits within the visible viewport with no horizontal overflow, locks background page scroll while open, keeps the Close button permanently visible and reachable with a touch-friendly target (at least 44x44 CSS px) regardless of flyer aspect ratio, dismisses on Close button, backdrop click/tap outside the image container, or `Escape`, and restores focus to the flyer trigger when closed.
- Non-interactive states preserved: when `hasFlyer` is `false`, when the flyer image fires its load-error fallback, or when `variant` is `card` on `/events`, render no expand badge, no button wrapper, and no modal (keeping a single Tab stop per `EventCard` link).
- Bilingual dictionary entries in `dict-pt.ts` and `dict-en.ts` for the expand trigger label, modal dialog label, and Close control.
- Automated component and detail-page tests covering opening and closing the modal (button, backdrop, `Escape`), focus restoration, uncropped image presentation, and non-interactive behaviour on missing/broken flyers and board cards.

Out:
- Changing the inline aspect ratio or cropping rules of the standardized flyer banner on `/events/[slug]` or `/events` — keeping the standardized inline size is intentional.
- Pinch-to-zoom pan canvas, multi-image gallery stepping, or download buttons — an event has at most one flyer.
- Any API, storage, or `generateMetadata` (`og:image`) change — `/v1/events/{slug}/flyer` already serves the full original image.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/events/EventFlyer.tsx`
  - `apps/web/src/components/events/EventFlyerModal.tsx` (optional sibling component if the dialog is extracted from `EventFlyer.tsx`)
  - `apps/web/src/i18n/dict-pt.ts`
  - `apps/web/src/i18n/dict-en.ts`
  - `apps/web/src/components/events/__tests__/event-flyer.test.tsx`
  - `apps/web/src/app/(public)/events/__tests__/event-detail-states.test.tsx`
- Reuse the modal accessibility conventions established in `apps/web/src/components/catalog/submissions/SubmissionModal.tsx` (`role="dialog"`, `aria-modal="true"`, backdrop target check on `onClick`, `Escape` key listener, initial focus on the Close control) while tailoring the layout for a single contained image on mobile (`h-dvh` / `max-h-dvh` safe bounds so tall portrait flyers shrink to fit alongside the header/close bar rather than overflowing off-screen) and ArenaQuest `--aq-*` CSS tokens.
- Keep `EventDetailView` server-renderable on the first anonymous request: the flyer `<img>` must still appear in the initial server-rendered HTML of `/events/[slug]` for crawlers and no-JavaScript readers, and the modal markup must mount only when opened on the client.
- Preserve the security and caching contract of `apps/web/src/lib/events-api.ts`: always reference `eventFlyerUrl(slug)` and never resolve or store a presigned R2 URL in component state or SSR HTML; add no hardcoded user-facing strings (enforced by `check-i18n-coverage.js`).

## Acceptance Criteria

- [x] On `/events/[slug]` for an event with `hasFlyer: true` (both upcoming and past events), the inline flyer retains its standardized `16:9` / `sm:3:2` cropped presentation, renders inside an accessible button trigger naming the event, and displays a subtle corner expand indicator.
- [x] Clicking or activating (Enter/Space) the detail flyer opens a modal dialog (`role="dialog"`, `aria-modal="true"`) showing the full flyer image with uncropped containment (`object-contain`) and moves focus to the Close button.
- [x] Dismissing the modal works via the Close button, clicking/tapping the backdrop outside the flyer panel, or pressing `Escape`, unmounts the dialog, restores body scrolling, and returns focus to the flyer trigger button.
- [x] On a mobile phone viewport (for example 360x800 or Pixel 7 width) with a tall portrait flyer (for example 9:16 or A4), the entire flyer and the Close button fit inside the visible `dvh` viewport without horizontal scroll or off-screen clipping, and the Close button has at least a 44x44 CSS px hit area.
- [x] When `hasFlyer` is `false` or when the flyer `<img>` fails to load (`onError`), the placeholder renders with no expand button, no corner icon, and clicking it opens no dialog.
- [x] On `/events` (`variant="card"`), `EventCard` renders no nested `<button>` inside its `<Link>` and clicking the card flyer navigates to `/events/[slug]` without opening a modal.
- [x] `dict-pt.ts` and `dict-en.ts` maintain identical keys and pass i18n coverage checks.
- [x] Changed files lint clean; `make test-web` and `make lint` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make test-web` and `make lint` — all new and existing event board/detail specs and i18n coverage checks pass.
2. Exercise the behaviour by hand (`make dev-api` and `make dev-web`): open `/events` (confirm clicking a card flyer navigates to `/events/[slug]`), open an event with a tall portrait flyer at desktop and mobile DevTools widths (confirm the corner expand affordance, full uncropped modal view, comfortable mobile Close button reachability, no horizontal overflow, and dismissal via Close, backdrop, and `Escape`), and open an event without a flyer (confirm the placeholder is not clickable).
3. `git diff --stat` confirms only scope-guardrail files changed.
