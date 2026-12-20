# Milestone 35 — Events backoffice redesign: one page per event

**Status:** 📝 Draft
**Scope:** `apps/web` only (the admin events screens become a start screen, a create dialog and one tabbed page per event, built from the shared backoffice components of M34). No API, schema or permission change. Derived from [RFC 0032](../../RFCs/0032-events-backoffice-redesign-one-page-per-event.md).

> **Hard scope guardrail — read before opening any task.** This milestone may touch
> only: the admin event routes under `apps/web/src/app/(protected)/admin/events/**` (the
> start page, the `new/` redirect, the `[eventId]/` layout, its tab pages
> `page.tsx`, `audience/`, `flyer/`, `charges/`, `settings/`, the charges panel, and their
> tests); `apps/web/src/context/admin-event-context.tsx` and its test;
> `apps/web/src/components/admin/events/**` and its tests (`EventForm.tsx` and
> `PublishControls.tsx` are deleted once replaced; `AudienceSelector`, `WhatsappFields`,
> `SlugField`, `FlyerSection`, `event-datetime.ts`, `event-slug.ts` are kept and may only be
> re-homed or given a prop); `apps/web/src/components/admin/shared/**` **only** to add a prop
> a component lacks, with its test, leaving the topic and task tests green; and both i18n
> dictionaries. It **cannot start before M34 Task 01** (the shared folder) is merged into
> `main`. It is **not** an opportunity to: change any API route, OpenAPI schema, migration or
> permission — publishing stays `admin`-only and a content creator keeps archiving and moving
> to draft; add `GET /v1/admin/events/{id}` (the event is still found through the paged list);
> touch the public board (`/events`, `/events/{slug}`), its audience rules or its SEO; write
> money from the events backoffice (*Cobranças* stays read-only); add an event capability
> other than *Abrir no mural* (no duplication, recurrence, registrations, attendance, bulk
> actions or delete); change which status transitions are offered; change how the topic or
> task screens look or behave; fork a shared component into `components/admin/events/`; or
> touch the links into events from the storage browser and the billing charge dialog (their
> address keeps working unchanged). If a refactor opportunity is spotted outside this scope,
> file a separate task — do not bundle it.

---

## 1. Objectives

- **A start screen where the operator picks an event.** `/admin/events` offers search, a
  status filter, the **whole** event list (not its first 50 rows) and *Novo evento*.
- **Creating an event takes three fields.** A dialog asks for title, start and timezone (slug
  derived), and creates a draft identical to the one today's form creates.
- **One page per event, with an address.** `/admin/events/{id}` and its sibling routes show one
  job at a time — *Conteúdo*, *Público*, *Flyer*, *Ajustes*, plus *Cobranças* for `admin` — and
  can be linked, reloaded and bookmarked.
- **Usable on a phone.** A content creator's four tabs fit a 390 px bar with no sideways
  scroll; every action is reachable at 390 px with touch targets of at least 44 px.
- **Full capability parity.** Each of the 23 rows of RFC 0032 *Capability parity* has a home in
  the new screens and a test that proves it.
- **One visual identity for the three menus.** An event page uses the header, tab bar, menus,
  dialogs and save bar of the topic and task pages, imported from `components/admin/shared/`.
- **The recorded authoring decisions survive the split.** The slug derived once, the contact
  prefill that never clobbers a human, grants saved and reported separately, the publish gate
  shown honestly, no delete.
- **A screen that can be tested in pieces.** The 464-line `EventForm` is replaced by one form per
  tab; no source file under `admin/events/` exceeds about 300 lines.

Out of scope (explicit, from RFC 0032 Non-Goals):
- **Any API, migration or permission change** — publishing stays `admin`-only (RFC 0032, R1).
- **`GET /v1/admin/events/{id}`** — a backend task if the list ever grows (RFC 0032,
  *Alternatives §5*).
- **The public board** — `/events` and `/events/{slug}` are untouched.
- **New event capabilities** — duplication, recurrence, registrations, attendance, bulk actions,
  delete. *Abrir no mural* is the one new action (R6).
- **Money writes** — *Cobranças* is read-only and links to the billing console's *Extras* tab.
- **Any change to the offered status transitions.**
- **A design canvas** — none is produced (R7).

