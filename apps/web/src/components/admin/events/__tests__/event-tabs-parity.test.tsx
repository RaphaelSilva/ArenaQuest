import { Suspense } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import { createAdminBillingApi } from '@web/lib/admin-billing-api';
import { AdminEventsApiError, type AdminEvent } from '@web/lib/admin-events-api';
import type { HttpTransport } from '@web/lib/api-client';

/**
 * RFC 0032 §8 parity rows 6–23 through the event shell and its tabs, as `admin`
 * and as `content_creator` where the role matters. Titles start with `parity #N`.
 */
const d = dictEn.admin.events;

const adminEvents = vi.hoisted(() => ({
  findById: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
  replaceAudience: vi.fn(),
  presignFlyer: vi.fn(),
  finalizeFlyer: vi.fn(),
  deleteFlyer: vi.fn(),
}));
const state = vi.hoisted(() => ({ admin: true, path: '/admin/events/e1', billing: undefined as unknown }));
const client = {
  adminEvents,
  adminGroups: { list: vi.fn() },
  adminUsers: { list: vi.fn() },
  get adminBilling() {
    return state.billing;
  },
};

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: false }),
  useHasRole: (...roles: string[]) => state.admin || !roles.includes('admin'),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => state.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@web/lib/brand', () => ({ brand: { whatsapp: '5519999991155' } }));

import { EventShell } from '../EventShell';
import { EventContentForm } from '../EventContentForm';
import { EventAudienceForm } from '../EventAudienceForm';
import { adminEventHref } from '../AdminEventTabs';
import { AdminEventProvider } from '@web/context/admin-event-context';
import AdminEventLayout from '@web/app/(protected)/admin/events/[eventId]/layout';
import AdminEventContentPage from '@web/app/(protected)/admin/events/[eventId]/page';
import AdminEventFlyerPage from '@web/app/(protected)/admin/events/[eventId]/flyer/page';
import AdminEventSettingsPage from '@web/app/(protected)/admin/events/[eventId]/settings/page';
import AdminEventChargesPage from '@web/app/(protected)/admin/events/[eventId]/charges/page';

const EVENT: AdminEvent = {
  id: 'e1',
  slug: 'seminar',
  title: 'Seminar',
  summary: 'A summary',
  content: '# Hello',
  location: 'Dojo',
  startsAt: '2026-10-10T13:00:00.000Z',
  endsAt: '2026-10-10T16:00:00.000Z',
  timezone: 'America/Sao_Paulo',
  status: 'draft',
  audience: 'members',
  flyer: { status: 'none', key: null, type: null, sizeBytes: null, name: null } as AdminEvent['flyer'],
  whatsappNumber: '5519999991155',
  whatsappMessage: 'My own message',
  contactLabel: '',
  createdBy: 'u1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const READY_FLYER = { status: 'ready', key: 'k', type: 'image/png', sizeBytes: 1024, name: 'flyer.png' };

function renderTab(page: React.ReactNode) {
  return render(
    <DictProvider value={dictEn}>
      <AdminEventProvider eventId="e1">
        <EventShell>{page}</EventShell>
      </AdminEventProvider>
    </DictProvider>,
  );
}

/** A billing client over a path-keyed transport; a missing path answers 404 like the API. */
function stubBilling(routes: Record<string, unknown>) {
  const http = vi.fn(async (_method: string, path: string) => {
    const hit = path in routes;
    return {
      ok: hit,
      status: hit ? 200 : 404,
      json: async () => (hit ? routes[path] : { error: 'NOT_FOUND' }),
    } as unknown as Response;
  });
  state.billing = createAdminBillingApi(http as unknown as HttpTransport);
  return http;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.admin = true;
  state.path = '/admin/events/e1';
  state.billing = undefined;
  adminEvents.findById.mockResolvedValue(EVENT);
  adminEvents.update.mockImplementation(async (_id: string, body: object) => ({ ...EVENT, ...body }));
  adminEvents.replaceAudience.mockResolvedValue(undefined);
  client.adminGroups.list.mockResolvedValue([{ id: 'g1', name: 'Black belts' }]);
  client.adminUsers.list.mockResolvedValue({ data: [] });
  window.confirm = vi.fn(() => false);
});

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: d.actions.menuLabel }));
}

