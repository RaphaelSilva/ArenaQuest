import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import { AdminEventsApiError, type AdminEvent } from '@web/lib/admin-events-api';
import { brand } from '@web/lib/brand';

const d = dictEn.admin.events;

const adminEvents = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn() }));
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const client = { adminEvents };

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});
vi.mock('next/navigation', () => ({ useRouter: () => nav, usePathname: () => '/admin/events' }));

import { EventsStart } from '../EventsStart';

const DAY = 24 * 60 * 60 * 1000;

function makeEvent(overrides: Partial<AdminEvent> = {}): AdminEvent {
  return {
    id: 'e1',
    slug: 'seminar',
    title: 'Seminar',
    summary: '',
    content: '',
    location: '',
    startsAt: new Date(Date.now() + 30 * DAY).toISOString(),
    endsAt: null,
    timezone: 'America/Sao_Paulo',
    status: 'draft',
    audience: 'members',
    flyer: { status: 'none', key: null, type: null, sizeBytes: null, name: null } as AdminEvent['flyer'],
    whatsappNumber: '',
    whatsappMessage: '',
    contactLabel: '',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function stubList(events: AdminEvent[]) {
  adminEvents.list.mockImplementation(async ({ offset = 0, limit = 100 } = {}) => ({
    data: events.slice(offset, offset + limit),
    total: events.length,
    limit,
    offset,
  }));
}

function renderStart(props: { createOpen?: boolean } = {}) {
  return render(
    <DictProvider value={dictEn}>
      <EventsStart {...props} />
    </DictProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('EventsStart list', () => {
  it('pages every event: offsets 0 and 100, 120 rows and a count of 120', async () => {
    stubList(Array.from({ length: 120 }, (_, i) => makeEvent({ id: `e${i}`, title: `Event ${i}`, slug: `event-${i}` })));
    renderStart();

    await waitFor(() => expect(screen.getAllByTestId('event-row')).toHaveLength(120));
    expect(adminEvents.list.mock.calls.map(([q]) => q)).toEqual([
      { limit: 100, offset: 0 },
      { limit: 100, offset: 100 },
    ]);
    expect(screen.getByTestId('events-start-count')).toHaveTextContent(d.start.countLabel(120));
  });

  it('searches title, location and slug ignoring case and accents, and filters by status with no request', async () => {
    const user = userEvent.setup();
    stubList([
      makeEvent({ id: 'a', title: 'Graduação de junho', slug: 'g-1' }),
      makeEvent({ id: 'b', title: 'Treino', slug: 't-1', location: 'Dojo Central' }),
      makeEvent({ id: 'c', title: 'Aberto', slug: 'mat-livre', status: 'published' }),
    ]);
    renderStart();
    await screen.findByText('Treino');
    const calls = adminEvents.list.mock.calls.length;

    const search = screen.getByLabelText(d.start.searchLabel);
    await user.type(search, 'GRADUACAO');
    expect(screen.getAllByTestId('event-row')).toHaveLength(1);
    await user.clear(search);
    await user.type(search, 'central');
    expect(screen.getByText('Treino')).toBeInTheDocument();
    expect(screen.queryByText('Aberto')).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'mat-livre');
    expect(screen.getByText('Aberto')).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'zzz');
    expect(screen.getByTestId('events-start-no-match')).toBeInTheDocument();
    await user.clear(search);

    await user.click(screen.getByRole('button', { name: d.status.published }));
    expect(screen.getAllByTestId('event-row')).toHaveLength(1);
    expect(adminEvents.list.mock.calls.length).toBe(calls);
  });

  it('marks a past event Realizado, with and without an end, and not a future one', async () => {
    stubList([
      makeEvent({ id: 'past-end', title: 'Past end', startsAt: new Date(Date.now() - 3 * DAY).toISOString(), endsAt: new Date(Date.now() - 2 * DAY).toISOString() }),
      makeEvent({ id: 'past-open', title: 'Past open', startsAt: new Date(Date.now() - 3 * DAY).toISOString() }),
      makeEvent({ id: 'today-open', title: 'Today open', startsAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() }),
      makeEvent({ id: 'future', title: 'Future' }),
    ]);
    renderStart();
    await screen.findByText('Future');
    const row = (id: string) => document.querySelector(`[data-event-row="${id}"]`) as HTMLElement;

    expect(within(row('past-end')).getByText(d.start.done)).toBeInTheDocument();
    expect(within(row('past-open')).getByText(d.start.done)).toBeInTheDocument();
    expect(within(row('today-open')).queryByText(d.start.done)).not.toBeInTheDocument();
    expect(within(row('future')).queryByText(d.start.done)).not.toBeInTheDocument();
  });

  it('offers Rename, Archive and Copy ID and no Publish; Archive sends nothing until confirmed', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ id: 'a', title: 'Seminar' })]);
    adminEvents.update.mockResolvedValue(makeEvent({ id: 'a', status: 'archived' }));
    renderStart();
    await screen.findByText('Seminar');

    await user.click(screen.getByRole('button', { name: d.start.rowMenuLabel('Seminar') }));
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent);
    expect(items).toEqual([d.actions.rename, d.actions.archive, d.actions.copyId]);

    await user.click(screen.getByRole('menuitem', { name: d.actions.archive }));
    expect(adminEvents.update).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: dictEn.admin.topics.confirm.confirmButton }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('a', { status: 'archived' }));
  });

  it('dims archived events after the live ones; the toggle hides them and is remembered', async () => {
    const user = userEvent.setup();
    stubList([
      makeEvent({ id: 'old', title: 'Old', status: 'archived' }),
      makeEvent({ id: 'live', title: 'Live' }),
    ]);
    const { unmount } = renderStart();
    await screen.findByText('Live');

    const rows = screen.getAllByTestId('event-row');
    expect(rows.map((r) => r.getAttribute('data-event-row'))).toEqual(['live', 'old']);
    expect(rows[1].firstElementChild).toHaveClass('opacity-50');

    await user.click(screen.getByLabelText(d.start.showArchived));
    expect(screen.queryByText('Old')).not.toBeInTheDocument();
    unmount();

    renderStart();
    await screen.findByText('Live');
    expect(screen.queryByText('Old')).not.toBeInTheDocument();
    expect(screen.getByLabelText(d.start.showArchived)).not.toBeChecked();
  });

  it('shows the error with a retry, not the empty state, when the load fails', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ title: 'Back again' })]);
    adminEvents.list.mockRejectedValueOnce(new Error('boom'));
    renderStart();

    expect(await screen.findByTestId('events-start-error')).toBeInTheDocument();
    expect(screen.queryByTestId('events-start-empty')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: d.list.retry }));
    expect(await screen.findByText('Back again')).toBeInTheDocument();
  });

  it('shows the empty state when there are no events', async () => {
    stubList([]);
    renderStart();
    expect(await screen.findByTestId('events-start-empty')).toBeInTheDocument();
  });
});

