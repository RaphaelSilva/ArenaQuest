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
vi.mock('next/navigation', () => ({ usePathname: () => '/admin/events/e1' }));
vi.mock('@web/lib/brand', () => ({ brand: { whatsapp: '5519999991155' } }));

import { EventShell } from '../EventShell';
import { EventContentForm } from '../EventContentForm';
import { EventLegacySections } from '../EventLegacySections';
import { AdminEventProvider } from '@web/context/admin-event-context';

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
  audience: 'public',
  flyer: { status: 'none', key: null, type: null, sizeBytes: null, name: null } as AdminEvent['flyer'],
  whatsappNumber: '5519999991155',
  whatsappMessage: 'Hi, I want to join Seminar',
  contactLabel: '',
  createdBy: 'u1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function renderPage(id = 'e1') {
  return render(
    <DictProvider value={dictEn}>
      <AdminEventProvider eventId={id}>
        <EventShell>
          <EventContentForm />
        </EventShell>
      </AdminEventProvider>
    </DictProvider>,
  );
}

describe('Event shell and Conteúdo tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminEvents.findById.mockResolvedValue(EVENT);
    adminEvents.update.mockImplementation(async (_id: string, body: object) => ({ ...EVENT, ...body }));
    window.confirm = vi.fn(() => false);
  });

  it('shows the shell and the fields, with one lookup that survives a save', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'Seminar' })).toBeInTheDocument();
    expect(screen.getByTestId('event-audience-chip')).toHaveTextContent(d.audienceName.public);
    expect(screen.getByTestId('admin-event-tabs')).toBeInTheDocument();
    expect(screen.getByLabelText(d.form.titleLabel)).toHaveValue('Seminar');
    expect(screen.getByLabelText(d.form.startsAtLabel)).toHaveValue('2026-10-10T10:00');

    await user.type(screen.getByLabelText(d.form.locationLabel), ' Central');
    await user.click(screen.getByRole('button', { name: d.content.save }));

    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledTimes(1));
    expect(adminEvents.update).toHaveBeenCalledWith('e1', {
      title: 'Seminar',
      summary: 'A summary',
      content: '# Hello',
      location: 'Dojo Central',
      startsAt: '2026-10-10T13:00:00.000Z',
      endsAt: '2026-10-10T16:00:00.000Z',
      timezone: 'America/Sao_Paulo',
    });
    expect(Object.keys(adminEvents.update.mock.calls[0][1])).not.toContain('slug');
    expect(adminEvents.findById).toHaveBeenCalledTimes(1);
    expect(adminEvents.list).not.toHaveBeenCalled();
  });

  it.each([
    ['title', d.form.titleLabel, d.form.requiredTitle],
    ['start', d.form.startsAtLabel, d.form.requiredStartsAt],
  ])('blocks the save on an empty %s', async (_n, label, message) => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(d.form.titleLabel);
    await user.clear(screen.getByLabelText(label));
    await user.click(screen.getByRole('button', { name: d.content.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(adminEvents.update).not.toHaveBeenCalled();
  });

  it('blocks the save when the end is before the start', async () => {
    const user = userEvent.setup();
    renderPage();
    const ends = await screen.findByLabelText(d.form.endsAtLabel);
    await user.clear(ends);
    await user.type(ends, '2026-10-10T09:00');
    await user.click(screen.getByRole('button', { name: d.content.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(d.form.invalidRange);
    expect(adminEvents.update).not.toHaveBeenCalled();
  });

  it('renders the preview and returns to the text unchanged', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText(d.form.contentLabel);
    await user.click(screen.getByRole('button', { name: d.content.preview }));
    expect(screen.getByTestId('event-content-preview')).toHaveTextContent('Hello');
    await user.click(screen.getByRole('button', { name: d.content.write }));
    expect(screen.getByLabelText(d.form.contentLabel)).toHaveValue('# Hello');
  });

  it('notes a stale WhatsApp message when the title changes, and not when the message lacks the title', async () => {
    const user = userEvent.setup();
    const view = renderPage();
    const title = await screen.findByLabelText(d.form.titleLabel);
    expect(screen.queryByTestId('event-title-note')).not.toBeInTheDocument();
    await user.type(title, ' II');
    const note = screen.getByTestId('event-title-note');
    expect(note).toHaveTextContent(d.content.titleChangedNote);
    expect(screen.getByRole('link', { name: d.content.titleChangedLink })).toHaveAttribute(
      'href',
      '#event-contact-section',
    );
    view.unmount();

    adminEvents.findById.mockResolvedValue({ ...EVENT, whatsappMessage: 'Hello there' });
    renderPage();
    await user.type(await screen.findByLabelText(d.form.titleLabel), ' II');
    expect(screen.queryByTestId('event-title-note')).not.toBeInTheDocument();
  });

  it('shows the unsaved indicator and asks before an in-app link; declining keeps the text', async () => {
    const user = userEvent.setup();
    renderPage();
    const title = await screen.findByLabelText(d.form.titleLabel);
    await user.type(title, '!');
    expect(screen.getByText(d.content.unsaved)).toBeInTheDocument();
    await user.click(screen.getAllByRole('link')[0]);
    expect(window.confirm).toHaveBeenCalledWith(d.content.leaveConfirm);
    expect(title).toHaveValue('Seminar!');
  });

  it('shows the not-found state with a link to the list for an unknown id', async () => {
    adminEvents.findById.mockResolvedValue(null);
    renderPage('does-not-exist');
    const state = await screen.findByTestId('admin-event-not-found');
    expect(state).toHaveTextContent(d.notFound.title);
    expect(screen.getByRole('link', { name: d.notFound.backLink })).toHaveAttribute('href', '/admin/events');
  });

  it('keeps the legacy sections working below the tab without sending Conteúdo fields', async () => {
    const user = userEvent.setup();
    adminEvents.findById.mockResolvedValue(EVENT);
    client.adminGroups.list.mockResolvedValue([]);
    client.adminUsers.list.mockResolvedValue([]);
    render(
      <DictProvider value={dictEn}>
        <AdminEventProvider eventId="e1">
          <EventShell>
            <EventContentForm />
            <EventLegacySections canPublish />
          </EventShell>
        </AdminEventProvider>
      </DictProvider>,
    );
    const sections = await screen.findByTestId('event-legacy-sections');
    expect(sections).toHaveTextContent(d.contact.sectionTitle);
    expect(sections).toHaveTextContent(d.flyer.sectionTitle);
    expect(sections).toHaveTextContent(d.publish.sectionTitle);
    await user.type(screen.getByLabelText(d.contact.labelLabel), 'Join');
    await user.click(screen.getByRole('button', { name: d.form.saveButton }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledTimes(1));
    const body = adminEvents.update.mock.calls[0][1];
    expect(body).toEqual({
      audience: 'public',
      whatsappNumber: '5519999991155',
      whatsappMessage: 'Hi, I want to join Seminar',
      contactLabel: 'Join',
    });
  });
});
