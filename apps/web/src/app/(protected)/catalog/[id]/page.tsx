'use client';

export const runtime = 'edge';

import { useDict } from '@web/context/dict-context';
import { useTopicPage } from '@web/context/topic-page-context';
import { ContentSection } from '@web/components/catalog/ContentSection';
import { SectionEmpty } from '@web/components/catalog/SectionEmpty';
import { MediaList } from '@web/components/catalog/MediaList/MediaList';
import { isVideoMedia } from '@web/lib/media-display';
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

  const media = readyMediaOf(topic);
  // The playlist exists only with more than one video; without it the lesson
  // takes the full width.
  const hasPlaylist = media.filter(isVideoMedia).length > 1;

  // DOM order (RFC 0028 §4): player, playlist, materials, text — the stacked
  // order under 1024 px of available width. From there (RFC 0028 §6) the
  // playlist is placed in a sticky second column (340 px, 380 px on the widest
  // band) spanning the lesson's rows, and the rest flows down the first column.
  return (
    <div
      className={
        hasPlaylist
          ? 'min-w-0 min-[1304px]:grid min-[1304px]:grid-cols-[minmax(0,1fr)_340px] min-[1304px]:items-start min-[1304px]:gap-x-8 min-[1816px]:grid-cols-[minmax(0,1fr)_380px]'
          : 'min-w-0'
      }
    >
      <MediaList media={media} onVisitTopic={reportVisit} onVideoWatched={reportVideoWatched} />
      <ContentSection content={topic.content} />
    </div>
  );
}
