# RFC 0032: Events backoffice redesign: one page per event

**Date:** 2026-12-20
**Status:** Draft
**Author:** raphaelsilva
**Affected:**
- `apps/web/src/app/(protected)/admin/events/page.tsx` (becomes the *start* screen: search, status filter, the event list, *Novo evento*; the whole list is loaded, not its first 50 rows)
- `apps/web/src/app/(protected)/admin/events/new/page.tsx` (removed — creation moves to a dialog; the address redirects to the start screen with the dialog open)
- `apps/web/src/app/(protected)/admin/events/[eventId]/layout.tsx` (new — the event shell: path, title, status, audience, date, actions menu, tab bar; loads the event once for every tab)
- `apps/web/src/app/(protected)/admin/events/[eventId]/page.tsx` (today the single long form; becomes the *Conteúdo* tab: title, summary, description)
- `apps/web/src/app/(protected)/admin/events/[eventId]/schedule/page.tsx` (new — the *Data e local* tab)
- `apps/web/src/app/(protected)/admin/events/[eventId]/audience/page.tsx` (new — the *Público e contato* tab: audience, grants, WhatsApp)
- `apps/web/src/app/(protected)/admin/events/[eventId]/flyer/page.tsx` (new — the *Flyer* tab)
- `apps/web/src/app/(protected)/admin/events/[eventId]/charges/page.tsx` (new — the *Cobranças* tab, `admin` only; hosts today's `event-charges-panel.tsx`)
- `apps/web/src/app/(protected)/admin/events/[eventId]/settings/page.tsx` (new — the *Ajustes* tab: status, public address (slug), event id, archive)
- `apps/web/src/context/admin-event-context.tsx` (new — the event, `loading`, `error`, `refresh` and `replace`, shared by the shell and the tabs)
- `apps/web/src/components/admin/events/*` (the 464-line `EventForm` and `PublishControls` are split into the start screen, the shell, the create dialog and one form per tab; `AudienceSelector`, `WhatsappFields`, `SlugField`, `FlyerSection`, `event-datetime.ts` and `event-slug.ts` are kept and re-homed)
- `apps/web/src/components/admin/shared/*` (consumed as M34 leaves it; a prop a component lacks is the only change allowed — §7)
- `apps/web/src/i18n/dict-en.ts`, `dict-pt.ts` (new strings, identical keys)
- `apps/web/src/app/(protected)/admin/events/__tests__/*`, `components/admin/events/__tests__/*` (rewritten per screen; every parity row gets a test)

---

> **Builds on RFC 0029 / M33 and RFC 0030 / M34.** RFC 0029 (topics) is implemented and released.
> RFC 0030 (tasks) is approved and **M34 is not yet implemented**: its Phase 1 moves the
> non-topic components to `components/admin/shared/` and writes the *Backoffice: start screen +
> one page per item* section into `docs/architecture/web/design-system-spec.md`. This RFC applies
> that written rule to *Eventos* and **starts only after M34 Task 01 is merged** (see
> *Implementation Plan*).

## Summary

Apply to the admin *Eventos* screen the shape RFC 0029 gave to *Tópicos* and RFC 0030 gives to
*Tarefas*: **a start screen where the operator picks an event, and one page per event** —
`/admin/events/{id}` — whose body is a row of tabs: *Conteúdo*, *Data e local*, *Público e
contato*, *Flyer*, *Cobranças* (admin only) and *Ajustes*. The 464-line form that today holds
thirteen fields, two pickers, an uploader, the status buttons and a billing panel in one column
becomes one job per tab; creation becomes a short dialog; every event and tab gets an address;
every control works at 390 px. The three backoffice menus end up with the same header, tabs,
menus, dialogs and save behaviour, from the same components. Nothing the operator can do today is
lost (§ *Capability parity*), and **no API route, schema or permission changes** — frontend only.

## Motivation

The product owner, 2026-12-20, in substance: *redesign the admin Events menu so it follows the
same interface pattern developed in RFC 0029 and RFC 0030 for the Topics and Tasks menus —
frontend only.* RFC 0030 §6 (R6) already named events as the next menu to adopt the pattern
through its own RFC.

| Case today | What the operator meets | Covered by this RFC? |
|---|---|---|
| Editing an event | One column of five sections (basics, when, audience, contact, flyer), then *Salvar*, then the status buttons, then the charges panel — about four phone screens of scroll | Yes — a tab per job |
| Knowing what *Salvar* saves | It covers the fields above it but not the flyer (which saves on upload) nor the status (which saves on click); nothing says so | Yes — each tab states its own save rule |
| Creating an event | A full blank form at `/admin/events/new` with every section, most of which cannot be used yet (the flyer needs a saved event) | Yes — a dialog with the three things a draft needs |
| Finding an event | A status filter, no search; **only the first 50 events are listed** — the page asks for one page and shows `total`, so the 51st event is unreachable from the screen | Yes — search and the whole list |
| Acting on an event from the list | One *Editar* link per row; archiving needs opening the event and scrolling to the bottom | Yes — a row ⋯ menu, as in *Tópicos* and *Tarefas* |
| Archiving | `window.confirm`, unlike the dialogs of the other two menus | Yes — the shared `ConfirmDialog` |
| Seeing an event's money | The charges panel sits under the status buttons, at the very end of the form | Yes — its own tab, for the role that can read it |
| Moving between *Tópicos*, *Tarefas* and *Eventos* | Three layouts for the same gestures | Yes — the same components |

## Goals & Non-Goals

**Goals**
- A start screen at `/admin/events`: search, a status filter, the whole event list, *Novo evento*.
- A page per event with addressable tabs, usable at 390 px with 44 px touch targets.
- **Full capability parity** with the current screens (§ *Capability parity*), enforced by tests.
- The same visual identity and interaction rules as the topic and task pages, from
  `components/admin/shared/` — the rule written by M34.
- `EventForm` (464 lines) split into components small enough to test one at a time; no file under
  `admin/events/` above ~300 lines.
- Every recorded authoring decision of the current form kept: the slug derived once, the contact
  prefill that never clobbers a human, the grants saved and reported separately, the publish gate
  shown honestly, no delete.

**Non-Goals**
- No API, migration or permission change. Publishing stays `admin`-only
  (`middleware/publish-gate.ts`); a content creator still archives and moves to draft.
- No `GET /v1/admin/events/{id}`. The event keeps being found through the admin list
  (`findById` pages it), as today; adding the route is a backend change this RFC does not make.
- No change to the public board (`/events`, `/events/{slug}`), its audience rules or its SEO.
- No new event capability: no duplication, recurrence, registrations, attendance, bulk actions or
  hard delete (none exists in the API).
- No money written from the events backoffice. *Cobranças* stays read-only and links to the
  billing console's *Extras* tab, as the panel does today (RFC 0015 §8).
- No change to the status rules. The API accepts every transition between `draft`, `published`
  and `archived`; the screen keeps offering the ones it offers today.
- No change to `ActionMenu`, `ConfirmDialog`, the tab bar or any other shared component beyond a
  prop it lacks.

## Current State (for reference)

- **List** — `admin/events/page.tsx` (242 lines): title, filter pills (*Todos*, *Rascunho*, *Publicado*, *Arquivado*),
  `countLabel(total)`, rows with title, date, status badge, audience name and an *Editar* link.
  Archived rows are dimmed with a note. It calls `adminEvents.list({ status? })` **once, with no
  `limit`**, so the API's default of 50 applies (`DEFAULT_LIMIT`, `routes/admin/events.ts:301`):
  the count says 60 and the list shows 50.
- **Create** — `admin/events/new/page.tsx` renders the full `EventForm` with `event = null`; the
  draft is created on *Criar*, then the page routes to its editor. The create body carries no
  status: every event is born a draft.
- **Edit** — `admin/events/[eventId]/page.tsx` loads the event with `adminEvents.findById`, which
  pages the list 100 at a time (no `GET /{id}` exists), and renders `EventForm` and, for `admin`,
  `EventChargesPanel`.
- **`EventForm`** (`components/admin/events/EventForm.tsx`, 464 lines) — one `<form>`:
  - *Básico*: title, slug (`SlugField`: derived from the title only while creating and untouched;
    on a saved event locked behind an explicit *unlock*, and sent only when changed;
    `SlugConflict` has its own message), summary (≤ 500), location, Markdown content (textarea, no
    preview).
  - *Quando*: start and end as `datetime-local` in the event's timezone (`event-datetime.ts`),
    timezone as free text defaulting to `DEFAULT_EVENT_TIMEZONE`; start required, end after start.
  - *Público* (`AudienceSelector`): `public` (with a warning: it publishes the WhatsApp number to
    the open internet), `members`, `restricted` (default); groups and users pickers only for
    `restricted`. Grants are saved by `replaceAudience` **after** the event, with their own error
    (`GrantsFailed`) so a grant failure never reads as "nothing was saved".
  - *Contato* (`WhatsappFields`): number pre-filled from `brand.whatsapp`, message pre-filled from
    a dictionary template composed with the title and date while untouched, *Usar sugestão*, a
    contact label; on a saved event the message starts "touched", and editing the title warns that
    the stored message still names the old one.
  - *Flyer* (`FlyerSection`): the shared `MediaUploader` pointed at the event's presign / finalize
    endpoints, the image ceiling stated before a file is picked, and *Remover flyer* (the one
    `DELETE` of the router). It needs a saved event and saves at once.
  - One *Salvar* for the fields above it (`PATCH`, then `replaceAudience`), a *Salvo* status line.
  - *Publicação* (`PublishControls`): draft → *Publicar* (admin) / *Arquivar*; published →
    *Voltar para rascunho* / *Arquivar*; archived → *Publicar* (admin) / *Voltar para rascunho*. A content
    creator sees *Publicar* disabled with the reason printed; a `403` is still surfaced. Archive
    asks through `window.confirm`. Each saves at once.
- **Charges** (`[eventId]/event-charges-panel.tsx`, admin only) — read-only: price, summary
  figures, counts by status, the *pending online payment* flag (RFC 0026 §7) and a link to the
  *Extras* tab filtered on the event; it renders nothing for an event with no price and no charge.
- **Links into the screen** — the storage browser's owner cell (`storage-owner-cell.tsx`) and the
  billing charge dialog (`billing/charge-dialog.tsx`) link to `/admin/events/{id}`; both sidebars
  link to `/admin/events`.
- **Access** — `admin` and `content_creator`; anyone else is sent to the dashboard.
- **Tests** — the list page, the form and the charges panel have tests; `event-datetime` has unit
  tests.

## Proposed Design

Mock-ups of every screen below (desktop and 390 px): the design canvas named in *References*
(Q5).

### 1. Routes

| Route | Screen | Who |
|---|---|---|
| `/admin/events` | Start: pick an event | admin, content creator |
| `/admin/events/{id}` | Event · *Conteúdo* | admin, content creator |
| `/admin/events/{id}/schedule` | Event · *Data e local* | admin, content creator |
| `/admin/events/{id}/audience` | Event · *Público e contato* | admin, content creator |
| `/admin/events/{id}/flyer` | Event · *Flyer* | admin, content creator |
| `/admin/events/{id}/charges` | Event · *Cobranças* | admin |
| `/admin/events/{id}/settings` | Event · *Ajustes* | admin, content creator |

Tabs are route links, as in the topic and task pages; the base address is always *Conteúdo*, so
the two existing links into an event keep working unchanged. *Cobranças* is not listed in a
content creator's tab bar, and its address renders the shared not-found state for that role (the
billing API refuses them anyway). An unknown id renders the not-found state with a link back to
the start screen. `/admin/events/new` redirects to `/admin/events?new=1`, which opens the create
dialog, so a bookmark still works. The route folder keeps its name, `[eventId]`.

