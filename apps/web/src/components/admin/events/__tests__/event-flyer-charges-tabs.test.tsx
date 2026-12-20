import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { AdminEvent } from '@web/lib/admin-events-api';

const d = dictEn.admin.events;

const adminEvents = vi.hoisted(() => ({
  findById: vi.fn(),
  presignFlyer: vi.fn(),
  finalizeFlyer: vi.fn(),
  deleteFlyer: vi.fn(),
}));
const adminBilling = vi.hoisted(() => ({
  extras: { getPrice: vi.fn(), summary: vi.fn(), listCharges: vi.fn() },
  reports: { aging: vi.fn() },
}));
const client = { adminEvents, adminBilling };
const auth = vi.hoisted(() => ({ admin: true }));

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});
vi.mock('@web/hooks/use-auth', () => ({ useHasRole: () => auth.admin }));
vi.mock('next/navigation', () => ({ usePathname: () => '/admin/events/e1/flyer' }));

import { EventShell } from '../EventShell';
import { AdminEventProvider } from '@web/context/admin-event-context';
import AdminEventFlyerPage from '@web/app/(protected)/admin/events/[eventId]/flyer/page';
import AdminEventChargesPage from '@web/app/(protected)/admin/events/[eventId]/charges/page';

const EVENT: AdminEvent = {
  id: 'e1',
  slug: 'seminar',
  title: 'Seminar',
  summary: '',
  content: '',
  location: '',
  startsAt: '2026-10-10T13:00:00.000Z',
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

describe('Flyer tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.admin = true;
    adminEvents.findById.mockResolvedValue(EVENT);
  });

  it('states the ceiling and that changes save at once, with no save bar', async () => {
    renderTab(<AdminEventFlyerPage />);
    expect(await screen.findByText(d.flyer.ceilingNotice)).toBeInTheDocument();
    expect(screen.getByText(d.flyerTab.saveNote)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: d.audienceTab.save })).not.toBeInTheDocument();
  });

  it('uploads through presign, PUT and finalize and shows the new flyer without a reload', async () => {
    const user = userEvent.setup();
    adminEvents.presignFlyer.mockResolvedValue({ uploadUrl: 'https://r2.test/put' });
    adminEvents.finalizeFlyer.mockResolvedValue({ ...EVENT, flyer: READY_FLYER });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200 }) as Response));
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

    const { container } = renderTab(<AdminEventFlyerPage />);
    await screen.findByText(d.flyer.ceilingNotice);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['x'], 'flyer.png', { type: 'image/png' }));

    await waitFor(() => expect(adminEvents.finalizeFlyer).toHaveBeenCalledWith('e1'));
    expect(adminEvents.presignFlyer).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(d.flyer.currentLabel)).toBeInTheDocument();
    expect(adminEvents.findById).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('sends nothing until the removal is confirmed, then deletes once and refreshes', async () => {
    const user = userEvent.setup();
    adminEvents.findById.mockResolvedValueOnce({ ...EVENT, flyer: READY_FLYER });
    adminEvents.findById.mockResolvedValue(EVENT);
    adminEvents.deleteFlyer.mockResolvedValue(undefined);
    renderTab(<AdminEventFlyerPage />);

    await user.click(await screen.findByRole('button', { name: d.flyer.removeButton }));
    expect(screen.getByRole('dialog')).toHaveTextContent(d.flyer.removeConfirm);
    await user.click(screen.getByRole('button', { name: dictEn.admin.topics.confirm.cancelButton }));
    expect(adminEvents.deleteFlyer).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: d.flyer.removeButton }));
    await user.click(screen.getByRole('button', { name: dictEn.admin.topics.confirm.confirmButton }));
    await waitFor(() => expect(adminEvents.deleteFlyer).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(adminEvents.findById).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(d.flyer.currentLabel)).not.toBeInTheDocument();
  });
});

describe('Cobranças tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminEvents.findById.mockResolvedValue(EVENT);
    adminBilling.extras.getPrice.mockResolvedValue(null);
    adminBilling.extras.summary.mockResolvedValue({
      eventId: 'e1',
      currency: 'BRL',
      chargedMinor: 0,
      adjustmentsMinor: 0,
      receivedMinor: 0,
      outstandingMinor: 0,
      chargeCount: 0,
      counts: { open: 0, paid: 0, void: 0 },
    });
    adminBilling.extras.listCharges.mockResolvedValue([]);
    adminBilling.reports.aging.mockResolvedValue({ currency: { code: 'BRL', exponent: 2, symbol: 'R$' } });
  });

  it('lists Cobranças last for admin and shows the empty state with the Extras link', async () => {
    auth.admin = true;
    renderTab(<AdminEventChargesPage />);
    expect(await screen.findByText(dictEn.admin.events.charges.emptyTitle)).toBeInTheDocument();
    const links = screen.getByTestId('admin-event-tabs').querySelectorAll('a');
    expect(links[links.length - 1]).toHaveTextContent(d.tabs.charges);
    expect(links[links.length - 2]).toHaveTextContent(d.tabs.settings);
    expect(screen.getByRole('link', { name: dictEn.admin.events.charges.link })).toHaveAttribute(
      'href',
      '/admin/billing?tab=extras&eventId=e1',
    );
  });

  it('hides the tab from a content creator, shows not-found and makes no billing call', async () => {
    auth.admin = false;
    renderTab(<AdminEventChargesPage />);
    await waitFor(() => expect(screen.getByTestId('admin-event-tabs')).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: d.tabs.charges })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: d.tabs.flyer })).toBeInTheDocument();
    expect(screen.getByTestId('admin-event-not-found')).toBeInTheDocument();
    expect(adminBilling.extras.getPrice).not.toHaveBeenCalled();
    expect(adminBilling.extras.summary).not.toHaveBeenCalled();
    expect(adminBilling.reports.aging).not.toHaveBeenCalled();
  });
});
