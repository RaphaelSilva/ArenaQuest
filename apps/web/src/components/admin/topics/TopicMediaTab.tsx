'use client';

import { MediaList } from '@web/components/admin/MediaList';
import { MediaUploader } from '@web/components/admin/MediaUploader';
import { useTopicMediaTarget } from '@web/components/admin/use-topic-media-target';
import { Button } from '@web/components/design-system';
import { Spinner } from '@web/components/spinner';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useTopicMedia } from './use-topic-media';

/**
 * The *Mídia* tab: the shared uploader and the media list, mounted as they
 * are. The list is requested when the tab mounts — never by the shell — and
 * again after an upload, a delete and a move, with the old page's messages.
 */
export function TopicMediaTab() {
  const { topic } = useAdminTopics();
  if (!topic) return null;
  return <MediaFields key={topic.id} topicId={topic.id} />;
}

function MediaFields({ topicId }: { topicId: string }) {
  const { nodes } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;
  const { toast, showToast } = useToast();
  const { media, loading, failed, reload } = useTopicMedia(topicId, true, showToast);
  const uploadTarget = useTopicMediaTarget(topicId);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6 pb-6" data-testid="topic-media">
      <p className="text-sm" style={{ color: 'var(--aq-text2)' }}>{d.media.sectionSubtitle}</p>

      <MediaUploader target={uploadTarget} onUploadComplete={reload} />

      {loading ? (
        <div className="flex justify-center py-8" role="status" aria-label={d.media.loading}>
          <Spinner className="h-6 w-6 text-zinc-400" />
        </div>
      ) : failed ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{d.toast.failedLoadMedia}</p>
          <Button type="button" variant="secondary" size="md" onClick={() => void reload()}>
            {d.media.retry}
          </Button>
        </div>
      ) : (
        <MediaList
          topicId={topicId}
          media={media}
          onMediaDeleted={reload}
          topics={nodes}
          onMediaMoved={(targetTitle) => {
            showToast(d.media.move.moved(targetTitle), 'success');
            void reload();
          }}
        />
      )}

      {toast && <Toast toast={toast} />}
    </div>
  );
}