### 2. Data: one event, shared

`admin/events/[eventId]/layout.tsx` loads the event with `adminEvents.findById(id)` once and
exposes `{ event, loading, error, refresh, replace }` through `AdminEventContext`. Switching tabs
issues no request. `update`, `finalizeFlyer` and the status transitions already return the
updated `AdminEvent`; a tab hands it to `replace` instead of paging the list again, and `refresh`
is kept for the cases that return nothing (`replaceAudience`, `deleteFlyer`).

The start screen pages `adminEvents.list` with `limit: 100` until `total` is reached — the same
loop `findById` runs — so search and the filter work over every event, and the count and the list
always agree.

### 3. Start screen (`/admin/events`)

- **Search** by title, location or slug over the loaded list, ignoring case and accents
  (`topic-search`'s rule).
- **Status filter** — *Todos*, *Rascunho*, *Publicado*, *Arquivado*, applied to the loaded list
  (today it is a server query; with the whole list loaded it does not need to be).
- **The list** — one row per event, in the API's order (newest start first): title (a link that
  opens it), date and time in the event's timezone (`formatEventWhen`, as today), translated
  status badge, audience chip, and a ⋯ menu with *Renomear*, *Arquivar* and *Copiar ID*. An event
  whose end has passed carries a *Realizado* marker, computed the way the API computes "past"
  (`COALESCE(ends_at, starts_at + 1 day) < now`) — Q3. Archived events sit dimmed in a group after
  the live ones under the *Mostrar arquivados* toggle, sharing the rule and the device-kept state
  of the other two menus.
