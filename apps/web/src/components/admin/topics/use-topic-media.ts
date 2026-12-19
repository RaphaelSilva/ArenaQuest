'use client';

import { useEffect, useState } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { Media } from '@web/lib/admin-media-api';
import type { ShowToast } from '@web/components/admin/shared/Toast';

/**
 * The selected topic's media list: loaded when the selection changes, emptied
 * when it is cleared, and reloaded on demand after an upload, a delete or a move.
 * `hasTopic` is false while the selected id is not (or no longer) in the list.
 */
export function useTopicMedia(topicId: string | null, hasTopic: boolean, showToast: ShowToast) {
  const client = useApiClient();
  const dict = useDict();
  const d = dict.admin.topics;

  const [media, setMedia] = useState<Media[]>([]);
  const [loading, setLoading] = useState(false);
  /** The last list request failed: the list shown is not this topic's. */
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!topicId || !hasTopic) {
      setMedia([]);
      setFailed(false);
      return;
    }
    setLoading(true);
    client.adminMedia.list(topicId)
      .then((items) => {
        setMedia(items);
        setFailed(false);
      })
      .catch(() => {
        setFailed(true);
        showToast(d.toast.failedLoadMedia, 'error');
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicId, client, d]);

  async function reload() {
    if (!topicId) return;
    setLoading(true);
    try {
      setMedia(await client.adminMedia.list(topicId));
      setFailed(false);
    } catch {
      showToast(d.toast.failedReloadMedia, 'error');
    } finally {
      setLoading(false);
    }
  }

  return { media, loading, failed, reload };
}
