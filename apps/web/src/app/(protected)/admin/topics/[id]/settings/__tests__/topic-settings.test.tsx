/**
 * `/admin/topics/{id}/settings` — the *Ajustes* tab: the publish controls
 * follow the session's role (the six cases of `topics-page-publish.test.tsx`,
 * carried over), the request body holds only this tab's fields, the id is
 * copied, *Arquivar* asks and calls once, and unsaved edits guard the tab bar.
 */
import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn(), archive: vi.fn() },
    adminTags: { list: vi.fn() },
  },
  // `true` renders as an admin, `false` as a content creator (the layout's
  // access check, `useHasRole(ADMIN, CONTENT_CREATOR)`, stays true).
  session: { isAdmin: true },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/topics/kyu8/settings',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: false }),
  useHasRole: (...roles: string[]) =>
    roles.length === 1 && roles[0] === 'admin' ? mocks.session.isAdmin : true,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import AdminTopicSettingsPage from '../page';
import { KYU8, KYU9, KYU9_CHILD, OTHER_ROOT, PROGRAMA, renderTopicRoute } from '../../__tests__/fixtures';

const d = dictPt.admin.topics;

/** The topic under test, a draft: 8º Kyu, with 10 minutes and one prerequisite. */
const DRAFT = { ...KYU8, estimatedMinutes: 10, prerequisiteIds: ['kyu9'] };
const PUBLISHED = { ...DRAFT, status: 'published' as const };
const ARCHIVED = { ...DRAFT, status: 'archived' as const, archived: true };
const listWith = (topic: typeof DRAFT) => [PROGRAMA, OTHER_ROOT, KYU9, topic, KYU9_CHILD];

const confirmSpy = vi.fn<(message?: string) => boolean>();
const originalConfirm = window.confirm;
let reached: ReturnType<typeof vi.fn>;
const onBubble = (e: Event) => {
  if ((e.target as Element).closest('a')) {
    reached();
    e.preventDefault(); // jsdom does not implement navigation
  }
};

async function openTab() {
  await renderTopicRoute('kyu8', <AdminTopicSettingsPage />);
  return (await screen.findByRole('combobox', { name: d.detail.statusLabel })) as HTMLSelectElement;
}

const optionValues = (select: HTMLSelectElement) => Array.from(select.options).map((o) => o.value);
const visibility = () => screen.getByRole('combobox', { name: d.detail.visibilityLabel }) as HTMLSelectElement;
const minutes = () => screen.getByRole('spinbutton', { name: d.detail.minutesLabel }) as HTMLInputElement;
/** The prerequisite chips, as the ids they stand for, in order. */
const prereqs = () =>
  Array.from(screen.getByTestId('topic-settings').querySelectorAll('[data-prerequisite-id]')).map((chip) =>
    chip.getAttribute('data-prerequisite-id'),
  );
/** Adds a prerequisite the way the operator does: the picker, by title. */
async function addPrereq(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(screen.getByRole('button', { name: d.prereqs.add }));
  await user.type(screen.getByRole('combobox', { name: d.prereqs.searchLabel }), title);
  await user.click(screen.getByRole('option', { name: new RegExp(`^${title}`) }));
}
const saveButton = () => screen.getByRole('button', { name: d.content.save });
const unsaved = () => screen.getByTestId('topic-settings-unsaved');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.isAdmin = true;
  mocks.client.adminTopics.list.mockResolvedValue(listWith(DRAFT));
  mocks.client.adminTopics.update.mockResolvedValue(DRAFT);
  mocks.client.adminTopics.archive.mockResolvedValue(undefined);
  reached = vi.fn();
  document.addEventListener('click', onBubble);
  confirmSpy.mockReset().mockReturnValue(false);
  window.confirm = confirmSpy;
});

afterEach(() => {
  document.removeEventListener('click', onBubble);
  window.confirm = originalConfirm;
});

describe('Ajustes tab — the route and its sections', () => {
  it('opens at its own address, last and active in the tab bar', async () => {
    await openTab();

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    const links = within(tabs).getAllByRole('link');
    const last = links[links.length - 1];
    expect(last).toHaveTextContent(d.tabs.settings);
    expect(last).toHaveAttribute('href', '/admin/topics/kyu8/settings');
    expect(last).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: d.tabs.content })).not.toHaveAttribute('aria-current');
  });

  it('lays the settings out as headed sections, seeded from the topic and clean', async () => {
    const select = await openTab();

    const headings = within(screen.getByTestId('topic-settings'))
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      d.detail.statusLabel,
      d.detail.visibilityLabel,
      d.detail.minutesLabel,
      d.prereqs.heading,
      d.settings.idHeading,
      d.settings.archiveHeading,
    ]);
    expect(select.value).toBe('draft');
    expect(visibility().value).toBe('restricted');
    expect(screen.getByText(d.detail.visibilityHelp)).toBeInTheDocument();
    expect(minutes().value).toBe('10');
    expect(prereqs()).toEqual(['kyu9']);
    expect(screen.getByRole('list', { name: d.prereqs.heading })).toHaveTextContent('9º Kyu');
    expect(unsaved()).toBeEmptyDOMElement();
    expect(saveButton()).toBeDisabled();
  });
});

