# Task 02 — Frontend: Topic shell, tab routes and the Conteúdo tab (Phase 2)

**Status:** 📝 Open
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-extract-page-components-and-topic-context.task.md)

## Summary

Give every topic an address and its first tab. `/admin/topics/{id}` opens a topic shell — the path to the topic, its title and status, a tab bar and, on a desktop, the list of its siblings — with *Conteúdo* as the tab: title, Markdown with an *Escrever* / *Visualizar* toggle, and tags, saved on their own. Leaving the tab with unsaved edits asks first. The existing tree page keeps working and each of its rows gains a link that opens the topic at its new address, so the two screens live side by side until Task 08 removes the tree.

## Dependencies

- [Task 01](./01-extract-page-components-and-topic-context.task.md) — `AdminTopicContext`, `topic-tree.ts` and the extracted components.
- Existing `apps/web/src/components/catalog/MarkdownViewer.tsx` (the preview) and `apps/web/src/components/admin/TagCombobox.tsx`.
- The catalog topic shell (`apps/web/src/app/(protected)/catalog/[id]/layout.tsx`, `TopicTabs`) as the pattern for route tabs under a shared layout.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/topics/[id]/layout.tsx` and `[id]/page.tsx` (new), with their tests.
  - `apps/web/src/components/admin/topics/**` — the shell header, the path, the tab bar, the sibling list, the not-found state, the content form, and the tree row's new link.
  - `apps/web/src/context/admin-topic-context.tsx`.
  - `apps/web/src/hooks/use-unsaved-changes-guard.ts` (new) and its test.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **The base address is always *Conteúdo*.** It never redirects by what the topic holds (RFC 0029, R4).
- **The tab bar lists only tabs whose route exists.** This task ships *Conteúdo* alone; Tasks 03 and 04 add theirs. The final order is fixed: *Conteúdo*, *Mídia*, *Subtópicos*, *Ajustes*.
- **Same access rule as today.** `admin` and `content_creator` only; any other role is sent to the dashboard.
- **The tab saves only its own fields** — title, content and tags by name. It never sends `status`, `visibility`, `estimatedMinutes`, `prerequisiteIds` or `tagIds`.
- **The unsaved-changes guard** asks on every in-app link (tabs, path, sibling list, the application sidebar) and on reload or close. The browser's Back button is not intercepted — the App Router has no way to hold a history navigation — and that limit is accepted (RFC 0029, *Tradeoffs*).
- **Preview reuses the catalog renderer**; no second Markdown pipeline and no side-by-side editor.
- **Responsive & accessible.** Tabs are links at least 44 px tall and the bar scrolls sideways when labels do not fit; on a phone the path collapses to one back link, the Markdown area takes the remaining height and the save control stays in view.
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- The topic shell: path with a link per segment (one back link under 640 px), title, status badge, tab bar, loading state, and a not-found state with a link to `/admin/topics` for an id that matches no topic.
- The sibling list beside the tab on a desktop: the parent's children in order, the current one marked, and a link up to the parent; for a root, the other roots.
- *Conteúdo*: title, Markdown with *Escrever* / *Visualizar*, tags; its own save with success and error feedback; the *Alterações não salvas* indicator.
- The unsaved-changes guard hook, used here and reused by Task 03.
- A link on each row of the old tree that opens the topic at its new address.
- Dictionary keys and tests: shell (path, not-found, access redirect, one list request), content (request body, preview toggle, guard).

Out:
- *Ajustes* — Task 03. *Mídia*, *Subtópicos* and the actions menu — Task 04.
- *Trocar de tópico* — Task 06.
- Removing the tree — Task 08.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/topics/{id}` shows the topic's path, title, status and the *Conteúdo* tab after a reload, including for a topic with children and no content.
- [ ] An id that matches no topic shows the not-found state with a link to `/admin/topics`; a role other than `admin` or `content_creator` is sent to the dashboard.
- [ ] Opening the shell issues one `GET /admin/topics`.
- [ ] Saving sends one `PATCH /admin/topics/{id}` whose body has exactly `title`, `content` and `tags`; a `content_creator` renaming a published topic succeeds.
- [ ] *Visualizar* renders the typed Markdown with the catalog renderer and *Escrever* returns to the same text.
- [ ] With unsaved edits, following a path link or a sibling link asks before leaving; declining keeps the text, accepting discards it; a clean form never asks.
- [ ] Each row of the old tree has a link to `/admin/topics/{id}`, and the old screen still works as before.
- [ ] At 390 px there is no horizontal page scroll, the save control is in view and tab targets are at least 44 px tall.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open a topic from the old tree's new link, edit title, content and tags, save, and reload the address.
2. Type something, click a sibling and the application sidebar: confirm the question appears and both answers behave.
3. Open a made-up id and confirm the not-found state; log in as a student and confirm the redirect.
4. As `content_creator`, rename a published topic.
5. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE` between `pt` and `en`.
6. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
7. `git diff --stat` confirms only scope-guardrail files changed.
