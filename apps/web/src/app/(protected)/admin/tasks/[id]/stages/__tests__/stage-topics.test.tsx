/**
 * `/admin/tasks/{id}/stages` — *Tópicos da etapa…*: a stage's own topics in
 * the picker's dialog, one stage-topics request per change carrying the full
 * list, and the row's count following. "parity #11" is the row of RFC 0030
 * *Capability parity*.
 */
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import { AdminTasksApiError, type TaskDetail, type TaskStage } from '@web/lib/admin-tasks-api';

const mocks = vi.hoisted(() => ({
  client: {
    adminTasks: { getById: vi.fn(), update: vi.fn(), archive: vi.fn(), setStageTopics: vi.fn() },
    adminTopics: { list: vi.fn() },
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/tasks/kata/stages',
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

import { topic } from '@web/app/(protected)/admin/topics/[id]/__tests__/fixtures';
import AdminTaskStagesPage from '../page';
import { renderTaskRoute, task } from '../../__tests__/fixtures';

const d = dictPt.admin.tasks;
const s = d.stages;
const t = d.topics;

const stage = (id: string, label: string, order: number): TaskStage => ({
  id, taskId: 'kata', label, order, createdAt: '2026-01-01T00:00:00Z',
});
const A = stage('a', 'Aquecimento', 0);
const B = stage('b', 'Oi Zuki em Zenkutsu Dachi', 1);

const KIHON = topic('kihon', null, 'Karate Kihon', { status: 'published', order: 0 });
const OI_ZUKI = topic('oi', 'kihon', 'Oi Zuki', { status: 'published', order: 0 });
const CHUDAN = topic('chudan', 'kihon', 'Chūdan Tsuki', { status: 'published', order: 1 });
const GYAKU = topic('gyaku', 'kihon', 'Gyaku Zuki', { status: 'draft', order: 2 });
const OLD = topic('old', null, 'Kata antigo', { status: 'published', archived: true, order: 1 });

const detail = (stageTopicIds: Record<string, string[]>, overrides: Partial<TaskDetail> = {}) =>
  task({ status: 'published', stages: [A, B], taskTopicIds: ['oi', 'chudan', 'gyaku'], stageTopicIds, ...overrides });

async function openDialog(user: ReturnType<typeof userEvent.setup>, first: TaskDetail, label = B.label) {
  mocks.client.adminTasks.getById.mockResolvedValue(first);
  await renderTaskRoute('kata', <AdminTaskStagesPage />);
  await screen.findByTestId('task-stages');
  await user.click(screen.getByRole('button', { name: s.rowMenuLabel(label) }));
  await user.click(screen.getByRole('menuitem', { name: s.stageTopics }));
  return screen.findByRole('dialog', { name: t.stageHeading(label) });
}

const chips = (dialog: HTMLElement) =>
  Array.from(dialog.querySelectorAll('[data-linked-topic-id]')).map((chip) => chip.getAttribute('data-linked-topic-id'));
const offered = (dialog: HTMLElement) =>
  within(dialog).queryAllByRole('option').map((option) => option.querySelector('.font-medium')?.textContent);
const countOf = (label: string) =>
  within(screen.getByText(label, { selector: '[data-testid="stage-label"]' }).closest('li') as HTMLElement)
    .getByTestId('stage-topic-count').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.adminTopics.list.mockResolvedValue([KIHON, OI_ZUKI, CHUDAN, GYAKU, OLD]);
  mocks.client.adminTasks.setStageTopics.mockResolvedValue(undefined);
});

describe('Etapas — Tópicos da etapa…', () => {
  it('parity #11 — opens a dialog naming the stage, with its topics as chips and focus in the search field', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user, detail({ b: ['oi'] }));

    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(chips(dialog)).toEqual(['oi']);
    expect(within(dialog).getByRole('combobox')).toHaveFocus();
    // Full screen under 640 px, a centred panel from there.
    expect(dialog.className).toContain('h-dvh');
    expect(dialog.className).toContain('sm:h-auto');
    expect(mocks.client.adminTasks.setStageTopics).not.toHaveBeenCalled();
  });

  it('parity #11 — offers only topics linked to the task, minus archived ones and the ones already on the stage; a draft is offered', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(
      user,
      detail({ a: ['chudan'], b: ['oi'] }, { taskTopicIds: ['oi', 'chudan', 'gyaku', 'old'] }),
    );

    // Karate Kihon is not linked to the task; Kata antigo is archived; Oi Zuki is already on the stage.
    expect(offered(dialog)).toEqual(['Chūdan Tsuki', 'Gyaku Zuki']);
    await user.keyboard('kihon');
    expect(offered(dialog)).toEqual([]);
    expect(dialog).toHaveTextContent(t.stageHelp);
  });

  it('points at the Tópicos tab when the task has no linked topic to offer', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user, detail({}, { taskTopicIds: [] }));

    expect(dialog).toHaveTextContent(t.stageNoTaskTopics);
    expect(offered(dialog)).toEqual([]);
    expect(within(dialog).getByTestId('linked-topics-empty')).toHaveTextContent(t.stageEmpty);
  });

  it('parity #11 — adding sends one stage-topics request with the previous ids plus the new one, and the row count follows', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user, detail({ b: ['oi'] }));
    expect(countOf(B.label)).toBe(s.topicCount(1));

    mocks.client.adminTasks.getById.mockResolvedValue(detail({ b: ['oi', 'chudan'] }));
    await user.keyboard('chudan{Enter}');

    await waitFor(() => expect(mocks.client.adminTasks.setStageTopics).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTasks.setStageTopics).toHaveBeenCalledWith('kata', 'b', ['oi', 'chudan']);
    await waitFor(() => expect(countOf(B.label)).toBe(s.topicCount(2)));
    // The dialog stays open on the saved list, and the other stage is untouched.
    expect(chips(dialog)).toEqual(['oi', 'chudan']);
    expect(countOf(A.label)).toBe(s.topicCount(0));
  });

  it('parity #11 — removing sends one stage-topics request without the id, and the row count follows', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user, detail({ b: ['oi', 'chudan'] }));

    mocks.client.adminTasks.getById.mockResolvedValue(detail({ b: ['chudan'] }));
    await user.click(within(dialog).getByRole('button', { name: t.remove('Oi Zuki') }));

    await waitFor(() => expect(mocks.client.adminTasks.setStageTopics).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTasks.setStageTopics).toHaveBeenCalledWith('kata', 'b', ['chudan']);
    await waitFor(() => expect(countOf(B.label)).toBe(s.topicCount(1)));
    expect(chips(dialog)).toEqual(['chudan']);
    // The removed chip took its button with it: the keyboard stays in the dialog.
    expect(within(dialog).getByRole('combobox')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a raw id in the body of a change that did not remove it', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user, detail({ b: ['ghost-id'] }));

    expect(within(dialog).getByText('ghost-id')).toBeInTheDocument();
    await user.keyboard('oi zuki{Enter}');

    await waitFor(() =>
      expect(mocks.client.adminTasks.setStageTopics).toHaveBeenCalledWith('kata', 'b', ['ghost-id', 'oi']),
    );
  });

  it('says why inline when the API still refuses a topic as outside the task, and shows the saved chips', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.setStageTopics.mockRejectedValue(
      new AdminTasksApiError('STAGE_TOPIC_NOT_IN_TASK', 409, { missingTopicIds: ['chudan'] }),
    );
    const dialog = await openDialog(user, detail({ b: ['oi'] }));

    await user.keyboard('chudan{Enter}');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(s.errorTopicNotInTask);
    expect(chips(dialog)).toEqual(['oi']);
    expect(countOf(B.label)).toBe(s.topicCount(1));
  });

  it('closes on Escape without a request, focus kept inside while open', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user, detail({ b: ['oi'] }));

    // Search field → Fechar → the chip's remove (first in the dialog) → back to the search field.
    await user.tab();
    expect(within(dialog).getByRole('button', { name: dictPt.admin.topics.picker.close })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: t.remove('Oi Zuki') })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('combobox')).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.client.adminTasks.setStageTopics).not.toHaveBeenCalled();
  });
});
