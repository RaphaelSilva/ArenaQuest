# Task 14 — Tooling: Migrate Google Drive markdown links to bucket media markers

**Status:** ✅ Done
**Kind:** Feature
**Team:** Tooling
**Priority:** Medium
**Found in:** Topic Ashirau Ippo Yonho (taibudo.com, 2026-12-20)

## Summary

An operator can run a one-off, idempotent CLI migration script (`scripts/content/migrate-drive-links.mjs`, exposed through `make migrate-drive-links-staging` and `make migrate-drive-links-prod`) against a label's staging or production environment to replace legacy `drive.google.com` links inside topic Markdown with ID-based bucket media markers (`[<label>](media:<mediaId>)`). The script operates exclusively through the public admin API (`GET /v1/admin/topics`, `GET /v1/admin/topics/{topicId}/media`, `PATCH /v1/admin/topics/{id}`), never contacts or modifies Google Drive, matches each link label only against `ready` media attached to the same topic (using normalized filename matching that handles hyphens/spaces, diacritics, and `.docx`-to-`.pdf` conversions), leaves unmatched or ambiguous links intact while reporting them, supports a read-only `--dry-run` report mode, and writes a local pre-migration snapshot under `.arenaquest/` that `--rollback <snapshot>` can replay to restore original topic Markdown.

## Motivation

- Early in the project, R2 media buckets were not operational yet, so topic Markdown linked directly to files hosted on Google Drive. Clicking those links navigates students off-site to Google Drive instead of keeping them inside the topic page.
- Observed on 2026-12-20 on the topic **Ashirau Ippo Yonho** (9th Kyu, `taibudo.com`): "About this topic" contains 11 `drive.google.com` links (10 `.mp4` videos in sections 4.1/4.2 and 1 `.docx` document in section 1). All 10 videos are already present in the topic's R2 bucket playlist (14 videos total), and link text matches the original filename (e.g. `VID-20230511-WA0028.mp4` in Markdown vs `VID 20230511 WA0028` in the playlist).
- Today, operators would have to edit every topic's Markdown by hand to replace each Drive URL with its bucket media ID, risking broken formatting or missed links.
- Roadmap context (decided 2026-12-20): (1) ID-based media marker format (`[name](media:ID)`) + in-page preview pop-up, (2) **this one-off Drive → bucket migration script**, (3) editor insertion modal, (4) `update_needed` flag and continuous job for the future. Item 1 is an operational prerequisite before running this script against production so students see rendered pop-ups for `media:ID` links.

## Scope

In:
- `scripts/content/migrate-drive-links.mjs` — zero-dependency ESM CLI that:
  - Accepts `--label <label>`, `-e|--env <staging|production>`, optional `--topic <uuid>` (restrict to a single topic), `--dry-run`, `--yes`, `--report <path>` (optional JSON report file), `--snapshot <path>` (override default snapshot path), and `--rollback <snapshot-path>`.
  - Fetches topics via `GET /v1/admin/topics` and, for each topic whose `content` contains at least one Markdown link to `drive.google.com`, fetches that topic's media via `GET /v1/admin/topics/{topicId}/media` (filtering to `status === 'ready'`).
  - Matches each Drive link's visible label against the same topic's `ready` media using normalized stems (NFC, lowercase, diacritics folded, hyphens/underscores/punctuation/whitespace collapsed to single spaces, file extension stripped) checked against `originalName` and `title`. Allows a `.docx` link label to match a `.pdf` media record with the same normalized stem (reflecting `scripts/media/convert-skipped.mjs`).
  - Replaces only unambiguous 1-to-1 matches with `[<original label>](media:<mediaId>)`, preserving original link order, link label text, surrounding descriptions, and all non-Drive links.
  - Reports every `unmatched` (0 candidates) and `ambiguous` (2+ candidates, listing candidate IDs and names) link for manual review without modifying those links in the Markdown.
  - Is idempotent: already-migrated `[<label>](media:<mediaId>)` links are ignored so a second run performs zero `PATCH` writes and never duplicates or corrupts markers.
  - In `--dry-run` mode, prints the full per-topic and aggregate report (`matched`, `unmatched`, `ambiguous`, topics to update) and performs zero `PATCH` requests and no production confirmation prompt.
  - Before the first write in a live run, writes a local JSON snapshot to `.arenaquest/drive-migration-snapshot-<label>-<env>-<timestamp>.json` storing `label`, `env`, `createdAt`, and per-topic `{ topicId, title, previousContent, updatedContent }`.
  - In `--rollback <snapshot-path>` mode, restores `previousContent` via `PATCH /v1/admin/topics/{id}` for every topic in the snapshot whose current `content` differs from `previousContent` (honouring `--dry-run` and production confirmation).
- `scripts/content/migrate-drive-links.test.mjs` — unit tests (`node --test`) covering Drive link detection, normalization (`VID-20230511-WA0028.mp4` ↔ `VID 20230511 WA0028`, diacritics, `.docx` → `.pdf`), matched/unmatched/ambiguous outcomes, preservation of order and descriptions, idempotency on re-run, `--dry-run` zero-write behaviour, snapshot creation, and `--rollback` restoration using a stubbed API client.
- `Makefile` — add `migrate-drive-links-staging` and `migrate-drive-links-prod` targets following the project's `-staging` / `-prod` naming convention, and add `scripts/content/migrate-drive-links.test.mjs` to `test-scripts`.
- `CLAUDE.md` — add a concise usage note under the content scripts section.