describe('Ajustes tab — publish controls follow the role', () => {
  it('parity #12 · parity #24 — a content creator on a draft is not offered "Publicado" and sees why', async () => {
    mocks.session.isAdmin = false;
    const select = await openTab();

    expect(optionValues(select)).toEqual(['draft']);
    expect(screen.queryByRole('option', { name: d.detail.statusPublished })).toBeNull();
    expect(screen.getByText(d.detail.publishAdminOnly)).toBeInTheDocument();
  });

  it('parity #24 — a content creator on a published topic sees its real status and saves another field without `status`', async () => {
    mocks.session.isAdmin = false;
    mocks.client.adminTopics.list.mockResolvedValue(listWith(PUBLISHED));
    const user = userEvent.setup();
    const select = await openTab();

    expect(select.value).toBe('published');
    expect(optionValues(select)).toEqual(['draft', 'published']);

    await user.selectOptions(visibility(), 'public');
    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    const [id, body] = mocks.client.adminTopics.update.mock.calls[0];
    expect(id).toBe('kyu8');
    expect(body.visibility).toBe('public');
    expect(body).not.toHaveProperty('status');
  });

  it('a content creator can still move a published topic back to draft', async () => {
    mocks.session.isAdmin = false;
    mocks.client.adminTopics.list.mockResolvedValue(listWith(PUBLISHED));
    const user = userEvent.setup();
    const select = await openTab();

    await user.selectOptions(select, 'draft');
    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTopics.update.mock.calls[0][1].status).toBe('draft');
  });

  it('parity #12 — an admin is offered "Publicado" and saving it sends that status', async () => {
    const user = userEvent.setup();
    const select = await openTab();

    expect(optionValues(select)).toEqual(['draft', 'published']);
    expect(screen.queryByText(d.detail.publishAdminOnly)).toBeNull();

    await user.selectOptions(select, 'published');
    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    const [id, body] = mocks.client.adminTopics.update.mock.calls[0];
    expect(id).toBe('kyu8');
    expect(body.status).toBe('published');
  });

  it('a refused publish is shown inline with the publish message and every value kept', async () => {
    mocks.client.adminTopics.update.mockRejectedValue(new Error('Forbidden'));
    const user = userEvent.setup();
    const select = await openTab();

    await user.clear(minutes());
    await user.type(minutes(), '45');
    await addPrereq(user, 'Kata');
    await user.selectOptions(visibility(), 'private');
    await user.selectOptions(select, 'published');
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(d.detail.publishForbidden('Forbidden'));
    expect(select.value).toBe('published');
    expect(visibility().value).toBe('private');
    expect(minutes().value).toBe('45');
    expect(prereqs()).toEqual(['kyu9', 'kata']);
    expect(unsaved()).toHaveTextContent(d.content.unsaved);
  });

  it('a refusal on a save that did not try to publish shows the plain API message', async () => {
    mocks.client.adminTopics.update.mockRejectedValue(new Error('Forbidden'));
    const user = userEvent.setup();
    await openTab();

    await user.selectOptions(visibility(), 'public');
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Forbidden');
    expect(alert).not.toHaveTextContent(d.detail.publishForbidden('Forbidden'));
    expect(visibility().value).toBe('public');
  });
});

describe('Ajustes tab — what it saves', () => {
  it('parity #13 · parity #14 — sends one PATCH with exactly visibility, estimatedMinutes and prerequisiteIds when the status is untouched', async () => {
    const user = userEvent.setup();
    await openTab();

    await user.selectOptions(visibility(), 'public');
    await user.clear(minutes());
    await user.type(minutes(), '25');
    await addPrereq(user, 'Kata');
    expect(unsaved()).toHaveTextContent(d.content.unsaved);

    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    const [id, body] = mocks.client.adminTopics.update.mock.calls[0];
    expect(id).toBe('kyu8');
    // Never status (unchanged), title, content or tags.
    expect(body).toEqual({ visibility: 'public', estimatedMinutes: 25, prerequisiteIds: ['kyu9', 'kata'] });
    expect(Object.keys(body).sort()).toEqual(['estimatedMinutes', 'prerequisiteIds', 'visibility']);

    expect(await screen.findByText(d.toast.changesSaved)).toBeInTheDocument();
    await waitFor(() => expect(unsaved()).toBeEmptyDOMElement());
    // The list is re-read once after the save; what was typed is kept.
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);
    expect(minutes().value).toBe('25');
  });

  it('adds `status` — and nothing from Conteúdo — when the status changed', async () => {
    const user = userEvent.setup();
    const select = await openTab();

    await user.selectOptions(select, 'published');
    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    const body = mocks.client.adminTopics.update.mock.calls[0][1];
    expect(body).toEqual({ status: 'published', visibility: 'restricted', estimatedMinutes: 10, prerequisiteIds: ['kyu9'] });
    for (const key of ['title', 'content', 'tags', 'tagIds']) expect(body).not.toHaveProperty(key);
  });
});

