import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import { AdminTasksApiError, type TaskDetail } from '@web/lib/admin-tasks-api';

const client = vi.hoisted(() => ({
  adminTasks: { getById: vi.fn() },
  adminTopics: { list: vi.fn() },
}));

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  // A stable object: the provider keys its load effect on the client identity.
  return { ...actual, useApiClient: () => client };
});

import { AdminTaskProvider, useAdminTask } from '../admin-task-context';

const TASK: TaskDetail = {
  id: 't1',
  title: 'Kata',
  description: '',
  status: 'draft',
  createdBy: 'u1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  stages: [],
  taskTopicIds: [],
  stageTopicIds: {},
};

function Probe() {
  const latest = useAdminTask();
  const state = latest.loading ? 'loading' : latest.notFound ? 'not-found' : latest.error || 'ready';
  return (
    <div>
      <button type="button" onClick={() => void latest.refresh()}>refresh</button>
      <span data-testid="state">{state}</span>
      <span data-testid="task">{latest.task?.title ?? 'none'}</span>
      <span data-testid="topics">{latest.topics.length}</span>
    </div>
  );
}

function tree(taskId: string) {
  return (
    <DictProvider value={dictEn}>
      <AdminTaskProvider taskId={taskId}>
        <Probe />
      </AdminTaskProvider>
    </DictProvider>
  );
}

describe('AdminTaskProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.adminTasks.getById.mockResolvedValue(TASK);
    client.adminTopics.list.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
  });

  it('issues exactly one task request and one topic-list request per mount, however often it re-renders', async () => {
    const view = render(tree('t1'));
    expect(screen.getByTestId('state')).toHaveTextContent('loading');
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    expect(screen.getByTestId('task')).toHaveTextContent('Kata');
    expect(screen.getByTestId('topics')).toHaveTextContent('2');

    view.rerender(tree('t1'));
    expect(client.adminTasks.getById).toHaveBeenCalledTimes(1);
    expect(client.adminTasks.getById).toHaveBeenCalledWith('t1');
    expect(client.adminTopics.list).toHaveBeenCalledTimes(1);
  });

  it('issues one more of each per refresh() and serves the new task', async () => {
    render(tree('t1'));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));

    client.adminTasks.getById.mockResolvedValue({ ...TASK, title: 'Kihon' });
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() => expect(screen.getByTestId('task')).toHaveTextContent('Kihon'));
    expect(client.adminTasks.getById).toHaveBeenCalledTimes(2);
    expect(client.adminTopics.list).toHaveBeenCalledTimes(2);
  });

  it.each([404, 400])('reports an id that matches no task (%i) as not found, not as an error', async (status) => {
    client.adminTasks.getById.mockRejectedValue(new AdminTasksApiError('NotFound', status));
    render(tree('nope'));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('not-found'));
    expect(screen.getByTestId('task')).toHaveTextContent('none');
  });

  it('reports a failed load with the dictionary message, and a refresh clears it', async () => {
    client.adminTasks.getById.mockRejectedValueOnce(new AdminTasksApiError('GET_FAILED', 500));
    render(tree('t1'));
    await waitFor(() =>
      expect(screen.getByTestId('state')).toHaveTextContent(dictEn.admin.tasks.errors.failedLoadDetail),
    );

    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
  });

  it('keeps the task already shown when a refresh fails', async () => {
    render(tree('t1'));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));

    client.adminTopics.list.mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() =>
      expect(screen.getByTestId('state')).toHaveTextContent(dictEn.admin.tasks.errors.failedLoadDetail),
    );
    expect(screen.getByTestId('task')).toHaveTextContent('Kata');
  });

  it('throws when read outside its provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/AdminTaskProvider/);
    spy.mockRestore();
  });
});
