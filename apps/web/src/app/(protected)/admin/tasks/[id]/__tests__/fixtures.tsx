import { Suspense, type ReactNode } from 'react';
import { act, render } from '@testing-library/react';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import type { TaskDetail } from '@web/lib/admin-tasks-api';
import AdminTaskLayout from '../layout';

export function task(overrides: Partial<TaskDetail> = {}): TaskDetail {
  return {
    id: 'kata',
    title: 'Kata do mês',
    description: '# Olá',
    status: 'published',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    stages: [],
    taskTopicIds: [],
    stageTopicIds: {},
    ...overrides,
  };
}

export const KATA = task();

/** Renders the `[id]` layout (shell included) around a tab, in Portuguese — the default language. */
export async function renderTaskRoute(id: string, children: ReactNode) {
  const params = Promise.resolve({ id });
  let utils!: ReturnType<typeof render>;
  await act(async () => {
    utils = render(
      <DictProvider value={dictPt}>
        <Suspense fallback={null}>
          <AdminTaskLayout params={params}>{children}</AdminTaskLayout>
        </Suspense>
      </DictProvider>,
    );
  });
  return utils;
}
