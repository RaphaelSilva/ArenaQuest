# Task 02 — Frontend: Demonstrations tab inside the topic shell (Phase 1)

**Status:** ✅ Done
**Milestone:** [32 — Topic page redesign: tabs and video playlist](./milestone.md)
**RFC:** [RFC 0028](../../RFCs/0028-topic-page-redesign-tabbed-topic-page-and-ordered-video-play.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-topic-shell-tab-routes-and-discussion-block.task.md)

## Summary

Make the demonstrations page a tab. `/catalog/{id}/submissions` and `/catalog/{id}/submissions/{sid}` keep their addresses and now render inside the topic shell from Task 01 as the *Demonstrações* tab: the page drops its own breadcrumb and title, which the shell provides, and its *Mine* / *Class* / *All* tab bar becomes a segmented control with the same three values and the same `?tab=` behaviour, so there is never a tab bar inside a tab bar. Everything else — the quota line, upload, cards, viewer, move, moderation actions and the direct link — behaves exactly as it does today. Because the tab is its own route segment, its code and its list requests load only when the address is first visited.

## Dependencies

- [Task 01](./01-topic-shell-tab-routes-and-discussion-block.task.md) — the shell, the tab bar and the topic context this page now sits inside.
- Existing `SubmissionsPage` and its tabs (`MineTab`, `ClassTab`, `AllTab`), `QuotaLine`, `SubmissionViewer`, and `client.submissions.*`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/catalog/[id]/submissions/page.tsx`, `apps/web/src/app/(protected)/catalog/[id]/submissions/[sid]/page.tsx`.
  - `apps/web/src/components/catalog/submissions/SubmissionsPage.tsx` and its tests.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (only keys that become unused or are added for the segmented control).
- **Addresses are kept, not redirected.** Every stored or shared link to the two routes keeps working, including `?tab=mine|class|all`.
- **`?tab=` remains the demonstrations' own parameter.** The topic tabs are routes and must not read it.
- **No behaviour change inside the tab.** `tabsFor`, the staff default (*All*), the quota line rule and the direct-link logic are untouched.
- **App Router conventions.** The catalog topic routes are client components on the edge runtime today; keep them so. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Cloud-agnostic.** No provider SDK; the UI calls the existing clients, which target `NEXT_PUBLIC_API_URL`.
- **No rule changes.** Who may read or write notes, comments, submissions and media is decided by the API and is not touched here.

## Scope

In:
- Remove the page's breadcrumb, title and subtitle; reuse the topic from the shell's context instead of fetching it again.
- Replace the inner tab bar with a segmented control: same values, same default, same `?tab=` replace-navigation, keyboard usable with a visible focus state and the pressed state exposed to assistive technology.
- The page's not-found and error states render inside the shell without duplicating the shell's own not-found state.
- The direct-link route opens the viewer on the linked submission with the *Demonstrações* tab active.
- Updated component tests for the segmented control, the default per role and the direct link.

Out:
- The cross-topic *My demonstrations* page at `/submissions` — unchanged.
- Grid column counts at wide widths — Task 04.
- Any submissions rule, quota or API change (RFC 0020, RFC 0027).

## Acceptance Criteria

- [x] `/catalog/{id}/submissions`, `/catalog/{id}/submissions?tab=class` and `/catalog/{id}/submissions/{sid}` each open with the *Demonstrações* tab active after a reload; the last one opens the viewer.
- [x] The page shows one breadcrumb and one title — the shell's.
- [x] A student with sharing on sees *Mine* and *Class*; with sharing off only *Mine*; staff see *All* and *Mine* and land on *All*.
- [x] The submissions list is requested only after the tab's address is visited.
- [x] A submission the caller cannot see renders the not-found state and reveals nothing, as today.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] The surface is usable at phone, tablet and desktop widths and by keyboard where interactive.
- [x] Changed files lint clean; `make test-web` green for the affected specs.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as a student and as staff, open the tab, switch the segmented control, upload, open the viewer and follow a direct link.
2. Open a direct link to a submission the account cannot see and confirm the not-found state.
3. Reload on each address and use Back between tabs.
4. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
5. `git diff --stat` confirms only scope-guardrail files changed.