- **Novo evento** — §4.
- Loading, error-with-retry (a failed load is never shown as an empty tenant, as today) and empty
  states, reusing `EventStatePanel`.

### 4. Creating an event

A dialog (full screen under 640 px) asks for what a draft needs and nothing else: **title**,
**start** (date and time) and **timezone** (pre-filled with `DEFAULT_EVENT_TIMEZONE`), with the
**slug** shown under the title, derived from it until touched, exactly as `SlugField` does today.
*Criar rascunho* sends the same create body the form sends today — including the defaults the form
pre-fills (audience `restricted`, `whatsappNumber` from `brand.whatsapp`, the message composed from
the dictionary template with this title and date) — so a draft created here is identical to one
created by the old form. On success it opens the new event on *Conteúdo*. `SlugConflict` keeps the
dialog open with today's message on the slug field.

### 5. Event shell

- **Path** — `Eventos / {title}`; on a phone, one back link to the start screen.
- **Title + status badge + audience chip**, and the date line under them.
- **Actions menu (⋯)** — *Renomear*, *Arquivar* (or *Voltar para rascunho* on an archived event),
  *Copiar ID* — the shared `ActionMenu`. *Abrir no mural* is Q4.
- **Tab bar** — *Conteúdo*, *Data e local*, *Público e contato*, *Flyer*, *Cobranças* (admin
  only), *Ajustes*, in that order, from the shared tab bar fed with the event tab table. It scrolls
  sideways on a phone, as the topic bar does.

