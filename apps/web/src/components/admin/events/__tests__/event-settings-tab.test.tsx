import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import { AdminEventsApiError, type AdminEvent } from '@web/lib/admin-events-api';

const d = dictEn.admin.events;

const adminEvents = vi.hoisted(() => ({ findById: vi.fn(), update: vi.fn() }));
const client = { adminEvents };
const auth = vi.hoisted(() => ({ admin: true }));

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});
vi.mock('@web/hooks/use-auth', () => ({ useHasRole: () => auth.admin }));
vi.mock('next/navigation', () => ({ usePathname: () => '/admin/events/e1/settings' }));

import { EventShell } from '../EventShell';
import { EventContentForm } from '../EventContentForm';
import { AdminEventProvider } from '@web/context/admin-event-context';
import AdminEventSettingsPage from '@web/app/(protected)/admin/events/[eventId]/settings/page';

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

function renderTab(page: React.ReactNode = <AdminEventSettingsPage />) {
  return render(
    <DictProvider value={dictEn}>
      <AdminEventProvider eventId="e1">
        <EventShell>{page}</EventShell>
      </AdminEventProvider>
    </DictProvider>,
  );
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: d.actions.menuLabel }));
}

describe('Ajustes tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.admin = true;
    adminEvents.findById.mockResolvedValue(EVENT);
  });

  it('offers a draft Publish and a status-only PATCH', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockResolvedValue({ ...EVENT, status: 'published' });
    renderTab();
    await user.click(await screen.findByRole('button', { name: d.publish.publishButton }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'published' }));
    expect(await screen.findByRole('button', { name: d.publish.unpublishButton })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: d.publish.publishButton })).not.toBeInTheDocument();
  });

  it('offers a published event Back to draft, and an archived one both transitions', async () => {
    adminEvents.findById.mockResolvedValue({ ...EVENT, status: 'published' });
    const first = renderTab();
    expect(await screen.findByRole('button', { name: d.publish.unpublishButton })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: d.publish.publishButton })).not.toBeInTheDocument();
    first.unmount();

    adminEvents.findById.mockResolvedValue({ ...EVENT, status: 'archived' });
    renderTab();
    expect(await screen.findByRole('button', { name: d.publish.publishButton })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: d.publish.unpublishButton })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: d.publish.archiveButton })).not.toBeInTheDocument();
  });

  it('disables Publish for a content creator with its reason, and shows a 403 as forbidden', async () => {
    auth.admin = false;
    renderTab();
    expect(await screen.findByRole('button', { name: d.publish.publishButton })).toBeDisabled();
    expect(screen.getByText(d.publish.adminOnly)).toBeInTheDocument();
  });

  it('shows the forbidden message when the API still answers 403', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockRejectedValue(new AdminEventsApiError(403, 'Forbidden'));
    renderTab();
    await user.click(await screen.findByRole('button', { name: d.publish.publishButton }));
    expect(await screen.findByText(d.publish.forbidden)).toBeInTheDocument();
  });

  it('keeps the slug locked, sends it only after unlock and only when changed', async () => {
    const user = userEvent.setup();
    renderTab();
    const input = await screen.findByLabelText(dictEn.admin.events.slug.label);
    expect(input).toHaveAttribute('readonly');
    expect(screen.getByTestId('event-address')).toHaveTextContent('/events/seminar');
    expect(screen.queryByRole('button', { name: d.settings.slugSave })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: d.slug.overrideButton }));
    await user.click(screen.getByRole('button', { name: d.slug.overrideConfirm }));
    expect(input).not.toHaveAttribute('readonly');
    // Unchanged: nothing to save.
    expect(screen.getByRole('button', { name: d.settings.slugSave })).toBeDisabled();

    await user.clear(input);
    await user.type(input, 'new-link');
    expect(screen.getByText(d.settings.slugUnsaved)).toBeInTheDocument();
    adminEvents.update.mockResolvedValue({ ...EVENT, slug: 'new-link' });
    await user.click(screen.getByRole('button', { name: d.settings.slugSave }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { slug: 'new-link' }));
    expect(await screen.findByTestId('event-address')).toHaveTextContent('/events/new-link');
  });

  it('shows the conflict message and keeps the typed slug', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockRejectedValue(new AdminEventsApiError(409, 'SlugConflict'));
    renderTab();
    const input = await screen.findByLabelText(d.slug.label);
    await user.click(screen.getByRole('button', { name: d.slug.overrideButton }));
    await user.click(screen.getByRole('button', { name: d.slug.overrideConfirm }));
    await user.clear(input);
    await user.type(input, 'taken');
    await user.click(screen.getByRole('button', { name: d.settings.slugSave }));
    expect(await screen.findByText(d.form.errorSlugConflict)).toBeInTheDocument();
    expect(input).toHaveValue('taken');
  });

  it('copies the event id from the tab', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderTab();
    await user.click(await screen.findByRole('button', { name: d.settings.copyId }));
    expect(writeText).toHaveBeenCalledWith('e1');
    expect(await screen.findAllByText(d.settings.idCopied)).not.toHaveLength(0);
  });

  it('archives only after confirmation, with one status PATCH and no window.confirm', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm');
    adminEvents.update.mockResolvedValue({ ...EVENT, status: 'archived' });
    renderTab();
    const section = (await screen.findByRole('heading', { name: d.settings.archiveHeading })).closest('section')!;
    await user.click(within(section).getByRole('button', { name: d.publish.archiveButton }));
    expect(adminEvents.update).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(d.actions.archiveMessage('Seminar'));
    await user.click(within(dialog).getAllByRole('button')[1]);
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledTimes(1));
    expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'archived' });
    expect(confirm).not.toHaveBeenCalled();
    expect(await screen.findByText(d.settings.archivedNotice)).toBeInTheDocument();
  });
});