describe('Create event dialog', () => {
  async function openDialog(user: ReturnType<typeof userEvent.setup>) {
    stubList([makeEvent({ title: 'Existing' })]);
    renderStart();
    await screen.findByText('Existing');
    await user.click(screen.getByRole('button', { name: d.list.newButton }));
    return screen.getByRole('dialog');
  }

  it('sends the old form body with the derived slug and opens the new event', async () => {
    const user = userEvent.setup();
    adminEvents.create.mockResolvedValue(makeEvent({ id: 'new-1' }));
    const dialog = await openDialog(user);

    await user.type(within(dialog).getByLabelText(d.form.titleLabel), 'Open Mat 2026');
    expect(within(dialog).getByLabelText(d.slug.label)).toHaveValue('open-mat-2026');
    await user.type(within(dialog).getByLabelText(d.form.startsAtLabel), '2026-10-10T10:00');
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));

    await waitFor(() => expect(adminEvents.create).toHaveBeenCalledTimes(1));
    const body = adminEvents.create.mock.calls[0][0];
    expect(body).toMatchObject({
      title: 'Open Mat 2026',
      slug: 'open-mat-2026',
      startsAt: '2026-10-10T13:00:00.000Z',
      endsAt: null,
      timezone: 'America/Sao_Paulo',
      audience: 'restricted',
      whatsappNumber: brand.whatsapp,
      contactLabel: '',
    });
    expect(body.whatsappMessage).toContain('Open Mat 2026');
    expect(nav.push).toHaveBeenCalledWith('/admin/events/new-1');
  });

  it('keeps the dialog open with the message on a SlugConflict', async () => {
    const user = userEvent.setup();
    adminEvents.create.mockRejectedValue(new AdminEventsApiError(409, 'SlugConflict', 'x'));
    const dialog = await openDialog(user);

    await user.type(within(dialog).getByLabelText(d.form.titleLabel), 'Taken');
    await user.type(within(dialog).getByLabelText(d.form.startsAtLabel), '2026-10-10T10:00');
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(d.form.errorSlugConflict);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('refuses a missing title or start without a request', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(d.form.requiredTitle);
    expect(adminEvents.create).not.toHaveBeenCalled();
  });

  it('opens already open for /admin/events/new and returns to the start screen on close', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ title: 'Existing' })]);
    renderStart({ createOpen: true });
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: d.start.createCancel }));
    expect(nav.replace).toHaveBeenCalledWith('/admin/events');
  });
});
