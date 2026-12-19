/**
 * `/admin/topics/{id}` — the *Conteúdo* tab: what it saves, the Escrever /
 * Visualizar toggle and the unsaved-changes question.
 */
import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';

const mocks = vi.hoisted(() => ({
  client: {
    adminTopics: { list: vi.fn(), update: vi.fn() },
    adminTags: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/topics/kyu9',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: false }),
  useHasRole: () => true,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import AdminTopicContentPage from '../page';
import { KYU9, NODES, renderTopicRoute } from './fixtures';

const d = dictPt.admin.topics;

/** Whether a click got past the guard (a bubble-phase `document` listener saw it). */
let reached: ReturnType<typeof vi.fn>;
const onBubble = (e: Event) => {
  if ((e.target as Element).closest('a')) {
    reached();
    e.preventDefault(); // jsdom does not implement navigation
  }
};
const confirmSpy = vi.fn<(message?: string) => boolean>();
const originalConfirm = window.confirm;

async function openTab() {
  await renderTopicRoute('kyu9', <AdminTopicContentPage />);
  const title = await screen.findByLabelText(d.detail.titleLabel);
  return { title, content: screen.getByLabelText(d.detail.contentLabel) };
}

const saveButton = () => screen.getByRole('button', { name: d.content.save });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.list.mockResolvedValue(NODES);
  mocks.client.adminTopics.update.mockResolvedValue(KYU9);
  mocks.client.adminTags.list.mockResolvedValue([]);
  reached = vi.fn();
  document.addEventListener('click', onBubble);
  confirmSpy.mockReset().mockReturnValue(false);
  window.confirm = confirmSpy;
});

afterEach(() => {
  document.removeEventListener('click', onBubble);
  window.confirm = originalConfirm;
});

describe('Conteúdo tab', () => {
  it('seeds title, Markdown and tags from the topic and starts clean', async () => {
    const { title, content } = await openTab();

    expect(title).toHaveValue('9º Kyu');
    expect(content).toHaveValue('# Olá');
    expect(screen.getByText('Kihon')).toBeInTheDocument();
    expect(screen.queryByText(d.content.unsaved)).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('parity #5 · parity #10 · parity #11 — saves with one PATCH whose body has exactly title, content and tags', async () => {
    const user = userEvent.setup();
    const { title, content } = await openTab();

    await user.clear(title);
    await user.type(title, 'Nono Kyu');
    await user.type(content, ' mundo');
    await user.type(screen.getByRole('combobox', { name: d.detail.tagsLabel }), 'Soco{Enter}');
    expect(screen.getByText(d.content.unsaved)).toBeInTheDocument();

    await user.click(saveButton());

    await waitFor(() => expect(mocks.client.adminTopics.update).toHaveBeenCalledTimes(1));
    const [id, body] = mocks.client.adminTopics.update.mock.calls[0];
    expect(id).toBe('kyu9');
    // Never status, visibility, estimatedMinutes, prerequisiteIds or tagIds:
    // that is what lets a content creator rename a published topic.
    expect(body).toEqual({ title: 'Nono Kyu', content: '# Olá mundo', tags: ['Kihon', 'Soco'] });
    expect(Object.keys(body).sort()).toEqual(['content', 'tags', 'title']);

    expect(await screen.findByText(d.toast.changesSaved)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(d.content.unsaved)).not.toBeInTheDocument());
    // The list is re-read once after the save; the typed text is kept.
    expect(mocks.client.adminTopics.list).toHaveBeenCalledTimes(2);
    expect(title).toHaveValue('Nono Kyu');
  });

  it('keeps the typed text and shows the message when the save fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTopics.update.mockRejectedValue(new Error('Forbidden'));
    const { title } = await openTab();

    await user.type(title, '!');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden');
    expect(title).toHaveValue('9º Kyu!');
    expect(screen.getByText(d.content.unsaved)).toBeInTheDocument();
  });

  it('refuses an empty title without a request', async () => {
    const user = userEvent.setup();
    const { title } = await openTab();

    await user.clear(title);
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(d.form.titleRequired);
    expect(mocks.client.adminTopics.update).not.toHaveBeenCalled();
  });

  it('Visualizar renders the typed Markdown and Escrever returns to the same text', async () => {
    const user = userEvent.setup();
    const { content } = await openTab();

    await user.clear(content);
    await user.type(content, '## Postura\n\nTexto **forte**');
    await user.click(screen.getByRole('button', { name: d.content.preview }));

    const preview = screen.getByTestId('topic-content-preview');
    expect(within(preview).getByRole('heading', { level: 2, name: 'Postura' })).toBeInTheDocument();
    expect(within(preview).getByText('forte').tagName).toBe('STRONG');
    expect(screen.queryByLabelText(d.detail.contentLabel)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: d.content.write }));
    expect(screen.getByLabelText(d.detail.contentLabel)).toHaveValue('## Postura\n\nTexto **forte**');
  });

  it('asks before leaving through a path link or a sibling link; declining keeps the text', async () => {
    const user = userEvent.setup();
    const { content } = await openTab();
    await user.type(content, ' rascunho');

    const path = screen.getByRole('navigation', { name: d.shell.pathLabel });
    fireEvent.click(within(path).getByRole('link', { name: 'Programa' }));
    const siblings = screen.getByRole('navigation', { name: d.shell.siblingsIn('Programa') });
    fireEvent.click(within(siblings).getByRole('link', { name: '8º Kyu' }));

    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(confirmSpy).toHaveBeenCalledWith(d.content.leaveConfirm);
    expect(reached).not.toHaveBeenCalled();
    expect(content).toHaveValue('# Olá rascunho');
  });

  it('lets the navigation through when the question is accepted', async () => {
    const user = userEvent.setup();
    confirmSpy.mockReturnValue(true);
    const { content } = await openTab();
    await user.type(content, ' rascunho');

    const siblings = screen.getByRole('navigation', { name: d.shell.siblingsIn('Programa') });
    fireEvent.click(within(siblings).getByRole('link', { name: '8º Kyu' }));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('never asks with a clean form', async () => {
    await openTab();

    const siblings = screen.getByRole('navigation', { name: d.shell.siblingsIn('Programa') });
    fireEvent.click(within(siblings).getByRole('link', { name: '8º Kyu' }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(reached).toHaveBeenCalledTimes(1);
  });
});
