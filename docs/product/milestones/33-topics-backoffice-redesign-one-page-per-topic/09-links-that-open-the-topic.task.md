# Task 09 — Frontend: Links that open the topic (Phase 5)

**Status:** 📝 Open
**Milestone:** [33 — Topics backoffice redesign: one page per topic](./milestone.md)
**RFC:** [RFC 0029](../../RFCs/0029-topics-backoffice-redesign-one-page-per-topic.md)
**Team:** Frontend Web
**Depends On:** [Task 04](./04-media-and-subtopics-tabs-and-actions-menu.task.md)

## Summary

Now that a topic has an address, point at it from the two places that could not. In the storage browser, the owner link of a media object opens that topic's *Mídia* tab instead of the topics start screen. In `aq-mcp`, the `review_link` tool returns the topic's own backoffice address instead of the list plus a hint to find the topic by title. This is the one task of the milestone with a file outside `apps/web`.

## Dependencies

- [Task 04](./04-media-and-subtopics-tabs-and-actions-menu.task.md) — the `/admin/topics/{id}` and `/admin/topics/{id}/media` routes these links open.
- Existing `apps/web/src/components/admin/storage/storage-owner-cell.tsx`, whose media reference already carries the topic's id.
- Existing `review_link` in `scripts/mcp/tools/authoring.mjs` and its test in `authoring.test.mjs`.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/web/src/components/admin/storage/storage-owner-cell.tsx` and its test.
  - `scripts/mcp/tools/authoring.mjs` — the `review_link` tool only.
  - `scripts/mcp/tools/authoring.test.mjs` — the `review_link` assertions only.
  - `docs/onboarding.md` — the `review_link` row of the tools table only.
- **`review_link` stays a read.** Same input, same read-only annotation, same audit line; it still reads the topic first and still returns its id, title and status. No other tool, schema or behaviour of the MCP server changes.
- **The address is built from the label profile's web origin**, as today — never from an argument.
- **A media whose topic is gone keeps today's text** and gets no link to a topic that does not exist.
- **Release order.** The tool's link only resolves once the label's web deployment carries the routes from Tasks 02 to 04; this task merges after them.
- **No dictionary change is expected**; if a label is needed it goes in both dictionaries.
- **Cloud-agnostic.** No provider SDK and no new dependency on either side.

## Scope

In:
- The storage owner cell linking a media object to `/admin/topics/{topicId}/media`, with the stale code comment about the missing route removed.
- `review_link` returning `{webOrigin}/admin/topics/{topicId}`, with its description updated and the *select the topic by title* hint dropped.
- The tool's test and the onboarding table row updated to the new result.

Out:
- Links from other screens (missions, tasks, the admin home) — they do not point at a single topic today.
- Any other `aq-mcp` tool, and any API change.
- A link for event flyers or submissions in the storage browser.

## Acceptance Criteria

- [ ] In the storage browser, a media object's owner link has the address `/admin/topics/{topicId}/media` and opens that topic's *Mídia* tab.
- [ ] A media object whose topic no longer exists shows today's text and no topic link.
- [ ] `review_link` returns the url `{webOrigin}/admin/topics/{topicId}` with the topic's id, title and status, and no hint; a trailing slash on the web origin does not double.
- [ ] The tool keeps its read-only annotation, and the suite's tool-list and audit assertions are unchanged.
- [ ] `docs/onboarding.md` describes the new result.
- [ ] `node --test 'scripts/mcp/**/*.test.mjs'` passes.
- [ ] Changed files lint clean; `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. `make dev`; as `admin`, open the storage browser, follow a media object's owner link and land on the topic's *Mídia* tab.
2. `node --test 'scripts/mcp/**/*.test.mjs'`.
3. With a local `aq-mcp` pointed at the local API, call `review_link` for a draft and open the returned address.
4. `make test-web` and `make lint`.
5. `git diff --stat` confirms only scope-guardrail files changed.