### 6. Tabs

Three tabs hold typed state, and each of them has its own *Salvar*, the *Alterações não salvas*
indicator, the sticky save bar on a phone and the unsaved-changes guard; each sends a
`PATCH /admin/events/{id}` with **only its own fields**. The other three save at once, as today,
and say so.

**Conteúdo** *(Salvar)* — title, summary (with its hint and 500-character cap) and the Markdown
description with the *Escrever* / *Visualizar* toggle of the topic and task pages (today there is
no preview). When the title changes and the stored WhatsApp message contains the stored title, a
note under the field says the contact message still names the old title and links to *Público e
contato* — the warning the single form gave in place, kept across tabs.

**Data e local** *(Salvar)* — start, end (optional, with its hint) and timezone, then location.
Validation is today's: start required, end after start, the wall time interpreted in the chosen
timezone through `event-datetime.ts`.

**Público e contato** *(Salvar)* — `AudienceSelector` unchanged (the `public` warning, pickers
only for `restricted`), then `WhatsappFields` unchanged (number, message, *Usar sugestão*,
contact label). They share one tab because the `public` warning is about the WhatsApp number.
*Salvar* sends the `PATCH`, then `replaceAudience` when the audience is `restricted`, and keeps
`GrantsFailed`'s own message: the event was saved, the grants were not.

