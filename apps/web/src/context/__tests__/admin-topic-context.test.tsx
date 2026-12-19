import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { TopicNode } from '@web/lib/admin-topics-api';

const client = vi.hoisted(() => ({ adminTopics: { list: vi.fn() } }));

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  // A stable object: the provider keys its load effect on the client identity.
  return { ...actual, useApiClient: () => client };
});

import { AdminTopicProvider, useAdminTopics } from '../admin-topic-context';

function topic(id: string, parentId: string | null, order: number): TopicNode {
  return {
    id,
    parentId,
    title: id,
    content: '',
    status: 'draft',
    visibility: 'restricted',
    archived: false,
    order,
    estimatedMinutes: 0,
    tags: [],
    prerequisiteIds: [],
  };
}

const NODES = [topic('root', null, 0), topic('b', 'root', 2), topic('a', 'root', 1), topic('a1', 'a', 0)];

function Probe() {
  const latest = useAdminTopics();
  const ids = (list: TopicNode[]) => list.map((n) => n.id).join(',');
  return (
    <div>
      <button type="button" onClick={() => void latest.refresh()}>refresh</button>
      <span data-testid="state">{latest.loading ? 'loading' : latest.error || 'ready'}</span>
      <span data-testid="nodes">{ids(latest.nodes)}</span>
      <span data-testid="topic">{latest.topic?.id ?? 'none'}</span>
      <span data-testid="ancestors">{ids(latest.ancestors)}</span>
      <span data-testid="children">{ids(latest.children)}</span>
      <span data-testid="siblings">{ids(latest.siblings)}</span>
    </div>
  );
}

function renderProvider(topicId?: string) {
  return render(
    <DictProvider value={dictEn}>
      <AdminTopicProvider topicId={topicId}>
        <Probe />
      </AdminTopicProvider>
    </DictProvider>,
  );
}

describe('AdminTopicProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.adminTopics.list.mockResolvedValue(NODES);
  });

  it('issues exactly one list request per mount, however often it re-renders', async () => {
    const view = renderProvider();
    expect(screen.getByTestId('state')).toHaveTextContent('loading');
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    expect(screen.getByTestId('nodes')).toHaveTextContent('root,b,a,a1');

    view.rerender(
      <DictProvider value={dictEn}>
        <AdminTopicProvider topicId="a">
          <Probe />
        </AdminTopicProvider>
      </DictProvider>,
    );
    expect(screen.getByTestId('topic')).toHaveTextContent('a');
    expect(client.adminTopics.list).toHaveBeenCalledTimes(1);
  });

  it('issues one more request per refresh() and serves the new list', async () => {
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));

    client.adminTopics.list.mockResolvedValue([topic('root', null, 0)]);
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() => expect(screen.getByTestId('nodes')).toHaveTextContent(/^root$/));
    expect(client.adminTopics.list).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() => expect(client.adminTopics.list).toHaveBeenCalledTimes(3));
  });

  it('derives the current topic, its ancestors, children and siblings from the id', async () => {
    renderProvider('a');
    await waitFor(() => expect(screen.getByTestId('topic')).toHaveTextContent('a'));
    expect(screen.getByTestId('ancestors')).toHaveTextContent(/^root$/);
    expect(screen.getByTestId('children')).toHaveTextContent(/^a1$/);
    expect(screen.getByTestId('siblings')).toHaveTextContent(/^a,b$/);
  });

  it('has no current topic without an id or for an unknown one', async () => {
    renderProvider('nope');
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    expect(screen.getByTestId('topic')).toHaveTextContent('none');
    expect(screen.getByTestId('siblings')).toBeEmptyDOMElement();
  });

  it('reports a failed load with the dictionary message, and a refresh clears it', async () => {
    client.adminTopics.list.mockRejectedValueOnce(new Error('boom'));
    renderProvider();
    await waitFor(() =>
      expect(screen.getByTestId('state')).toHaveTextContent(dictEn.admin.topics.errorLoading),
    );

    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    expect(client.adminTopics.list).toHaveBeenCalledTimes(2);
  });

  it('throws when read outside its provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/AdminTopicProvider/);
    spy.mockRestore();
  });
});