Out:
- Defining or rendering the `[name](media:ID)` marker syntax and in-page video/document preview pop-up (step 1 of the 2026-12-20 roadmap; separate RFC/task).
- Editor modal for inserting media markers (step 3 of the roadmap).
- `update_needed` flag and continuous migration job (step 4 of the roadmap).
- Contacting, moving, or deleting files in Google Drive (Drive files remain untouched as archive).
- Matching media across different topics (strictly same-topic matching to avoid false positives).
- Automatic D1 Time Travel bookmarking (scheduled D1 backups already exist; rollback is handled via the local JSON snapshot and `--rollback`).
- Any backend API, shared package, or frontend changes (`apps/api/**`, `apps/web/**`, `packages/shared/**`).

## Technical Constraints

- **Scope guardrail:** changes restricted to:
  - `scripts/content/migrate-drive-links.mjs`
  - `scripts/content/migrate-drive-links.test.mjs`
  - `Makefile`
  - `CLAUDE.md`
- Mirror `scripts/content/import-media.mjs`: stdlib-only ESM with zero external dependencies, pure exported helper functions for unit testing plus a CLI entrypoint guarded by `pathToFileURL(process.argv[1]).href`, reusing `createApiClient`, `resolveBaseUrl`, `withRetry`, and `API_ENVS` from `scripts/lib/api-client.mjs`, `confirmProduction` from `scripts/deploy/core.mjs`, and `scripts/lib/log.mjs`.
- **Security & data defaults:**
  - Credentials come strictly from `AQ_ADMIN_EMAIL` and `AQ_ADMIN_PASSWORD` environment variables (never argv, never written to snapshots, reports, or logs). `AQ_API_BASE_URL` loopback override is honoured through `resolveBaseUrl`.
  - No Google Drive OAuth credentials or network calls to Google APIs.
  - Every `PATCH /v1/admin/topics/{id}` sends only `{ content }` so `status`, `visibility`, `tags`, `order`, and `prerequisiteIds` are never altered.
  - Live writes against `-e production` require interactive confirmation via `confirmProduction` unless `--yes` (`CONFIRM=1` in Make) is passed; non-TTY without `--yes` aborts before writing.
  - Snapshot and report files are written under `.arenaquest/` (already gitignored).

## Acceptance Criteria

- [x] Running `migrate-drive-links.mjs --label <label> -e <env> --dry-run` scans all topics (or `--topic <uuid>`), reports exact counts and per-link details for `matched`, `unmatched`, and `ambiguous` Drive links, and issues zero `PATCH` requests.
- [x] Normalized filename matching resolves `VID-20230511-WA0028.mp4` against a topic media record named `VID 20230511 WA0028` (or `VID-20230511-WA0028.mp4`), folds diacritics/case, and resolves a `.docx` link against a `.pdf` media record with the same normalized stem within the same topic only.
- [x] Replaced links use `[<original label>](media:<mediaId>)` while preserving link order, label text, surrounding descriptions, and all non-Drive links; `unmatched` and `ambiguous` links remain untouched in the Markdown.
- [x] Running the migration twice against the same data is idempotent: the second run detects zero Drive links to rewrite and performs zero `PATCH` requests without duplicating or corrupting `media:<id>` markers.
- [x] Every live run with at least one topic to update writes a local JSON snapshot under `.arenaquest/` before issuing the first `PATCH`, and `--rollback <snapshot>` restores each modified topic's `previousContent` (skipping topics already restored).
- [x] Live writes against `-e production` prompt via `confirmProduction` (bypassed only by `--yes` / `CONFIRM=1`), and no credential value reaches stdout, stderr, snapshot, or report files.
- [x] `Makefile` exposes `migrate-drive-links-staging` and `migrate-drive-links-prod` and runs `scripts/content/migrate-drive-links.test.mjs` inside `make test-scripts`.
- [x] Changed files lint clean; `make test-scripts` green.
- [x] No diff outside the scope guardrail.

## Verification Plan

1. `make test-scripts` — all script test suites pass, including `scripts/content/migrate-drive-links.test.mjs`.
2. Exercise the CLI against a local API (`make dev-api` with `AQ_API_BASE_URL=http://localhost:8787`) on a seeded topic containing matched `.mp4` links, a `.docx` link matched to a `.pdf`, an unmatched Drive link, an ambiguous pair, and a regular non-Drive link:
   - Run with `--dry-run` and verify the report and zero mutations.
   - Run live, verify the snapshot file in `.arenaquest/` and the patched Markdown.
   - Re-run live and verify zero `PATCH` calls (idempotency).
   - Run with `--rollback <snapshot>` and verify the topic Markdown returns to its original text.
   - Verify `-e production` without `--yes` prompts for confirmation and aborts on non-TTY.
3. `git diff --stat` confirms only scope-guardrail files changed.