**Flyer** *(saves at once)* — `FlyerSection` unchanged: the ceiling stated before a file is
picked, upload with progress through the shared `MediaUploader`, the current flyer previewed,
*Remover flyer* now confirmed through `ConfirmDialog`.

**Cobranças** *(read-only, admin only)* — `EventChargesPanel` unchanged in what it reads and
shows. Where today it renders nothing for a free event, the tab shows an empty state saying the
event has no price and no charge, with the same link to the *Extras* tab.

**Ajustes** — sections, as in the topic and task pages:
- **Status** — today's transitions from the current status: a draft offers *Publicar*; a
  published event *Voltar para rascunho*; an archived event *Publicar* and *Voltar para
  rascunho*. A content creator sees *Publicar* disabled with the *admin only* reason printed, and
  a `403` that arrives anyway is shown, as `PublishControls` does today. Each saves at once.
- **Endereço público** — the slug with today's lock and its explicit *unlock* override, the
  public address it produces (`/events/{slug}`), its own *Salvar* and the `SlugConflict` message.
  The slug moves here from the first section because changing it breaks every link already sent.
- **ID do evento** with a copy button.
- **Arquivar** with its confirmation (`ConfirmDialog` replaces `window.confirm`), stating that the
  event leaves the public board and can be brought back.

### 7. Shared components

Everything the pattern needs comes from `components/admin/shared/` as M34 leaves it:
`ConfirmDialog`, `Toast` / `useToast`, `SettingsSection`, the id-copy section, the *Escrever /
Visualizar* field, the sticky save bar, `ShowArchivedToggle` + `device-store`, the not-found state,
the tab bar fed by a tab table, `ActionMenu` and `useUnsavedChangesGuard`. If one of them lacks a
prop this RFC needs (for example a tab entry hidden by role), the prop is added there with a test,
and the topic and task tests stay green. Nothing event-specific moves into the shared folder, and
no shared component is forked into `components/admin/events/`.

### 8. Capability parity

The contract of this RFC; each row gets at least one web test, and the milestone is not done while
any row is uncovered.