describe('Ajustes: slug and status parity', () => {
  it('parity #6 — the slug is locked on a saved event, overridden on purpose, and a conflict is explained', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockRejectedValue(new AdminEventsApiError(409, 'SlugConflict'));
    renderTab(<AdminEventSettingsPage />);
    const input = await screen.findByLabelText(d.slug.label);
    expect(input).toHaveAttribute('readonly');
    await user.click(screen.getByRole('button', { name: d.slug.overrideButton }));
    await user.click(screen.getByRole('button', { name: d.slug.overrideConfirm }));
    await user.clear(input);
    await user.type(input, 'taken');
    await user.click(screen.getByRole('button', { name: d.settings.slugSave }));
    expect(await screen.findByText(d.form.errorSlugConflict)).toBeInTheDocument();
    expect(adminEvents.update).toHaveBeenCalledWith('e1', { slug: 'taken' });
  });

  it.each([
    ['admin', true],
    ['content_creator', false],
  ])('parity #16 — Publish for %s', async (_role, admin) => {
    const user = userEvent.setup();
    state.admin = admin;
    renderTab(<AdminEventSettingsPage />);
    const publish = await screen.findByRole('button', { name: d.publish.publishButton });
    if (admin) {
      await user.click(publish);
      await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'published' }));
    } else {
      expect(publish).toBeDisabled();
      expect(screen.getByText(d.publish.adminOnly)).toBeInTheDocument();
      expect(adminEvents.update).not.toHaveBeenCalled();
    }
  });

  it('parity #16 — a 403 from the API is shown as forbidden', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockRejectedValue(new AdminEventsApiError(403, 'Forbidden'));
    renderTab(<AdminEventSettingsPage />);
    await user.click(await screen.findByRole('button', { name: d.publish.publishButton }));
    expect(await screen.findByText(d.publish.forbidden)).toBeInTheDocument();
  });

  it('parity #17 — a published event goes back to draft', async () => {
    const user = userEvent.setup();
    adminEvents.findById.mockResolvedValue({ ...EVENT, status: 'published' });
    renderTab(<AdminEventSettingsPage />);
    await user.click(await screen.findByRole('button', { name: d.publish.unpublishButton }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'draft' }));
  });

  it('parity #18 — archive asks first from Ajustes and the menu, and an archived event can come back', async () => {
    const user = userEvent.setup();
    const first = renderTab(<AdminEventSettingsPage />);
    const section = (await screen.findByRole('heading', { name: d.settings.archiveHeading })).closest('section')!;
    await user.click(within(section).getByRole('button', { name: d.publish.archiveButton }));
    expect(adminEvents.update).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button')[1]);
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'archived' }));
    first.unmount();

    adminEvents.update.mockClear();
    renderTab(<AdminEventSettingsPage />);
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.archive }));
    expect(adminEvents.update).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button')[1]);
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'archived' }));
  });

  it('parity #18 — an archived event offers both ways back in Status', async () => {
    adminEvents.findById.mockResolvedValue({ ...EVENT, status: 'archived' });
    renderTab(<AdminEventSettingsPage />);
    expect(await screen.findByRole('button', { name: d.publish.publishButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: d.publish.unpublishButton })).toBeInTheDocument();
  });

  it('parity #20 — there is no delete anywhere, not in the menu, Ajustes or the client', async () => {
    const user = userEvent.setup();
    renderTab(<AdminEventSettingsPage />);
    await openMenu(user);
    const menu = screen.getAllByRole('menuitem').map((i) => i.textContent ?? '');
    expect(menu.some((t) => /delet|remov|exclu/i.test(t))).toBe(false);
    expect(screen.queryByRole('button', { name: /delet|exclu/i })).not.toBeInTheDocument();
    expect(Object.keys(adminEvents).some((k) => /^(delete|remove)$/i.test(k))).toBe(false);
  });

  it('parity #23 — Open on the board is in the menu of a published event only', async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const draft = renderTab(<AdminEventSettingsPage />);
    await openMenu(user);
    expect(screen.queryByRole('menuitem', { name: d.actions.openOnBoard })).not.toBeInTheDocument();
    draft.unmount();

    adminEvents.findById.mockResolvedValue({ ...EVENT, status: 'published' });
    renderTab(<AdminEventSettingsPage />);
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.openOnBoard }));
    expect(open).toHaveBeenCalledWith('/events/seminar', '_blank', 'noopener,noreferrer');
  });
});

