'use client';

import { MediaList } from '@web/components/admin/MediaList';
import { MediaUploader } from '@web/components/admin/MediaUploader';
import { useTopicMediaTarget } from '@web/components/admin/use-topic-media-target';
import { Spinner } from '@web/components/spinner';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import type { Media } from '@web/lib/admin-media-api';
import type { ShowToast } from './Toast';

type TopicMediaSectionProps = {
  topicId: string;
  media: Media[];
  loading: boolean;
  onReload: () => Promise<void>;
  showToast: ShowToast;
};

/** The media block under the detail form: uploader, then the list (or its spinner). */
export function TopicMediaSection({ topicId, media, loading, onReload, showToast }: TopicMediaSectionProps) {
  const { nodes } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;

  // The topic-media upload lifecycle, injected into the shared `MediaUploader`
  // (the component is configured per endpoint family, never forked).
  const mediaUploadTarget = useTopicMediaTarget(topicId);

  return (
    <div className="mt-12 space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">{d.media.sectionTitle}</h3>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{d.media.sectionSubtitle}</p>
      </div>

      <MediaUploader
        target={mediaUploadTarget}
        onUploadComplete={onReload}
      />

      {loading ? (
        <div className="flex justify-center py-8">
          <Spinner className="h-6 w-6 text-zinc-400" />
        </div>
      ) : (
        <MediaList
          topicId={topicId}
          media={media}
          onMediaDeleted={onReload}
          topics={nodes}
          onMediaMoved={(targetTitle) => {
            showToast(d.media.move.moved(targetTitle), 'success');
            void onReload();
          }}
        />
      )}
    </div>
  );
}