---

## 2. Functional Requirements

**Access**
- Every screen answers `admin` and `content_creator`; any other role is sent to the dashboard,
  as today. *Cobranças* exists for `admin` only.

**Start screen (`/admin/events`)**
- The list holds every event, loaded page by page until the API's `total`; the count shown
  matches the rows.
- Search matches title, location or slug, ignoring case and accents.
- A status filter offers *Todos*, *Rascunho*, *Publicado* and *Arquivado*, applied to the loaded
  list.
- Each row shows title (opens the event), date and time in the event's timezone, status in the
  build's language, audience, and a *Realizado* marker when the event is past by the API's
  predicate (`COALESCE(ends_at, starts_at + 1 day) < now`); the order is the API's.
- The row menu offers *Renomear*, *Arquivar* and *Copiar ID* — never *Publicar*.
- Archived events are dimmed, in a group after the live ones, under the shared *Mostrar
  arquivados* toggle.
- Loading, a failed load with a retry (never shown as an empty list), no events at all and no
  search match each have a state.

**Creating**
- *Novo evento* opens a dialog (full screen under 640 px) with title, start and timezone
  (pre-filled), and the slug derived from the title until touched.
- The create body carries the same defaults today's form sends: audience `restricted`, the
  brand's WhatsApp number and the message composed from the dictionary template.
- On success the new event opens on *Conteúdo*; a slug conflict keeps the dialog open with
  today's message.
- `/admin/events/new` lands on the start screen with the dialog open.

**Event shell (`/admin/events/{id}` and its tabs)**
- Above every tab: the path (on a phone, one back link), the title, the status, the audience and
  the date.
- Tabs in a fixed order — *Conteúdo*, *Público*, *Flyer*, *Ajustes*, then *Cobranças* for
  `admin` — each with its own address; the base address is always *Conteúdo*.
- A reload, a pasted link and the Back button land on the same event and tab.
- Opening an event finds it once; switching tabs issues no request; a write that returns the
  event updates the page without searching for it again.
- The actions menu offers *Renomear*, *Arquivar* (or *Voltar para rascunho* on an archived
  event), *Copiar ID* and, on a published event only, *Abrir no mural*, which opens
  `/events/{slug}` in a new tab.
- An id that matches no event — and *Cobranças* for a content creator — shows the not-found
  state with a link to the start screen.

**Conteúdo** *(own Salvar)*
- Title, summary (500-character cap), start, end and timezone, location and the Markdown
  description with *Escrever* / *Visualizar*; saves only those fields.
- Today's validation: title and start required, end after start.
- When the stored WhatsApp message contains the stored title and the title is being changed, a
  note says the message still names the old title and links to *Público*.

**Público** *(own Salvar)*
- The three audience levels with the `public` warning; group and user pickers only for
  `restricted`.
- WhatsApp number, message, *Usar sugestão* and contact label, as today.
- *Salvar* writes the event, then the grants when `restricted`; a grant failure says the event
  was saved and the grants were not.

**Flyer** *(saves at once)*
- The image ceiling stated before a file is picked, upload with progress, the current flyer,
  and *Remover flyer* after a confirmation.

**Cobranças** *(read-only, admin only)*
- Today's figures, counts by status, pending online payment line and link to *Extras* filtered
  on the event; an event with no price and no charge shows an empty state with the same link.

**Ajustes**
- *Status* offers today's transitions: a draft *Publicar*; a published event *Voltar para
  rascunho*; an archived event *Publicar* and *Voltar para rascunho*. A content creator sees
  *Publicar* disabled with the reason; a `403` that arrives anyway is shown. Saves at once.
- *Endereço público*: the slug locked with an explicit unlock, the address it produces, its own
  *Salvar* and the slug-conflict message.
- The event id with a copy button, and *Arquivar* after a confirmation saying the event leaves
  the public board and can be brought back.

**Unsaved changes**
- *Conteúdo*, *Público* and *Endereço público* show *Alterações não salvas* while edited, keep
  their control in view on a phone, and ask before an in-app link, a reload or a close discards
  the edits. The other surfaces say they save at once.

