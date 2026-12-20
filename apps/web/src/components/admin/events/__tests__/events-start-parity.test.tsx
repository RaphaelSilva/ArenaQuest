import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { AdminEvent } from '@web/lib/admin-events-api';
import { brand } from '@web/lib/brand';

/**
 * RFC 0032 §8 parity rows 1–5 and the start-screen half of 7, 13 and 18, as the
 * start screen answers them. Titles start with `parity #N`.
 */
const d = dictEn.admin.events;

const adminEvents = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn() }));
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const auth = vi.hoisted(() => ({ canAccess: true, loading: false }));
const client = { adminEvents };

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: auth.loading }),
  useHasRole: () => auth.canAccess,
}));
vi.mock('next/navigation', () => ({ useRouter: () => nav, usePathname: () => '/admin/events/new' }));

import { EventsStart } from '../EventsStart';
import AdminNewEventPage from '@web/app/(protected)/admin/events/new/page';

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

function renderUi(ui: React.ReactNode) {
  return render(<DictProvider value={dictEn}>{ui}</DictProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  auth.canAccess = true;
  auth.loading = false;
});

describe('events start screen parity', () => {
  it('parity #1 — lists the whole list with date, status and audience beside a search', async () => {
    stubList(Array.from({ length: 120 }, (_, i) => makeEvent({ id: `e${i}`, title: `Event ${i}`, slug: `event-${i}` })));
    renderUi(<EventsStart />);
    await waitFor(() => expect(screen.getAllByTestId('event-row')).toHaveLength(120));
    const first = screen.getAllByTestId('event-row')[0];
    expect(within(first).getByText(d.status.draft)).toBeInTheDocument();
    expect(first).toHaveTextContent(/2026|2027|2028/);
    expect(screen.getByLabelText(d.start.searchLabel)).toBeInTheDocument();
  });

  it('parity #2 — filters by status and the count matches the rows', async () => {
    const user = userEvent.setup();
    stubList([
      makeEvent({ id: 'a', title: 'A' }),
      makeEvent({ id: 'b', title: 'B', status: 'published' }),
      makeEvent({ id: 'c', title: 'C', status: 'published' }),
    ]);
    renderUi(<EventsStart />);
    await screen.findByText('A');
    expect(screen.getByTestId('events-start-count')).toHaveTextContent(d.start.countLabel(3));
    await user.click(screen.getByRole('button', { name: d.status.published }));
    expect(screen.getAllByTestId('event-row')).toHaveLength(2);
    expect(screen.getByTestId('events-start-count')).toHaveTextContent(d.start.countLabel(2));
  });

  it('parity #3 — archived events come last and dimmed, and hide under the toggle', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ id: 'old', title: 'Old', status: 'archived' }), makeEvent({ id: 'live', title: 'Live' })]);
    renderUi(<EventsStart />);
    await screen.findByText('Live');
    const rows = screen.getAllByTestId('event-row');
    expect(rows.map((r) => r.getAttribute('data-event-row'))).toEqual(['live', 'old']);
    expect(rows[1].firstElementChild).toHaveClass('opacity-50');
    await user.click(screen.getByLabelText(d.start.showArchived));
    expect(screen.queryByText('Old')).not.toBeInTheDocument();
  });

  it('parity #4 — New event opens a dialog, and the old address opens it already open', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ title: 'Existing' })]);
    const view = renderUi(<EventsStart />);
    await screen.findByText('Existing');
    await user.click(screen.getByRole('button', { name: d.list.newButton }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    view.unmount();

    renderUi(<AdminNewEventPage />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByText('Existing')).toBeInTheDocument();
  });

  it('parity #4 — the old address sends a role without access to the dashboard and loads nothing', async () => {
    auth.canAccess = false;
    renderUi(<AdminNewEventPage />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/dashboard'));
    expect(adminEvents.list).not.toHaveBeenCalled();
  });

  it('parity #5 — the slug follows the title while creating and stops once it is edited', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ title: 'Existing' })]);
    renderUi(<EventsStart createOpen />);
    const dialog = await screen.findByRole('dialog');
    const title = within(dialog).getByLabelText(d.form.titleLabel);
    const slug = within(dialog).getByLabelText(d.slug.label);
    await user.type(title, 'Open Mat');
    expect(slug).toHaveValue('open-mat');
    await user.clear(slug);
    await user.type(slug, 'mine');
    await user.type(title, ' 2026');
    expect(slug).toHaveValue('mine');
  });

  it('parity #7 — Rename is in the row menu', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ id: 'a', title: 'Seminar' })]);
    renderUi(<EventsStart />);
    await screen.findByText('Seminar');
    await user.click(screen.getByRole('button', { name: d.start.rowMenuLabel('Seminar') }));
    expect(screen.getByRole('menuitem', { name: d.actions.rename })).toBeInTheDocument();
  });

  it('parity #13 — the create dialog sends the number and a message built from the title', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ title: 'Existing' })]);
    adminEvents.create.mockResolvedValue(makeEvent({ id: 'new-1' }));
    renderUi(<EventsStart createOpen />);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(d.form.titleLabel), 'Open Mat');
    await user.type(within(dialog).getByLabelText(d.form.startsAtLabel), '2026-10-10T10:00');
    await user.click(within(dialog).getByRole('button', { name: d.form.createButton }));
    await waitFor(() => expect(adminEvents.create).toHaveBeenCalledTimes(1));
    const body = adminEvents.create.mock.calls[0][0];
    expect(body.whatsappNumber).toBe(brand.whatsapp.trim());
    expect(body.whatsappMessage).toContain('Open Mat');
  });

  it('parity #18 — the row menu archives only after a confirmation', async () => {
    const user = userEvent.setup();
    stubList([makeEvent({ id: 'a', title: 'Seminar' })]);
    adminEvents.update.mockResolvedValue(makeEvent({ id: 'a', status: 'archived' }));
    renderUi(<EventsStart />);
    await screen.findByText('Seminar');
    await user.click(screen.getByRole('button', { name: d.start.rowMenuLabel('Seminar') }));
    await user.click(screen.getByRole('menuitem', { name: d.actions.archive }));
    expect(adminEvents.update).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: dictEn.admin.topics.confirm.confirmButton }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('a', { status: 'archived' }));
  });
});
