# Task 03 — Frontend: Ajustes tab (Phase 2)

**Status:** 📝 Open
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 02](./02-topic-shell-tab-routes-and-content-tab.task.md)

## Summary

Add the *Ajustes* tab at `/admin/topics/{id}/settings`: the place where a topic's status, visibility, estimated minutes and prerequisites are set, where its id can be read and copied, and where it is archived. It is the only place a topic is published, and the publish rules of today's form are carried over exactly — an `admin` is offered *Published*, a content creator is not unless the topic is already published, and a refused publish explains itself without losing what was typed. The tab is laid out as a list of sections so that later settings can be added without redesigning it.

## Dependencies

- [Task 02](./02-topic-shell-tab-routes-and-content-tab.task.md) — the shell, the tab bar and the unsaved-changes guard.
- The publish controls and messages of today's detail form (`canPublish`, `publishAdminOnly`, `publishForbidden`) and the six cases of `topics-page-publish.test.tsx`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/app/(protected)/admin/topics/[id]/settings/page.tsx` (new) and its tests.
  - `apps/web/src/components/admin/topics/**` — the settings sections and the tab bar entry.
  - `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts`.
- **The publish gate is not redesigned.** Who may publish is decided by the API; the tab only mirrors it, as the form does today.
- **`status` travels only when it changed.** The API refuses any body carrying `published` from a content creator, even for a topic that is already published, so an unchanged status is never sent.
- **The tab saves only its own fields** — `visibility`, `estimatedMinutes`, `prerequisiteIds`, and `status` when changed. It never sends `title`, `content` or tags.
- **Prerequisites stay a list of ids in this task** — the same field as today. Picking by title arrives with Task 06.
- **Archiving keeps today's confirmation text**, which says that descendants are archived too, and stays one-way: the tab offers no way to restore an archived topic.
- **Sections, not one long form.** Each group has a heading; adding a section later must not require restructuring the tab.
- **No backend change.** The screen calls the existing admin topic, tag and media routes through `useApiClient()`; `apps/api/**`, `packages/shared/**` and the generated API types stay untouched.
- **App Router conventions.** The admin topic routes are client components; every dynamic route file declares the edge runtime, as the catalog topic routes do. Add no server data fetching.
- **i18n.** No hardcoded user-facing strings under `apps/web/src/{app,components,hooks}/**`. Every label reads from the dictionary; `dict-en.ts` and `dict-pt.ts` keep identical keys; `check-i18n-coverage.js` must pass.
- **No new dependency.** Dialogs, menus and drag use what `apps/web` already has.
- **File size.** No source file under `admin/topics/` or `components/admin/topics/` exceeds about 300 lines.

## Scope

In:
- The *Ajustes* route and its entry in the tab bar, last in the order.
- Sections for status (with the helper text shown to a content creator), visibility (with today's help text), estimated minutes, prerequisites, the topic id with a copy button, and *Arquivar* with its confirmation.
- One save for the tab with success and inline error feedback, the *Alterações não salvas* indicator and the unsaved-changes guard.
- After an archive, the shell refreshes and stays on the topic, which now shows as archived.
- The six publish cases moved from the old page's test to this tab, plus tests for the request body, copy and archive.

Out:
- Prerequisites picked by title — Task 06.
- *Arquivar* in the actions menu and row menus — Task 04.
- Per-topic presentation settings — not in this milestone.
- Any backend change.

## Acceptance Criteria

- [ ] `/admin/topics/{id}/settings` opens the tab after a reload, and the tab bar shows it last.
- [ ] A `content_creator` on a draft is not offered *Published* and sees why; on a published topic the real status is shown and *Draft* can be chosen.
- [ ] An `admin` choosing *Published* and saving sends `status: 'published'`.
- [ ] Saving without touching the status sends a body with no `status` key; the body never has `title`, `content` or `tags`.
- [ ] A refused publish shows the publish message inline and keeps every value typed; a refusal on a save that did not try to publish shows the API's own message.
- [ ] The copy button puts the topic id on the clipboard and confirms it.
- [ ] *Arquivar* asks with the descendants warning, calls `DELETE /admin/topics/{id}` once on confirm, and the topic then shows as archived.
- [ ] With unsaved edits, following the *Conteúdo* tab link asks before leaving.
- [ ] No hardcoded user-facing string; new keys exist in both `dict-en.ts` and `dict-pt.ts`; `check-i18n-coverage.js` passes.
- [ ] The tab is usable at 390 px and by keyboard.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, publish a draft from *Ajustes*, change visibility and minutes, save, reload.
2. As `content_creator`, confirm *Published* is absent on a draft, move a published topic back to draft, and try nothing else.
3. Copy the id and paste it elsewhere; archive a topic with children and confirm the children are archived too.
4. Resize to 390 px; toggle `NEXT_PUBLIC_LANGUAGE`.
5. `make test-web` and `make lint`; run `check-i18n-coverage.js`.
6. `git diff --stat` confirms only scope-guardrail files changed.