describe('Ajustes tab — topic id', () => {
  it('parity #16 — shows the id and copies it to the clipboard, confirming it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openTab();

    expect(screen.getByTestId('topic-id-value')).toHaveTextContent('kyu8');
    fireEvent.click(screen.getByRole('button', { name: d.settings.copyId }));

    expect(writeText).toHaveBeenCalledWith('kyu8');
    expect(await screen.findByText(d.settings.idCopied)).toBeInTheDocument();
    // Copying is not an edit.
    expect(unsaved()).toBeEmptyDOMElement();
  });

  it('says so when the clipboard refuses', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await openTab();

    fireEvent.click(screen.getByRole('button', { name: d.settings.copyId }));

    expect(await screen.findByText(d.settings.idCopyFailed)).toBeInTheDocument();
  });
});

describe('Ajustes tab — Arquivar', () => {
  const archiveButton = () => screen.getByRole('button', { name: d.archiveButton });

  it('parity #9 — asks with the descendants warning and does nothing when cancelled', async () => {
    const user = userEvent.setup();
    await openTab();

    await user.click(archiveButton());
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(d.confirm.archiveMessage('8º Kyu'));

    await user.click(within(dialog).getByRole('button', { name: d.confirm.cancelButton }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.client.adminTopics.archive).not.toHaveBeenCalled();
  });

  it('parity #9 — archives once on confirm, refreshes and stays on the topic, now shown as archived', async () => {
    const user = userEvent.setup();
    const select = await openTab();
    await user.selectOptions(visibility(), 'public');

    await user.click(archiveButton());
    // From now on the list answers with the archived topic.
    mocks.client.adminTopics.list.mockResolvedValue(listWith(ARCHIVED));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.confirm.confirmButton }));

    expect(await screen.findByText(d.toast.topicArchived)).toBeInTheDocument();
    expect(mocks.client.adminTopics.archive).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTopics.archive).toHaveBeenCalledWith('kyu8');
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);

    // Still on the topic: the shell's badge and the tab both say archived, with no way back.
    expect(screen.getByRole('heading', { level: 1, name: '8º Kyu' })).toBeInTheDocument();
    expect(screen.getAllByText(d.detail.statusArchived).length).toBeGreaterThanOrEqual(2);
    expect(select).toBeDisabled();
    expect(optionValues(select)).toEqual(['archived']);
    expect(screen.getByText(d.settings.statusLocked)).toBeInTheDocument();
    expect(screen.getByText(d.settings.archivedNotice)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: d.archiveButton })).toBeNull();
    // The other unsaved edit survived the archive.
    expect(visibility().value).toBe('public');
    expect(unsaved()).toHaveTextContent(d.content.unsaved);
  });

  it('reports a failed archive and leaves the topic as it was', async () => {
    mocks.client.adminTopics.archive.mockRejectedValue(new Error('Failed to archive topic (403)'));
    const user = userEvent.setup();
    const select = await openTab();

    await user.click(archiveButton());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: d.confirm.confirmButton }));

    expect(await screen.findByText('Failed to archive topic (403)')).toBeInTheDocument();
    expect(select.value).toBe('draft');
    expect(archiveButton()).toBeEnabled();
  });

  it('offers an archived topic no archive button and no status to choose', async () => {
    mocks.client.adminTopics.list.mockResolvedValue(listWith(ARCHIVED));
    const select = await openTab();

    expect(select).toBeDisabled();
    expect(select.value).toBe('archived');
    expect(screen.queryByRole('button', { name: d.archiveButton })).toBeNull();
  });
});

describe('Ajustes tab — unsaved changes', () => {
  it('asks before following the Conteúdo tab link; declining keeps the edit', async () => {
    const user = userEvent.setup();
    await openTab();
    await user.selectOptions(visibility(), 'public');

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    fireEvent.click(within(tabs).getByRole('link', { name: d.tabs.content }));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenCalledWith(d.content.leaveConfirm);
    expect(reached).not.toHaveBeenCalled();
    expect(visibility().value).toBe('public');
  });

  it('never asks with a clean form', async () => {
    await openTab();

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    fireEvent.click(within(tabs).getByRole('link', { name: d.tabs.content }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(reached).toHaveBeenCalledTimes(1);
  });
});
