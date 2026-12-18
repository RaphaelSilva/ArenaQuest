import { Suspense, type ReactNode } from 'react';
import { act, render } from '@testing-library/react';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import type { TopicNode } from '@web/lib/admin-topics-api';
import AdminTopicLayout from '../layout';

export function topic(id: string, parentId: string | null, title: string, overrides: Partial<TopicNode> = {}): TopicNode {
  return {
    id,
    parentId,
    title,
    content: '',
    status: 'draft',
    visibility: 'restricted',
    archived: false,
    order: 0,
    estimatedMinutes: 0,
    tags: [],
    prerequisiteIds: [],
    ...overrides,
  };
}

/** Programa → 9º Kyu (with a child and no content) and its sibling 8º Kyu; a second root. */
export const PROGRAMA = topic('root', null, 'Programa', { order: 0 });
export const OTHER_ROOT = topic('root2', null, 'Biblioteca', { order: 1 });
export const KYU9 = topic('kyu9', 'root', '9º Kyu', {
  order: 0,
  status: 'published',
  content: '# Olá',
  tags: [{ id: 'tag-1', name: 'Kihon', slug: 'kihon' }],
});
export const KYU8 = topic('kyu8', 'root', '8º Kyu', { order: 1 });
export const KYU9_CHILD = topic('kata', 'kyu9', 'Kata', { order: 0 });
export const NODES = [PROGRAMA, OTHER_ROOT, KYU9, KYU8, KYU9_CHILD];

/** Renders the `[id]` layout (shell included) around a tab, in Portuguese — the default language. */
export async function renderTopicRoute(id: string, children: ReactNode) {
  const params = Promise.resolve({ id });
  let utils!: ReturnType<typeof render>;
  await act(async () => {
    utils = render(
      <DictProvider value={dictPt}>
        <Suspense fallback={null}>
          <AdminTopicLayout params={params}>{children}</AdminTopicLayout>
        </Suspense>
      </DictProvider>,
    );
  });
  return utils;
}
