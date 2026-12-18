'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { ancestorsOf, childrenOf, siblingsOf } from '@web/components/admin/topics/topic-tree';

/** What the admin topics screens read: the one loaded list and the current topic's surroundings. */
export type AdminTopicContextValue = {
  /** Every topic `GET /admin/topics` returned, flat. */
  nodes: TopicNode[];
  /** `true` until the first request settles. */
  loading: boolean;
  /** The load-failure message, or `''`. */
  error: string;
  /** Re-issues the list request; resolves once it settled (it never rejects). */
  refresh: () => Promise<void>;
  /** The topic named by the provider's `topicId`, or `null`. */
  topic: TopicNode | null;
  /** Root → parent of `topic`. */
  ancestors: TopicNode[];
  /** `topic`'s direct children, in order. */
  children: TopicNode[];
  /** The topics under `topic`'s parent, in order, `topic` included. */
  siblings: TopicNode[];
};

const AdminTopicContext = createContext<AdminTopicContextValue | null>(null);

type AdminTopicProviderProps = {
  /** The current topic, when the screen has one. */
  topicId?: string | null;
  children: ReactNode;
};

/**
 * Owns the admin topic list: one `GET /admin/topics` per mount and one per
 * `refresh()`. Mount it only for a session allowed to read the list — it does
 * not check a role itself.
 */
export function AdminTopicProvider({ topicId = null, children: content }: AdminTopicProviderProps) {
  const client = useApiClient();
  const dict = useDict();
  const d = dict.admin.topics;

  const [nodes, setNodes] = useState<TopicNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const data = await client.adminTopics.list();
      setNodes(data);
    } catch {
      setError(d.errorLoading);
    } finally {
      setLoading(false);
    }
  }, [client, d]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo<AdminTopicContextValue>(() => {
    const topic = topicId ? nodes.find((n) => n.id === topicId) ?? null : null;
    return {
      nodes,
      loading,
      error,
      refresh,
      topic,
      ancestors: topic ? ancestorsOf(nodes, topic.id) : [],
      children: topic ? childrenOf(nodes, topic.id) : [],
      siblings: topic ? siblingsOf(nodes, topic.id) : [],
    };
  }, [nodes, loading, error, refresh, topicId]);

  return <AdminTopicContext.Provider value={value}>{content}</AdminTopicContext.Provider>;
}

export function useAdminTopics(): AdminTopicContextValue {
  const value = useContext(AdminTopicContext);
  if (!value) throw new Error('useAdminTopics must be used within an AdminTopicProvider');
  return value;
}