| # | Today | After |
|---|---|---|
| 1 | List events with date, status and audience | Start screen list — now the **whole** list, with search |
| 2 | Filter by status; see the count | Status filter on the start screen; the count matches the rows |
| 3 | Archived events set apart, dimmed | Dimmed group after the live ones, under *Mostrar arquivados* |
| 4 | Create a draft (form at `/admin/events/new`) | *Novo evento* dialog; the old address opens it |
| 5 | Slug derived from the title while creating, editable until saved | Create dialog, same rule |
| 6 | Slug locked on a saved event; explicit override; `SlugConflict` message | *Ajustes* → *Endereço público* |
| 7 | Edit title | *Conteúdo*; *Renomear* in the row menu and the actions menu |
| 8 | Edit summary and Markdown content | *Conteúdo*, now with *Visualizar* |
| 9 | Edit location | *Data e local* |
| 10 | Edit start, end, timezone; start required, end after start | *Data e local*, same validation |
| 11 | Audience levels, the `public` warning, grants only for `restricted` | *Público e contato*, same `AudienceSelector` |
| 12 | Grants saved after the event, with their own error | *Público e contato*, same order and message |
| 13 | WhatsApp number pre-filled, message from the template, *Usar sugestão*, contact label | *Público e contato*, same `WhatsappFields`; the create dialog sends the same prefills |
| 14 | Warning when the title changes and the message names the old one | Note in *Conteúdo* linking to *Público e contato* |
| 15 | Upload a flyer, the ceiling stated first; remove it | *Flyer*, same `FlyerSection`; removal confirmed |
| 16 | Publish, `admin` only; disabled with the reason for a content creator; `403` shown | *Ajustes* → Status |
| 17 | Unpublish — *Voltar para rascunho* (published → draft) | *Ajustes* → Status |
| 18 | Archive (confirm); bring an archived event back to draft or publish it | *Arquivar* in the row menu, the actions menu and *Ajustes*; Status for the way back |
| 19 | Charges panel (admin): figures, counts, pending online payment, link to *Extras* | *Cobranças* tab, admin only |
| 20 | No delete anywhere | Unchanged |
| 21 | Open an event at `/admin/events/{id}` (storage browser, billing charge dialog) | Same address, now the shell on *Conteúdo* |
| 22 | Content creators author but cannot publish or read charges | Unchanged; *Cobranças* is not in their tab bar |

## Alternatives Considered

1. **Restyle the single form without changing its shape.** Cheapest, and an event form is long
   rather than wide, so the 1500 px split problem of the other two menus never existed here. But
   the mixed save model stays (one *Salvar* among sections that save at once), the phone scroll
   stays at four screens, and the menu stays unlike the other two. **Rejected**: RFC 0030 made the
   pattern the rule for the next menus (R6).
2. **Fewer tabs — merge *Data e local* into *Conteúdo*.** Four tabs plus *Cobranças*, the count of
   the other two menus. *Conteúdo* would then hold seven fields and two dates, which is most of the
   phone scroll this RFC removes. Kept as Q1.
3. **Contact in its own tab, apart from the audience.** Cleaner per tab, but the `public` warning
   is about the WhatsApp number, and splitting them puts the warning and the thing it warns about
   on different screens. **Rejected**.
4. **Charges inside *Ajustes*.** Avoids a role-dependent tab. But *Ajustes* is where an event is
   changed, and the charges are a read-only report from another console. **Rejected**.
5. **Add `GET /v1/admin/events/{id}` so the shell does not page the list.** Smaller reads, but an
   API change, and today's sizes do not need it. **Deferred** to a backend task if the list grows.

## Implementation Plan

About 4.5 dev days, frontend only. **Precondition: M34 Task 01 (shared components and the written
pattern) is merged into `main`.** Each phase leaves the screen working.

### Phase 1 — Event shell, context and the move of today's form (~1.5 d)
`AdminEventContext`, the `[eventId]` layout, the event tab table and tab bar, the actions menu,
the not-found state. *Conteúdo* and *Data e local* are carved out of `EventForm`; until the other
tabs exist, the remaining sections render on the base address below them so nothing is lost.

### Phase 2 — *Público e contato*, *Flyer*, *Cobranças* (~1 d)
The three tabs around the existing `AudienceSelector`, `WhatsappFields`, `FlyerSection` and
`EventChargesPanel`, the role-hidden tab, the title-change note, the flyer removal confirmation.

### Phase 3 — *Ajustes* (~0.5 d)
Status with today's transitions and publish gate, *Endereço público* with the slug lock, the id,
*Arquivar* through `ConfirmDialog`. `PublishControls` and the rest of `EventForm` are deleted.

### Phase 4 — Start screen, create dialog and parity pass (~1.5 d)
The new `/admin/events` with the paged list, search, filter, row menu and archived toggle; the
create dialog and the `/admin/events/new` redirect. One test per parity row, the i18n coverage
check, and a browser run at 390 px and 1280 px for `admin` and `content_creator`.

## Tradeoffs & Risks

