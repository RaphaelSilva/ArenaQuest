'use client';

export const runtime = 'edge';

import { useDict } from '@web/context/dict-context';
import { useTopicPage } from '@web/context/topic-page-context';
import { ContentSection } from '@web/components/catalog/ContentSection';
import { SectionEmpty } from '@web/components/catalog/SectionEmpty';
import { MediaList } from '@web/components/catalog/MediaList/MediaList';
import { SubtopicGrid } from '@web/components/catalog/SubtopicGrid';
import { defaultTopicTab, hasLessonContent, readyMediaOf } from '@web/components/catalog/TopicTabs';

/**
 * `/catalog/[id]` — the topic's first tab, rendered in place with no redirect:
 * *Lesson* (player, playlist, materials and text, each omitted when empty), or the *Subtopics* grid
 * on a container topic, which has no *Lesson* tab.
 */
export default function CatalogTopicPage() {
  const dict = useDict();
  const { topic, reportVisit, reportVideoWatched } = useTopicPage();

  if (defaultTopicTab(topic) === 'subtopics') {
    return <SubtopicGrid />;
  }

  // A leaf with neither text nor media: one empty state, once.
  if (!hasLessonContent(topic)) {
    return <SectionEmpty title={dict.catalog.topicTabs.emptyLesson} />;
  }

  return (
    <>
      {/* Order (RFC 0028 §4): player, playlist, materials, text. */}
      <MediaList
        media={readyMediaOf(topic)}
        onVisitTopic={reportVisit}
        onVideoWatched={reportVideoWatched}
      />
      <ContentSection content={topic.content} />
    </>
  );
}
