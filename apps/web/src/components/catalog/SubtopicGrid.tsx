'use client';

import { useTopicPage } from '@web/context/topic-page-context';
import { SubtopicCard } from './SubtopicCard';

/**
 * The *Subtopics* tab: the topic's subtopic cards with each one's progress
 * status. Renders nothing without subtopics — the tab does not exist then, so
 * there is no empty state.
 */
export function SubtopicGrid() {
  const { topicId, topic, allTopics, progressMap } = useTopicPage();

  if (topic.children.length === 0) return null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-[1304px]:grid-cols-3 min-[1816px]:grid-cols-4">
      {topic.children.map((child, i) => (
        <SubtopicCard
          key={child.id}
          topicId={topicId}
          subtopic={child}
          index={i}
          status={progressMap.get(child.id) ?? 'not_started'}
          hasChildren={allTopics.some((t) => t.parentId === child.id)}
        />
      ))}
    </div>
  );
}