**Cross-cutting**
- No change to who may read, write or publish events.
- Every new label exists in both dictionaries; labels no screen uses any more are removed from
  both.

---

## 3. Acceptance Criteria

- [ ] Each of the 23 rows of RFC 0032 *Capability parity* is covered by at least one web test
      whose name carries the row number, and all of them pass.
- [ ] With 120 events stubbed, the start screen issues `GET /admin/events?limit=100&offset=0`
      and `…offset=100`, lists 120 rows and shows a count of 120.
- [ ] `/admin/events/{id}`, `…/audience`, `…/flyer`, `…/settings` and (as `admin`)
      `…/charges` each open on the right event and tab after a reload.
- [ ] Switching between tabs issues no request; saving *Conteúdo* does not page the list again.
- [ ] Saving *Conteúdo* sends a `PATCH` whose body has only `title`, `summary`, `content`,
      `location`, `startsAt`, `endsAt` and `timezone`; saving *Público* sends only `audience`,
      `whatsappNumber`, `whatsappMessage`, `contactLabel`, then `PUT …/audience` only when
      `restricted`.
- [ ] The create dialog sends `POST /admin/events` with the typed title, start and timezone, the
      derived slug, audience `restricted` and the same WhatsApp prefills as the old form, and
      lands on `/admin/events/{newId}`; `/admin/events/new` opens the dialog.
- [ ] As a `content_creator`: the tab bar lists four tabs, `…/charges` shows not-found,
      *Publicar* is disabled with its reason, and no `adminBilling` call is made.
- [ ] At 390 px the content creator's tab bar shows its four tabs with no sideways scroll.
- [ ] *Arquivar* and *Remover flyer* send nothing until confirmed; `window.confirm` no longer
      appears under `admin/events`.
- [ ] The row menu has no *Publicar*; *Abrir no mural* appears only on a published event and
      targets `/events/{slug}`.
- [ ] A past event carries *Realizado* and a future one does not, for an event with and without
      `endsAt`.
- [ ] With unsaved edits in *Conteúdo*, following the *Flyer* tab link asks before leaving, and
      declining keeps the typed text.
- [ ] At 390 px: creating an event, setting its date, restricting it to a group, uploading a
      flyer and archiving it are each completed with no horizontal page scroll and every control
      used at least 44 px in both dimensions.
- [ ] The storage browser and billing charge dialog links to `/admin/events/{id}` open the
      event's *Conteúdo* tab, with their own tests unchanged.
- [ ] The topic and task screens pass their existing tests, with no change to their assertions.
- [ ] `EventForm.tsx`, `PublishControls.tsx` and the old list and edit pages no longer exist.
- [ ] No source file under `apps/web/src/app/(protected)/admin/events/` or
      `apps/web/src/components/admin/events/` exceeds about 300 lines, tests excluded.
- [ ] `check-i18n-coverage.js` passes with identical keys in both dictionaries.
- [ ] `apps/api/**`, `packages/shared/**`, `apps/api/openapi.json` and
      `apps/web/src/lib/api-types.gen.ts` are unchanged.
- [ ] `make lint`, `make test-api` and `make test-web` pass.
- [ ] No diff outside the scope declared in the guardrail.

---

## 4. Specific Stack

- **Backend:** none. The screens call the existing `GET /admin/events` (paged), `POST` and
  `PATCH /admin/events/{id}`, `PUT …/audience`, the flyer presign / finalize / `DELETE`, and,
  for `admin`, the billing extras and aging reads the charges panel already makes — through
  `useApiClient()` (`lib/admin-events-api.ts`, `lib/admin-billing-api.ts`).
- **Shared:** none.
- **Frontend:** Next.js 15 App Router; the event routes are client components on the edge
  runtime under a shared `layout.tsx`, as the topic and task routes are; a React context holds
  the event; React 19; Tailwind CSS v4; both i18n dictionaries; `check-i18n-coverage.js`.
  Reused from `components/admin/shared/` (M34): `ActionMenu`, `ConfirmDialog`, `Toast`,
  `SettingsSection`, the id-copy section, the *Escrever / Visualizar* field and the catalog's
  `MarkdownViewer`, the sticky save bar, `ShowArchivedToggle` + `device-store`, the not-found
  state, the tab bar, `useUnsavedChangesGuard`, `topic-search`'s normaliser. Kept from today:
  `AudienceSelector`, `WhatsappFields`, `SlugField`, `FlyerSection` + `MediaUploader`,
  `event-datetime.ts`, `event-slug.ts`, `formatEventWhen`, `EventStatePanel`.