describe('Conteúdo parity', () => {
  it('parity #7 — the title is edited in Conteúdo and renamed from the actions menu', async () => {
    const user = userEvent.setup();
    renderTab(<EventContentForm />);
    const title = await screen.findByLabelText(d.form.titleLabel);
    await user.type(title, '!');
    await user.click(screen.getByRole('button', { name: d.content.save }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', expect.objectContaining({ title: 'Seminar!' })));

    await openMenu(user);
    expect(screen.getByRole('menuitem', { name: d.actions.rename })).toBeInTheDocument();
  });

  it('parity #8 — summary and Markdown content are edited, with a preview', async () => {
    const user = userEvent.setup();
    renderTab(<EventContentForm />);
    const summary = await screen.findByLabelText(d.form.summaryLabel);
    await user.type(summary, '!');
    await user.click(screen.getByRole('button', { name: d.content.preview }));
    expect(screen.getByTestId('event-content-preview')).toHaveTextContent('Hello');
    await user.click(screen.getByRole('button', { name: d.content.save }));
    await waitFor(() =>
      expect(adminEvents.update).toHaveBeenCalledWith('e1', expect.objectContaining({ summary: 'A summary!', content: '# Hello' })),
    );
  });

  it('parity #9 — the location is edited', async () => {
    const user = userEvent.setup();
    renderTab(<EventContentForm />);
    await user.type(await screen.findByLabelText(d.form.locationLabel), ' Central');
    await user.click(screen.getByRole('button', { name: d.content.save }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', expect.objectContaining({ location: 'Dojo Central' })));
  });

  it('parity #10 — start, end and timezone are sent, a missing start and an end before it are refused', async () => {
    const user = userEvent.setup();
    renderTab(<EventContentForm />);
    const starts = await screen.findByLabelText(d.form.startsAtLabel);
    expect(screen.getByLabelText(d.form.endsAtLabel)).toHaveValue('2026-10-10T13:00');

    await user.clear(starts);
    await user.click(screen.getByRole('button', { name: d.content.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(d.form.requiredStartsAt);

    await user.type(starts, '2026-10-10T10:00');
    const ends = screen.getByLabelText(d.form.endsAtLabel);
    await user.clear(ends);
    await user.type(ends, '2026-10-10T09:00');
    await user.click(screen.getByRole('button', { name: d.content.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(d.form.invalidRange);
    expect(adminEvents.update).not.toHaveBeenCalled();

    await user.clear(ends);
    await user.type(ends, '2026-10-10T12:00');
    await user.click(screen.getByRole('button', { name: d.content.save }));
    await waitFor(() =>
      expect(adminEvents.update).toHaveBeenCalledWith(
        'e1',
        expect.objectContaining({
          startsAt: '2026-10-10T13:00:00.000Z',
          endsAt: '2026-10-10T15:00:00.000Z',
          timezone: 'America/Sao_Paulo',
        }),
      ),
    );
  });

  it('parity #14 — changing a title named in the WhatsApp message points to Público', async () => {
    const user = userEvent.setup();
    adminEvents.findById.mockResolvedValue({ ...EVENT, whatsappMessage: 'Hi, I want to join Seminar' });
    renderTab(<EventContentForm />);
    await user.type(await screen.findByLabelText(d.form.titleLabel), ' II');
    expect(screen.getByTestId('event-title-note')).toHaveTextContent(d.content.titleChangedNote);
    expect(screen.getByRole('link', { name: d.content.titleChangedLink })).toHaveAttribute('href', '/admin/events/e1/audience');
  });
});

describe('Público parity', () => {
  const OWN = { audience: 'members', whatsappNumber: '5519999991155', whatsappMessage: 'My own message' };

  it('parity #11 — levels, the public warning, and grants only for restricted', async () => {
    const user = userEvent.setup();
    state.path = '/admin/events/e1/audience';
    renderTab(<EventAudienceForm />);
    await screen.findByLabelText(d.contact.labelLabel);
    expect(screen.queryByText(d.audience.groupsLabel)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: new RegExp(d.audience.optionPublic) }));
    expect(screen.getByText(d.audience.publicWarning)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: new RegExp(d.audience.optionRestricted) }));
    expect(await screen.findByRole('checkbox', { name: 'Black belts' })).toBeInTheDocument();
  });

  it('parity #12 — grants are saved after the event and fail with their own message', async () => {
    const user = userEvent.setup();
    state.path = '/admin/events/e1/audience';
    adminEvents.replaceAudience.mockRejectedValue(new Error('boom'));
    renderTab(<EventAudienceForm />);
    await screen.findByLabelText(d.contact.labelLabel);
    await user.click(screen.getByRole('radio', { name: new RegExp(d.audience.optionRestricted) }));
    await user.click(await screen.findByRole('checkbox', { name: 'Black belts' }));
    await user.click(screen.getByRole('button', { name: d.audienceTab.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(d.audience.errorSavingGrants);
    expect(screen.queryByText(d.form.errorSaving)).not.toBeInTheDocument();
    expect(adminEvents.update).toHaveBeenCalledTimes(1);
    expect(adminEvents.update.mock.invocationCallOrder[0]).toBeLessThan(adminEvents.replaceAudience.mock.invocationCallOrder[0]);
    expect(adminEvents.replaceAudience).toHaveBeenCalledWith('e1', { groupIds: ['g1'], userIds: [] });
  });

  it('parity #13 — the number is filled, the message is kept, and Use suggestion rebuilds it from the title', async () => {
    const user = userEvent.setup();
    state.path = '/admin/events/e1/audience';
    renderTab(<EventAudienceForm />);
    const message = await screen.findByLabelText(d.contact.messageLabel);
    expect(message).toHaveValue(OWN.whatsappMessage);
    await user.click(screen.getByRole('button', { name: d.contact.useSuggestion }));
    expect((message as HTMLTextAreaElement).value).toContain('Seminar');
    await user.type(screen.getByLabelText(d.contact.labelLabel), 'Join');
    await user.click(screen.getByRole('button', { name: d.audienceTab.save }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledTimes(1));
    expect(adminEvents.update.mock.calls[0][1]).toMatchObject({ whatsappNumber: OWN.whatsappNumber, contactLabel: 'Join' });
  });
});

describe('Flyer parity', () => {
  it('parity #15 — the ceiling is stated first, and removal is confirmed before it is sent', async () => {
    const user = userEvent.setup();
    adminEvents.findById.mockResolvedValue({ ...EVENT, flyer: READY_FLYER });
    adminEvents.deleteFlyer.mockResolvedValue(undefined);
    state.path = '/admin/events/e1/flyer';
    renderTab(<AdminEventFlyerPage />);
    expect(await screen.findByText(d.flyer.ceilingNotice)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: d.flyer.removeButton }));
    expect(adminEvents.deleteFlyer).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: dictEn.admin.topics.confirm.confirmButton }));
    await waitFor(() => expect(adminEvents.deleteFlyer).toHaveBeenCalledTimes(1));
  });

  it('parity #15 — an upload runs presign, PUT and finalize', async () => {
    const user = userEvent.setup();
    adminEvents.presignFlyer.mockResolvedValue({ uploadUrl: 'https://r2.test/put' });
    adminEvents.finalizeFlyer.mockResolvedValue({ ...EVENT, flyer: READY_FLYER });
    class FakeXhr {
      status = 200;
      upload = { onprogress: null as unknown };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      send() {
        queueMicrotask(() => this.onload?.());
      }
      addEventListener(name: string, cb: () => void) {
        if (name === 'load') this.onload = cb;
        if (name === 'error') this.onerror = cb;
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200 }) as Response));
    state.path = '/admin/events/e1/flyer';
    const { container } = renderTab(<AdminEventFlyerPage />);
    await screen.findByText(d.flyer.ceilingNotice);
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'flyer.png', { type: 'image/png' }));
    await waitFor(() => expect(adminEvents.finalizeFlyer).toHaveBeenCalledWith('e1'));
    expect(adminEvents.presignFlyer).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe('Cobranças parity', () => {
  const SUMMARY = {
    eventId: 'e1',
    currency: 'BRL',
    chargedMinor: 45000,
    adjustmentsMinor: 0,
    receivedMinor: 15000,
    outstandingMinor: 30000,
    chargeCount: 3,
    counts: { open: 2, paid: 1, void: 0 },
  };
  const PENDING = { checkoutId: 'c', provider: 'mercadopago', createdAt: '2026-11-26T09:00:00.000Z', expiresAt: '2026-11-27T09:00:00.000Z', createdBy: 'u1' };

  it('parity #19 — admin sees figures, counts, the pending online payment and the Extras link', async () => {
    stubBilling({
      '/admin/billing/event-prices/e1': { eventId: 'e1', amountMinor: 15000, currency: 'BRL', dueInDays: 7, graceDays: 5, updatedBy: 'a', updatedAt: '2026-09-01T00:00:00Z' },
      '/admin/billing/events/e1/summary': SUMMARY,
      '/admin/billing/reports/aging': { asOf: '2026-09-01', currency: { code: 'BRL', exponent: 2, symbol: 'R$' }, buckets: [], totalMinor: 0, invoiceCount: 0, studentCount: 0 },
      '/admin/billing/charges?eventId=e1': [{ id: 'c1', pendingCheckout: PENDING }],
    });
    state.path = '/admin/events/e1/charges';
    renderTab(<AdminEventChargesPage />);
    const panel = within(await screen.findByRole('region', { name: d.charges.heading }));
    expect(panel.getByText(d.charges.chargedLabel).nextSibling).toHaveTextContent('R$ 450.00');
    expect(panel.getByText(d.charges.outstandingLabel).nextSibling).toHaveTextContent('R$ 300.00');
    expect(panel.getByText(d.charges.chargeCount(3))).toBeInTheDocument();
    expect(await screen.findByTestId('event-pending-online')).toBeInTheDocument();
    expect(panel.getByRole('link', { name: d.charges.link })).toHaveAttribute('href', '/admin/billing?tab=extras&eventId=e1');
  });

  it('parity #19 — a content creator has no Cobranças tab, no charges page and no billing read', async () => {
    state.admin = false;
    const http = stubBilling({});
    state.path = '/admin/events/e1/charges';
    renderTab(<AdminEventChargesPage />);
    await waitFor(() => expect(screen.getByTestId('admin-event-tabs')).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: d.tabs.charges })).not.toBeInTheDocument();
    expect(screen.getByTestId('admin-event-not-found')).toBeInTheDocument();
    expect(http).not.toHaveBeenCalled();
  });
});

describe('Access and links in', () => {
  it('parity #21 — /admin/events/{id}, the address the storage browser and the charge dialog link to, opens the shell on Conteúdo', async () => {
    expect(adminEventHref('ev-1')).toBe('/admin/events/ev-1');
    const params = Promise.resolve({ eventId: 'e1' });
    await act(async () => {
      render(
        <DictProvider value={dictEn}>
          <Suspense fallback={null}>
            <AdminEventLayout params={params}>
              <AdminEventContentPage />
            </AdminEventLayout>
          </Suspense>
        </DictProvider>,
      );
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Seminar' })).toBeInTheDocument();
    expect(screen.getByLabelText(d.form.titleLabel)).toHaveValue('Seminar');
    const contentTab = within(screen.getByTestId('admin-event-tabs')).getByRole('link', { name: d.tabs.content });
    expect(contentTab).toHaveAttribute('href', '/admin/events/e1');
    expect(contentTab).toHaveAttribute('aria-current', 'page');
  });

  it('parity #22 — a content creator authors Conteúdo, sees four tabs and cannot publish', async () => {
    const user = userEvent.setup();
    state.admin = false;
    const view = renderTab(<EventContentForm />);
    await user.type(await screen.findByLabelText(d.form.locationLabel), '!');
    await user.click(screen.getByRole('button', { name: d.content.save }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledTimes(1));
    expect(adminEvents.update.mock.calls[0][1]).not.toHaveProperty('status');
    const labels = within(screen.getByTestId('admin-event-tabs'))
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(labels).toEqual([d.tabs.content, d.tabs.audience, d.tabs.flyer, d.tabs.settings]);
    view.unmount();

    renderTab(<AdminEventSettingsPage />);
    expect(await screen.findByRole('button', { name: d.publish.publishButton })).toBeDisabled();
  });

  it('parity #22 — the same tabs, with Cobranças last, for admin', async () => {
    renderTab(<EventContentForm />);
    await screen.findByLabelText(d.form.titleLabel);
    const labels = within(screen.getByTestId('admin-event-tabs'))
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(labels).toEqual([d.tabs.content, d.tabs.audience, d.tabs.flyer, d.tabs.settings, d.tabs.charges]);
  });
});
