# Task 14 — Backend: Task topic-link routes validate topicNodeIds while controller and client use topicIds

**Status:** 📝 Open
**Kind:** Bug
**Team:** Backend API
**Priority:** High
**Found in:** Milestone 34, Task 05 (PR #106), 2026-12-20

## Summary

An `admin` or `content_creator` cannot link a topic to a task, nor to a task stage. The two link routes validate a request body field named `topicNodeIds`, while the controller behind them reads `topicIds` and the web client sends `topicIds`. The web client is therefore always answered `400`, and a caller that sends the field the route asks for is answered `200` while the stored link list is **cleared**. The flow is blocked on every screen that uses it — the old checkbox editor and the *Tópicos* tab and *Tópicos da etapa…* dialog of Milestone 34 alike — and the second form loses data. It is reproducible on the local replica and on the `m34` preview of arenaquest staging; production runs the same route code but was not probed.

Because a link cannot be stored, a published task can never carry topics, the *linked topic not published* publish refusal can never be met in practice, and RFC 0030 stays *Approved* with one acceptance criterion of Milestone 34 open until this is fixed.

## Reproduction

1. Starting state: the local replica (`make setup`, `make dev-api`) or a staging preview; an account with role `admin`; one task and one published topic. Take an access token from `POST /v1/auth/login`.
2. Send what the web client sends:
   `POST /v1/admin/tasks/{taskId}/topics` with body `{"topicIds":["<topicId>"]}`.
3. Send what the route schema asks for, on a task that already has a link (insert one in the local D1 if none can be created):
   `POST /v1/admin/tasks/{taskId}/topics` with body `{"topicNodeIds":["<topicId>"]}`.
4. Repeat steps 2 and 3 on `POST /v1/admin/tasks/{taskId}/stages/{stageId}/topics`.
5. **Expected:** step 2 answers `200` with the stored ids and `GET /v1/admin/tasks/{taskId}` lists the topic; a body the route does not accept is answered `400` and changes nothing.
6. **Actual:** step 2 answers `400`:

   ```
   {"success":false,"error":{"issues":[{"code":"invalid_type","expected":"array","received":"undefined","path":["topicNodeIds"],"message":"Required"}],"name":"ZodError"}}
   ```

   Step 3 answers `200 {"topicIds":[]}`. Measured on the local API on 2026-12-19 (steps 2 and 3, on a task with no stored link) and on `https://m34-api-staging.raphael-1d2.workers.dev` on 2026-12-20 (step 2). The clearing of an existing link list follows from the code below and was not measured on a task that had one — see *Root Cause*.

## Root Cause

**Established** (read in the code):

- `apps/api/src/routes/admin/tasks.ts` declares both link routes (`replaceTaskTopicsRoute`, `replaceStageTopicsRoute`) with a request body of `{ topicNodeIds: string[] (uuid) }`, and hands `c.req.valid('json')` to the controller unchanged.
- `apps/api/src/controllers/admin-task-linking.controller.ts` defines `ReplaceTopicsSchema` as `{ topicIds: string[] }` and reads `body.topicIds` in `replaceTaskTopics` and `replaceStageTopics`. With the route's body, `body.topicIds` is `undefined`, the incoming set is empty, and the controller replaces the stored list with an empty one.
- `apps/web/src/lib/admin-tasks-api.ts` (`setTaskTopics`, `setStageTopics`) sends `{ topicIds }`.
- The same two routes declare a `200` response shaped as an array of link rows (`id`, `taskId`, `topicNodeId`, `stageId`), while the controller returns `{ topicIds: string[] }`. `apps/api/openapi.json` and `apps/web/src/lib/api-types.gen.ts` carry both wrong shapes.
- The route schemas date from commit `77c8252` (2026-05-26, the migration of the `/admin` module to OpenAPI routes); the controller kept its own schema.
- No test sends a request through these two routes: `test/controllers/admin-task-linking.controller.spec.ts` calls the controller directly with `{ topicIds }`, and there is no `admin-tasks` router spec. That is why the suite is green.

**Not established:**

- Whether production answers the same way — it runs the same route code, but no request was sent to it.
- The `200` that clears an existing list was observed only on a task with no stored link; confirm it on a task that has one before the fix, as the first step.
- Whether any caller other than the web client (a script, the `aq-mcp` tools, an import) uses these routes with either field name. Search before choosing the name to keep.
- Why the type checker accepts a `{ topicNodeIds }` body where the controller expects `{ topicIds }`.

## Scope

In:
- One field name on the wire, the same in the route schemas, the controller and the web client. `topicIds` is the name two of the three already use and the one the controller answers with; choosing the other is allowed only if the search above finds a reason, and then every side changes together.
- The declared `200` response of both routes matching what the controller returns.
- A body that carries no usable id list answered `400` with nothing written — never an empty list stored by accident. An explicit empty array still clears the links, as today.
- `apps/api/openapi.json` and `apps/web/src/lib/api-types.gen.ts` regenerated from the routes.
- Router-level regression tests for both routes.

Out:
- Any change to the linking rules themselves (`UNKNOWN_TOPIC_IDS`, `LINKED_TOPIC_NOT_PUBLISHED`, `STAGE_TOPIC_NOT_IN_TASK`, the stage-link pruning).
- Any change to the task backoffice screens of Milestone 34.
- Closing Milestone 34's open boxes (milestone §3 and Task 07) and setting RFC 0030 to *Implemented* — a docs change of its own, made once linking is confirmed in a browser after this fix.
- Router specs for the other admin task routes — a wider gap, to be filed on its own if wanted.
- A general audit of route schemas against their controllers.

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `apps/api/src/routes/admin/tasks.ts` — the two link routes only.
  - `apps/api/src/controllers/admin-task-linking.controller.ts` — only if the schema is to be shared with the route or tightened.
  - `apps/api/test/routes/` — a new router spec for the two routes; `apps/api/test/controllers/admin-task-linking.controller.spec.ts` only if a controller contract changes.
  - `apps/api/openapi.json` and `apps/web/src/lib/api-types.gen.ts` — regenerated output only (`pnpm --filter api dump-openapi`, `pnpm --filter web gen:api-types`), never edited by hand.
  - `apps/web/src/lib/admin-tasks-api.ts` and its test — only if the field name kept is not `topicIds`.
- The fix must not change behaviour outside the reproduced path.
- **One schema, not two.** The route and the controller must not each own a copy of the body shape again; whichever owns it, the other reads it.
- **The OpenAPI diff is a breaking change on paper.** A required request property is renamed and a response shape changes, so the PR-only `oasdiff breaking` step of `ci.yml` is expected to fail. The contract being replaced never worked for any known caller; the PR needs the `breaking-change` label, which only the owner applies.
- **Validation stays `@hono/zod-openapi` on the route** (`createRoute`), as every admin route does; no decorator, no second validation layer.
- No migration, no new binding, no permission change: both routes keep their current role guard.

## Acceptance Criteria

- [ ] `POST /v1/admin/tasks/{id}/topics` with the body the web client sends answers `200` with the stored ids, and `GET /v1/admin/tasks/{id}` then lists them.
- [ ] `POST /v1/admin/tasks/{id}/stages/{stageId}/topics` behaves the same for a stage, for topics already linked to the task.
- [ ] A body without the id list — the old field name included — answers `400` and the stored links are unchanged.
- [ ] An explicit empty list answers `200` and clears the links.
- [ ] The existing refusals still answer as before through the routes: an unknown id, a topic that is not published on a published task, a stage topic outside the task.
- [ ] A regression test pins the fixed behaviour (it fails on the old code): a router spec sends real requests to both routes and asserts the status and the stored links.
- [ ] `apps/api/openapi.json` and `apps/web/src/lib/api-types.gen.ts` are regenerated and declare, for both routes, the request and the `200` response the API really uses; the CI freshness checks on both files pass.
- [ ] The search for other callers of the two routes is recorded in the PR description, with its result.
- [ ] On a staging preview, linking a topic to a task and to a stage from the Milestone 34 screens succeeds, and a task with a draft linked topic is refused publishing with the *linked topic not published* reason.
- [ ] `make lint`, `make test-api` and `make test-web` green.
- [ ] No diff outside the scope guardrail.

## Verification Plan

1. Run the reproduction steps on the old code and confirm the `400`, and the cleared list on a task that has a stored link.
2. Write the router spec first and watch it fail; apply the fix; run the reproduction again, then `make test-api`, `make test-web` and `make lint`.
3. Regenerate `openapi.json` and the web types; confirm the diff touches only the two link routes.
4. Deploy a staging preview and link a topic to a task and to a stage in the browser, as `admin` and as `content_creator`; try to publish a task with a draft linked topic.
5. `git diff --stat` confirms only scope-guardrail files changed.