- **Design reference:** no canvas (R7); the topic pages (M33) and task pages (M34).
- **Tests:** Vitest + React Testing Library (web). The `qa` skill's browser runner for the
  390 px and 1280 px checks, as `admin` and as `content_creator`.

---

## 5. Task Breakdown

Six frontend tasks, following RFC 0032 *Implementation Plan*. Task 01 also depends on M34 Task 01
(the shared components folder) being merged into `main`.

| # | Task File | Phase | Team | Status |
|---|-----------|-------|------|--------|
| 01 | [Event shell, tab routes and the Conteúdo tab](./01-event-shell-tab-routes-and-content-tab.task.md) | 1 | Frontend | ☐ Open |
| 02 | [Público tab](./02-audience-tab.task.md) | 2 | Frontend | ☐ Open |
| 03 | [Flyer and Cobranças tabs](./03-flyer-and-charges-tabs.task.md) | 2 | Frontend | ☐ Open |
| 04 | [Ajustes tab and the event actions menu](./04-settings-tab-and-actions-menu.task.md) | 3 | Frontend | ☐ Open |
| 05 | [Start screen and create dialog; the old screens are removed](./05-start-screen-and-create-dialog.task.md) | 4 | Frontend | ☐ Open |
| 06 | [Parity pass](./06-parity-pass.task.md) | 4 | Frontend | ☐ Open |

Dependency graph:

```
M34·01 ──► 01 ──┬──► 02 ──┐
                ├──► 03 ──┼──► 05 ──► 06
                └──► 04 ──┘
```

**Recommended execution order:** `01` → `02` → `03` → `04` → `05` → `06`.
After `01`, tasks `02`, `03` and `04` touch different tabs and can run in parallel. Until each
lands, the sections it moves keep rendering on the event's base address below *Conteúdo*, so no
PR leaves the operator without a capability. `05` is the task that deletes `EventForm`, the old
list and `/admin/events/new`, and must come after `02`–`04`.

Each task is intended to land as an independent PR with `make lint`, `make test-api`, and
`make test-web` passing.

---

## 6. Decisions recorded (from RFC 0032 "Resolved Decisions")

1. **Frontend only** — no API route, schema, migration or permission change (R1).
2. **The RFC 0029 / RFC 0030 pattern, from M34's shared components** — nothing forked, a missing
   prop added in the shared folder (R2).
3. **Four tabs, *Cobranças* a fifth for `admin` only** — *Data e local* joins *Conteúdo* so a
   content creator's bar fits 390 px; *Cobranças* is last, so the common tabs stay in view (R3).
4. **No *Publicar* in the row menu** — publishing lives in *Ajustes* only (R4).
5. **Past events carry a *Realizado* marker** — computed with the API's predicate; no grouping,
   the API's order kept (R5).
6. ***Abrir no mural*** — in the actions menu, on a published event only; the one new action (R6).
7. **No design canvas** — the topic and task pages are the visual reference (R7).
8. **The whole list is loaded** — today's single unpaged call shows 50 of `total`; the start
   screen pages to `total` (RFC 0032, *Current State* and §2).
9. **The old screens are removed last** — `EventForm` and the list go only after every tab
   exists (RFC 0032, *Implementation Plan*).

---

## 7. Definition of Done (milestone level)

- [ ] All tasks marked Done with every acceptance box checked.
- [ ] All milestone-level acceptance criteria in §3 pass.
- [ ] `make lint`, `make test-api`, and `make test-web` pass green.
- [ ] Closeout note written at `./closeout-analysis.md`.
- [ ] RFC 0032 status set to `Implemented` in its header and
      `docs/product/RFCs/README.md`; deferred items remain backlog.
- [ ] No diff outside the scope declared in the guardrail.
