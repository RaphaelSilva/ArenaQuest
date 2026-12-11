'use client';

import React, { useRef } from 'react';
import type { Media } from '@web/lib/topics-api';
import { isVideoMedia } from '@web/lib/media-display';
import { VideoPlaylist } from './VideoPlaylist';
import { MaterialsList } from './MaterialsList';

type MediaListProps = {
  /** Ready media in the order the API returns them — rendered as received. */
  media: Media[];
  onVisitTopic?: () => void;
  /** Called once per video per page view when it is watched (90 % or `ended`). */
  onVideoWatched?: (mediaId: string) => void;
};

/**
 * The media of the *Lesson* tab (RFC 0028 §4): one player with its playlist
 * for the videos, then the *Materials* list for everything else. Each part is
 * omitted when it has nothing to show. The order is the API's — nothing is
 * re-sorted in the browser.
 */
export function MediaList({ media, onVisitTopic, onVideoWatched }: MediaListProps) {
  // The visit is reported on the first interaction with the player or a row,
  // once per page view — not on every `timeupdate` of the player.
  const visitedRef = useRef(false);

  if (!media || media.length === 0) {
    return null;
  }

  const videos = media.filter(isVideoMedia);
  const materials = media.filter((m) => !isVideoMedia(m));

  const handleInteraction = () => {
    if (visitedRef.current) return;
    visitedRef.current = true;
    onVisitTopic?.();
  };

  return (
    <>
      <VideoPlaylist
        videos={videos}
        onInteraction={handleInteraction}
        onVideoWatched={onVideoWatched}
      />
      <MaterialsList materials={materials} onInteraction={handleInteraction} />
    </>
  );
}
