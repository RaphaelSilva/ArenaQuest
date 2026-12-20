# Task 02 — Frontend: Task shell, tab routes and the Conteúdo tab (Phase 2)

**Status:** ✅ Done
**Milestone:** [34 — Tasks backoffice redesign: one page per task](./milestone.md)
**RFC:** [RFC 0030](../../RFCs/0030-tasks-backoffice-redesign-one-page-per-task.md)
**Team:** Frontend Web
**Depends On:** [Task 01](./01-shared-backoffice-components-and-pattern.task.md)

## Summary

Give every task an address and its first tab. `/admin/tasks/{id}` — today an unlinked second copy of the editor — becomes the task shell: the path to the task, its title and its status in the build's language, a tab bar, and *Conteúdo* as the tab, where the title and the Markdown description are edited with *Escrever / Visualizar* and saved on their own. Leaving the tab with unsaved edits asks first. The existing list page keeps working, and each of its rows gains a link that opens the task at its address, so the two screens live side by side until Task 06 removes the list.

## Dependencies

- [Task 01](./01-shared-backoffice-components-and-pattern.task.md) — the shared tab bar, Markdown field, save bar, toast and not-found state.
- The admin topic shell (`admin/topics/[id]/layout.tsx`, `AdminTopicContext`) as the pattern for a context loaded once by a layout.
- Existing `client.adminTasks.getById`, `client.adminTasks.update` and `client.adminTopics.list`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/tasks/[id]/layout.tsx` (new) and `[id]/page.tsx` (rewritten), with their tests.
  - `apps/web/src/context/admin-task-context.tsx` (new) and its test.
  - `apps/web/src/components/admin/tasks/**` (new) — the shell header, the path, the tab table, the content form.
  - `apps/web/src/app/(protected)/admin/tasks/page.tsx` — only to add the link on each row.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **The context owns the task.** It loads the task detail and the topic list once per mount and exposes them with the loading and error states and a refresh; every tab reads from it, so switching tabs issues no request.
- **The base address is always *Conteúdo*.**
- **The tab bar lists only tabs whose route exists.** This task ships *Conteúdo* alone; Tasks 03 to 05 add theirs. The final order is fixed: *Conteúdo*, *Etapas*, *Tópicos*, *Ajustes*.
- **Same access rule as today.** `admin` and `content_creator` only; any other role is sent to the dashboard.
- **The tab saves only its own fields** — title and description. It never sends `status`.
- **The form is seeded from the task when the task changes, not on every refresh**, so a refresh caused elsewhere never wipes typed text.
- **The unsaved-changes guard** is the shared hook: every in-app link and a reload or close ask; the browser's Back button is not intercepted.
- **The status badge is translated.** No raw `draft` / `published` reaches the screen.
- **No backend change.** The screens call the existing admin task and topic routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin task routes are client components; every dynamic route file declares the edge runtime, as the admin topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **Design reference.** `docs/architecture/web/wireframe/project/ArenaQuest Admin Tarefas.html` and the topic pages in production; design tokens only.
- **Touch targets.** Every interactive control is at least 44 px in both dimensions at phone width.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/tasks/` or `components/admin/tasks/` exceeds about 300 lines.

## Scope

In:
- The task shell: path with a link to the start screen (one back link under 640 px), title, status badge, tab bar, loading state, and a not-found state with a link to `/admin/tasks` for an id that matches no task.
- *Conteúdo*: title, description with *Escrever / Visualizar*, its own save with success and error feedback, the *Alterações não salvas* indicator and the sticky save bar on a phone.
- A link on each row of the old list that opens the task at its address.
- Dictionary keys and tests: shell (path, not-found, access redirect, request counts) and content (request body, preview toggle, guard).

Out:
- *Ajustes* and the actions menu — Task 03. *Etapas* — Task 04. *Tópicos* — Task 05.
- Removing the list — Task 06.
- Any backend change.

## Acceptance Criteria

- [x] `/admin/tasks/{id}` shows the task's path, title, translated status and the *Conteúdo* tab after a reload.
- [x] An id that matches no task shows the not-found state with a link to `/admin/tasks`; a role other than `admin` or `content_creator` is sent to the dashboard.
- [x] Opening the shell issues one `GET /admin/tasks/{id}` and one `GET /admin/topics`.
- [x] Saving sends one `PATCH /admin/tasks/{id}` whose body has exactly `title` and `description`; an empty title is refused before any request.
- [x] *Visualizar* renders the typed Markdown with the catalog renderer and *Escrever* returns to the same text.
- [x] With unsaved edits, following the path link asks before leaving; declining keeps the text, accepting discards it; a clean form never asks.
- [x] Each row of the old list has a link to `/admin/tasks/{id}`, and the old screen still works as before.
- [x] At 390 px there is no horizontal page scroll, the save control is in view and every control is at least 44 px.
- [x] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [x] Changed files lint clean; `make test-web` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open a task from the old list's new link, edit title and description, save, and reload the address.
2. Type something and click the path link and the application sidebar: confirm the question appears and both answers behave.
3. Open a made-up id and confirm the not-found state; log in as a student and confirm the redirect.
4. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE` between `pt` and `en`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