describe('Event actions menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.admin = true;
    adminEvents.findById.mockResolvedValue(EVENT);
  });

  it('lists Rename, Archive and Copy ID on a draft, without Open on the board', async () => {
    const user = userEvent.setup();
    renderTab();
    await openMenu(user);
    expect(screen.getByRole('menuitem', { name: d.actions.rename })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: d.actions.archive })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: d.actions.copyId })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: d.actions.openOnBoard })).not.toBeInTheDocument();
  });

  it('offers Open on the board only while published, in a new tab', async () => {
    const user = userEvent.setup();
    adminEvents.findById.mockResolvedValue({ ...EVENT, status: 'published' });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderTab();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.openOnBoard }));
    expect(open).toHaveBeenCalledWith('/events/seminar', '_blank', 'noopener,noreferrer');
  });

  it('offers Back to draft on an archived event instead of Archive', async () => {
    const user = userEvent.setup();
    adminEvents.findById.mockResolvedValue({ ...EVENT, status: 'archived' });
    adminEvents.update.mockResolvedValue({ ...EVENT, status: 'draft' });
    renderTab();
    await openMenu(user);
    expect(screen.queryByRole('menuitem', { name: d.actions.archive })).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: d.actions.backToDraft }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'draft' }));
  });

  it('archives from the menu through the same confirmation and call', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockResolvedValue({ ...EVENT, status: 'archived' });
    renderTab();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.archive }));
    expect(adminEvents.update).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button')[1]);
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledTimes(1));
    expect(adminEvents.update).toHaveBeenCalledWith('e1', { status: 'archived' });
  });

  it('copies the id from the menu', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderTab();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.copyId }));
    expect(writeText).toHaveBeenCalledWith('e1');
  });

  it('renames with a title-only PATCH and the shell shows the new title', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockResolvedValue({ ...EVENT, title: 'Winter Seminar' });
    renderTab();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.rename }));
    const field = within(screen.getByRole('dialog')).getByLabelText(d.actions.renameLabel);
    await user.clear(field);
    await user.type(field, 'Winter Seminar');
    await user.click(screen.getByRole('button', { name: d.actions.renameSave }));
    await waitFor(() => expect(adminEvents.update).toHaveBeenCalledWith('e1', { title: 'Winter Seminar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Winter Seminar' })).toBeInTheDocument();
  });

  it('lets an open Conteúdo follow a rename unless its title is being edited', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockResolvedValue({ ...EVENT, title: 'Winter Seminar' });
    renderTab(<EventContentForm />);
    const title = await screen.findByLabelText(d.form.titleLabel);
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.rename }));
    const field = within(screen.getByRole('dialog')).getByLabelText(d.actions.renameLabel);
    await user.clear(field);
    await user.type(field, 'Winter Seminar');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.actions.renameSave }));
    await waitFor(() => expect(title).toHaveValue('Winter Seminar'));
  });

  it('keeps a title being edited in Conteúdo when the event is renamed', async () => {
    const user = userEvent.setup();
    adminEvents.update.mockResolvedValue({ ...EVENT, title: 'Winter Seminar' });
    renderTab(<EventContentForm />);
    const title = await screen.findByLabelText(d.form.titleLabel);
    await user.type(title, '!');
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: d.actions.rename }));
    const field = within(screen.getByRole('dialog')).getByLabelText(d.actions.renameLabel);
    await user.clear(field);
    await user.type(field, 'Winter Seminar');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.actions.renameSave }));
    await screen.findByRole('heading', { level: 1, name: 'Winter Seminar' });
    expect(title).toHaveValue('Seminar!');
  });
});
