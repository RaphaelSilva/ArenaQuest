import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { AdminEvent } from '@web/lib/admin-events-api';

const d = dictEn.admin.events;

const adminEvents = vi.hoisted(() => ({
  findById: vi.fn(),
  update: vi.fn(),
  list: vi.fn(),
  replaceAudience: vi.fn(),
}));
const client = { adminEvents, adminGroups: { list: vi.fn() }, adminUsers: { list: vi.fn() } };

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});
vi.mock('@web/hooks/use-auth', () => ({ useHasRole: () => true }));
vi.mock('next/navigation', () => ({ usePathname: () => '/admin/events/e1/audience' }));
vi.mock('@web/lib/brand', () => ({ brand: { whatsapp: '5519999991155' } }));

import { EventShell } from '../EventShell';
import { EventAudienceForm } from '../EventAudienceForm';
import { AdminEventProvider } from '@web/context/admin-event-context';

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
  whatsappNumber: '5519999991155',
  whatsappMessage: 'My own message',
  contactLabel: '',
  createdBy: 'u1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function renderPage() {
  return render(
    <DictProvider value={dictEn}>
      <AdminEventProvider eventId="e1">
        <EventShell>
          <EventAudienceForm />
        </EventShell>
      </AdminEventProvider>
    </DictProvider>,
  );
}

const EXPECTED_BODY = {
  audience: 'members',
  whatsappNumber: '5519999991155',
  whatsappMessage: 'My own message',
  contactLabel: 'Join',
};

describe('Público tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminEvents.findById.mockResolvedValue(EVENT);
    adminEvents.update.mockImplementation(async (_id: string, body: object) => ({ ...EVENT, ...body }));
    adminEvents.replaceAudience.mockResolvedValue(undefined);
    client.adminGroups.list.mockResolvedValue([{ id: 'g1', name: 'Black belts' }]);
    client.adminUsers.list.mockResolvedValue({ data: [] });
    window.confirm = vi.fn(() => false);
  });

  it('lists the tab and saves only its own fields, with no grants call for members', async () => {
    const user = userEvent.setup();
    renderPage();
    const field = await screen.findByLabelText(d.contact.labelLabel);
    expect(screen.getByRole('link', { name: d.tabs.audience })).toBeInTheDocument();
    await user.type(field, 'Join');
    await user.click(screen.getByRole('button', { name: d.audienceTab.save }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledTimes(1));
    expect(adminEvents.update).toHaveBeenCalledWith('e1', EXPECTED_BODY);
    expect(adminEvents.replaceAudience).not.toHaveBeenCalled();
  });

  it('sends the grants for restricted and shows pickers only then', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(d.contact.labelLabel);
    expect(screen.queryByText(d.audience.groupsLabel)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: new RegExp(d.audience.optionRestricted) }));
    await user.click(await screen.findByRole('checkbox', { name: 'Black belts' }));
    await user.click(screen.getByRole('button', { name: d.audienceTab.save }));
    await waitFor(() => expect(adminEvents.replaceAudience).toHaveBeenCalledTimes(1));
    expect(adminEvents.update.mock.calls[0][1]).toEqual({ ...EXPECTED_BODY, audience: 'restricted', contactLabel: '' });
    expect(adminEvents.replaceAudience).toHaveBeenCalledWith('e1', { groupIds: ['g1'], userIds: [] });
  });

  it('shows the grants message, not the event error, when only the grants fail', async () => {
    const user = userEvent.setup();
    adminEvents.replaceAudience.mockRejectedValue(new Error('boom'));
    renderPage();
    await screen.findByLabelText(d.contact.labelLabel);
    await user.click(screen.getByRole('radio', { name: new RegExp(d.audience.optionRestricted) }));
    await user.click(await screen.findByRole('checkbox', { name: 'Black belts' }));
    await user.click(screen.getByRole('button', { name: d.audienceTab.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(d.audience.errorSavingGrants);
    expect(screen.queryByText(d.form.errorSaving)).not.toBeInTheDocument();
    expect(screen.getByTestId('event-audience-chip')).toHaveTextContent(d.audienceName.restricted);
  });

  it('shows the public warning', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(d.contact.labelLabel);
    await user.click(screen.getByRole('radio', { name: new RegExp(d.audience.optionPublic) }));
    expect(screen.getByText(d.audience.publicWarning)).toBeInTheDocument();
  });

  it('leaves the stored message untouched and fills it from the stored title on request', async () => {
    const user = userEvent.setup();
    renderPage();
    const message = await screen.findByLabelText(d.contact.messageLabel);
    expect(message).toHaveValue('My own message');
    await user.click(screen.getByRole('button', { name: d.contact.useSuggestion }));
    expect((message as HTMLTextAreaElement).value).toContain('Seminar');
    expect((message as HTMLTextAreaElement).value).not.toBe('My own message');
  });

  it('asks before an in-app link while there are unsaved edits', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText(d.contact.labelLabel), 'x');
    expect(screen.getByText(d.audienceTab.unsaved)).toBeInTheDocument();
    await user.click(screen.getAllByRole('link')[0]);
    expect(window.confirm).toHaveBeenCalledWith(d.audienceTab.leaveConfirm);
  });
});