| Risk | Mitigation |
|---|---|
| Six tabs (five for a content creator) on a 390 px bar | The shared bar scrolls sideways with 44 px targets, as the topic bar does; Q1 can cut one |
| Three tabs with their own *Salvar* | Each states its rule; only those three show unsaved state and guard navigation; the other tabs say they save at once |
| The title-change warning was in-form and now spans two tabs | Derived from stored values (title vs message), so it shows whenever it is true, not only right after a rename (row 14) |
| Loading the whole list instead of 50 rows | One request per 100 events — what `findById` already does on every edit; the `GET /{id}` route stays an option (Alternative 5) |
| The shell still pages the list to find one event | Unchanged from today; `replace` avoids re-paging after every write |
| M34 slips, and the shared folder does not exist yet | This RFC does not start before M34 Task 01; it does not fork the topic components |
| A parity row is dropped | The parity table is the acceptance list, one named test per row |

## Success Criteria

- Every row of *Capability parity* passes its test.
- At 390 px: creating an event, setting its date, restricting it to a group, uploading a flyer and
  archiving it are each completed with no horizontal page scroll and with controls of at least
  44 px.
- With more than 50 events, the start screen lists all of them and its count matches.
- `/admin/events/{id}` and its sibling routes reopen on the same event and tab after a reload; the
  storage browser and billing links still open the event.
- A content creator sees no *Cobranças* tab, a disabled *Publicar* with its reason, and every other
  tab working.
- No hardcoded user-facing string remains under the event backoffice; `check-i18n-coverage.js`
  passes and both dictionaries hold identical keys.
- An event page beside a topic page and a task page shows the same header, tab bar, menus and
  dialogs.
- `apps/api/**` and `packages/shared/**` are unchanged.

## Open Questions

- **Q1 — Six tabs or five?** Recommendation: six as proposed (*Data e local* apart), because the
  date fields are the ones most often corrected after a draft exists. The alternative merges them
  into *Conteúdo* (Alternative 2).
- **Q2 — Row menu contents.** Recommendation: *Renomear*, *Arquivar*, *Copiar ID*, matching
  *Tarefas*. *Publicar* is not offered in a row, for the same reason RFC 0029 R3 kept it out of
  the topic header.
- **Q3 — Mark past events on the start screen?** Recommendation: a *Realizado* marker on the row,
  computed client-side with the API's own predicate; no separate group, so the order stays the
  API's. Alternative: two groups, *Próximos* and *Realizados*.
- **Q4 — *Abrir no mural* in the actions menu?** A link to `/events/{slug}` for a published event.
  It is a new action (today there is none), though frontend-only. Recommendation: include it,
  shown only when the event is published.
- **Q5 — Does the RFC carry its own design canvas,** as RFC 0029 and RFC 0030 did (screens E1–E6,
  desktop and 390 px)? Recommendation: yes, under `docs/architecture/web/wireframe/project/`
  before approval.

## Resolved Decisions

- **R1 — Frontend only.** No API route, schema, migration or permission changes (product owner,
  2026-12-20).
- **R2 — The pattern of RFC 0029 and RFC 0030 is followed,** from the shared components M34 builds
  (product owner, 2026-12-20; RFC 0030 R6).

## References

- Relevant code: `apps/web/src/app/(protected)/admin/events/page.tsx`, `new/page.tsx`,
  `[eventId]/page.tsx`, `[eventId]/event-charges-panel.tsx`,
  `apps/web/src/components/admin/events/*`, `apps/web/src/lib/admin-events-api.ts`,
  `apps/api/src/routes/admin/events.ts`, `apps/api/src/middleware/publish-gate.ts`
- Design canvas: to be added (Q5)
- Milestone: — (to be derived once approved)
- Related RFCs: RFC 0029 (topics backoffice — the pattern; implemented), RFC 0030 (tasks backoffice
  — the shared folder and the written rule; M34), RFC 0015 §8 (the event charges panel), RFC 0026
  §7 (pending online payment flag)
