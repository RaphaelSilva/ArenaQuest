'use client';

import { useEffect } from 'react';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { recordRecentTopic } from './recent-topics';

/**
 * Records the open topic as recently opened on this device, once it is known
 * to exist in the loaded list. Renders nothing.
 */
export function RecentTopicRecorder() {
  const { topic } = useAdminTopics();
  const topicId = topic?.id ?? null;

  useEffect(() => {
    if (topicId) recordRecentTopic(topicId);
  }, [topicId]);

  return null;
}
