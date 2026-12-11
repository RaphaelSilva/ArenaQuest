'use client';

import React, { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Media } from '@web/lib/topics-api';
import { formatMediaDuration, mediaDisplayTitle } from '@web/lib/media-display';
import { useDict } from '@web/context/dict-context';

// Code-split the player; it only ever renders in the browser.
const VideoStage = dynamic(() => import('./VideoStage'), { ssr: false });

type VideoPlaylistProps = {
  /** The topic's ready videos, already in the order they must be listed. */
  videos: Media[];
  /** Called on an interaction with the player or a row. */
  onInteraction?: () => void;
  /** Called once per video per page view when it is watched (90 % or `ended`). */
  onVideoWatched?: (mediaId: string) => void;
};

/**
 * One player for all of a topic's videos (RFC 0028 §4). A single `<video>`
 * element is mounted whatever the number of videos: choosing a row swaps its
 * source. The first video is selected on load and nothing ever autoplays. The
 * list is not rendered for a single video.
 */
export function VideoPlaylist({ videos, onInteraction, onVideoWatched }: VideoPlaylistProps) {
  const dict = useDict();
  const copy = dict.catalog.lessonMedia;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // `VideoStage` resets its own guard on every new source; this set keeps the
  // report to once per media id for the whole page view, across selections.
  const watchedIdsRef = useRef<Set<string>>(new Set());

  if (videos.length === 0) return null;

  // Falls back to the first video when nothing was chosen yet, or when the
  // chosen one is no longer in the list.
  const current = videos.find((v) => v.id === selectedId) ?? videos[0];
  const currentTitle = mediaDisplayTitle(current);

  const handleWatched = (mediaId: string) => {
    if (watchedIdsRef.current.has(mediaId)) return;
    watchedIdsRef.current.add(mediaId);
    onVideoWatched?.(mediaId);
  };

  const selectVideo = (mediaId: string) => {
    onInteraction?.();
    setSelectedId(mediaId);
  };

  const hasList = videos.length > 1;

  // Layout (RFC 0028 §6). With a list, the section dissolves (`contents`) on a
  // wide page so the player and the list become two items of the lesson grid
  // the page defines: the player in the lesson column, the list as a sticky
  // column beside it. Below that width they stack: player, then list.
  return (
    <section
      className={hasList ? 'mb-8 min-[1180px]:contents' : 'mb-8'}
      aria-label={copy.playerLabel}
    >
      <div className={hasList ? 'min-w-0 min-[1180px]:col-start-1 min-[1180px]:mb-8' : 'min-w-0'}>
        {/* 16:9, and never taller than about 70 % of the viewport: the width
            is capped at the one that yields that height. */}
        <div className="mx-auto w-full max-w-[calc(70dvh*16/9)]">
          <VideoStage
            url={current.url}
            onInteraction={onInteraction}
            onWatched={() => handleWatched(current.id)}
          />
          <p
            className="mt-3 break-words text-[15px] font-bold"
            style={{
              fontFamily: 'var(--font-space-grotesk), sans-serif',
              color: 'var(--aq-text)',
            }}
          >
            {currentTitle}
          </p>
        </div>
      </div>

      {hasList && (
        <div className="mt-5 min-w-0 min-[1180px]:sticky min-[1180px]:top-14 min-[1180px]:col-start-2 min-[1180px]:row-span-3 min-[1180px]:row-start-1 min-[1180px]:mt-0 min-[1180px]:mb-8 min-[1180px]:self-start">
          <h2
            className="mb-3 text-[13px] font-semibold uppercase tracking-widest"
            style={{ color: 'var(--aq-text2)' }}
          >
            {copy.playlistTitle}
          </h2>
          <ol
            className="flex flex-col overflow-hidden rounded-[10px] border min-[1180px]:max-h-[calc(100dvh-12rem)] min-[1180px]:overflow-y-auto"
            style={{ borderColor: 'var(--aq-border)', background: 'var(--aq-bg2)' }}
          >
            {videos.map((video, index) => {
              const isCurrent = video.id === current.id;
              const title = mediaDisplayTitle(video);
              // `null` when the duration is unknown: the row then shows nothing in its place.
              const duration = formatMediaDuration(video.durationSeconds);
              return (
                <li
                  key={video.id}
                  className={index > 0 ? 'border-t' : undefined}
                  style={{ borderColor: 'var(--aq-border)' }}
                >
                  <button
                    type="button"
                    onClick={() => selectVideo(video.id)}
                    aria-current={isCurrent ? 'true' : undefined}
                    aria-label={
                      duration
                        ? copy.playVideoWithDuration(index + 1, title, duration)
                        : copy.playVideo(index + 1, title)
                    }
                    className="flex min-h-[44px] w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-[var(--aq-bg3)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--aq-accent)]"
                    style={{ background: isCurrent ? 'var(--aq-bg3)' : undefined }}
                  >
                    <span
                      aria-hidden
                      className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[6px] text-[12px] font-bold"
                      style={{
                        background: isCurrent ? 'var(--aq-accent)' : 'var(--aq-bg4)',
                        color: isCurrent ? 'var(--aq-bg)' : 'var(--aq-text2)',
                      }}
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className="block truncate text-[14px] font-semibold"
                        style={{ color: 'var(--aq-text)' }}
                      >
                        {title}
                      </span>
                      {isCurrent && (
                        <span
                          className="block text-[12px]"
                          style={{ color: 'var(--aq-text2)' }}
                        >
                          {copy.nowPlaying}
                        </span>
                      )}
                    </span>
                    {/* Trailing slot: the duration, when known; the RFC 0023 acknowledgment mark goes here too. */}
                    <span data-slot="row-trailing" aria-hidden className="flex-shrink-0">
                      {duration && (
                        <span
                          data-slot="duration"
                          className="text-[12px] tabular-nums"
                          style={{ color: 'var(--aq-text2)' }}
                        >
                          {duration}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
