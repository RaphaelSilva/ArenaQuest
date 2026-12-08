import React, { Suspense } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Media } from '@web/lib/topics-api';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';

// Resolve the code-split stages through React.lazy so the real stages render in jsdom.
vi.mock('next/dynamic', () => ({
  default: (loader: () => Promise<{ default: React.ComponentType<Record<string, unknown>> }>) => {
    const Lazy = React.lazy(loader);
    return function DynamicStage(props: Record<string, unknown>) {
      return (
        <Suspense fallback={null}>
          <Lazy {...props} />
        </Suspense>
      );
    };
  },
}));

import { MediaList } from '../MediaList';

const TOPIC_ID = 'topic-1';
const copy = dictPt.catalog.lessonMedia;

const makeMedia = (overrides: Partial<Media>): Media =>
  ({
    id: 'video-1',
    topicNodeId: TOPIC_ID,
    url: 'https://example.com/lesson.mp4',
    storageKey: 'topics/topic-1/lesson.mp4',
    originalName: 'lesson.mp4',
    type: 'video/mp4',
    sizeBytes: 1024,
    status: 'ready',
    title: null,
    sortOrder: 0,
    durationSeconds: null,
    uploadedBy: 'creator-1',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  }) as Media;

const video = (n: number, originalName: string, createdAt: string) =>
  makeMedia({ id: `video-${n}`, url: `https://example.com/v${n}.mp4`, originalName, createdAt });

// Oldest first — the order the API returns. The names sort differently on purpose.
const FOUR_VIDEOS = [
  video(1, 'zz_first-steps.mp4', '2026-10-01T00:00:00.000Z'),
  video(2, 'kihon_basics.mp4', '2026-10-02T00:00:00.000Z'),
  video(3, 'advanced-kata.mp4', '2026-10-03T00:00:00.000Z'),
  video(4, 'closing.mp4', '2026-10-04T00:00:00.000Z'),
];
const FOUR_TITLES = ['zz first steps', 'kihon basics', 'advanced kata', 'closing'];

const PDF = makeMedia({
  id: 'pdf-1',
  url: 'https://example.com/handout.pdf',
  originalName: 'class_handout-2026.pdf',
  type: 'application/pdf',
});

function setPlayback(el: HTMLVideoElement, currentTime: number, duration: number) {
  Object.defineProperty(el, 'duration', { configurable: true, value: duration });
  Object.defineProperty(el, 'currentTime', { configurable: true, writable: true, value: currentTime });
}

function renderList(props: React.ComponentProps<typeof MediaList>) {
  return render(
    <DictProvider value={dictPt}>
      <MediaList {...props} />
    </DictProvider>,
  );
}

async function player(container: HTMLElement): Promise<HTMLVideoElement> {
  await waitFor(() => expect(container.querySelector('video')).toBeInTheDocument());
  return container.querySelector('video') as HTMLVideoElement;
}

const rowButton = (n: number, title: string) =>
  screen.getByRole('button', { name: copy.playVideo(n, title) });

describe('MediaList — video playlist', () => {
  const markVideoWatched = vi.fn<(topicId: string, mediaId: string) => Promise<void>>();
  const onVideoWatched = (mediaId: string) => {
    void markVideoWatched(TOPIC_ID, mediaId).catch(() => {});
  };

  beforeEach(() => {
    markVideoWatched.mockReset();
    markVideoWatched.mockResolvedValue(undefined);
  });

  it('mounts exactly one video element for four videos and lists four rows in the given order', async () => {
    const { container } = renderList({ media: FOUR_VIDEOS });
    const el = await player(container);

    expect(container.querySelectorAll('video')).toHaveLength(1);
    // First video selected on load, and nothing autoplays.
    expect(el).toHaveAttribute('src', 'https://example.com/v1.mp4');
    expect(el).not.toHaveAttribute('autoplay');

    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(
      FOUR_TITLES.map((title, i) => copy.playVideo(i + 1, title)),
    );
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(within(rows[0]).getByText(copy.nowPlaying)).toBeInTheDocument();
    expect(screen.getAllByText(copy.nowPlaying)).toHaveLength(1);
    expect(screen.getByText(copy.playlistTitle)).toBeInTheDocument();
  });

  it('does not re-sort the media it receives', async () => {
    // Newest first on purpose: the component must keep whatever order it is given.
    const reversed = [...FOUR_VIDEOS].reverse();
    const { container } = renderList({ media: reversed });
    const el = await player(container);

    expect(el).toHaveAttribute('src', 'https://example.com/v4.mp4');
    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(
      [...FOUR_TITLES].reverse().map((title, i) => copy.playVideo(i + 1, title)),
    );
  });

  it('swaps the source of the same player when a row is chosen, without autoplay', async () => {
    const { container } = renderList({ media: FOUR_VIDEOS });
    const el = await player(container);

    fireEvent.click(rowButton(3, 'advanced kata'));

    expect(container.querySelectorAll('video')).toHaveLength(1);
    // Same element: the source was swapped, the player was not remounted.
    expect(container.querySelector('video')).toBe(el);
    expect(el).toHaveAttribute('src', 'https://example.com/v3.mp4');
    expect(el).not.toHaveAttribute('autoplay');
    expect(rowButton(3, 'advanced kata')).toHaveAttribute('aria-current', 'true');
    expect(rowButton(1, 'zz first steps')).not.toHaveAttribute('aria-current');
    expect(screen.getAllByText(copy.nowPlaying)).toHaveLength(1);
  });

  it('reports watched once per media id across selections and replays', async () => {
    const { container } = renderList({ media: FOUR_VIDEOS, onVideoWatched });
    const el = await player(container);

    // Watch every video in turn.
    setPlayback(el, 91, 100);
    fireEvent.timeUpdate(el);
    fireEvent.ended(el);
    FOUR_TITLES.slice(1).forEach((title, i) => {
      fireEvent.click(rowButton(i + 2, title));
      fireEvent.ended(el);
    });

    // Come back to the first one and replay it; replay the last one too.
    fireEvent.click(rowButton(1, 'zz first steps'));
    setPlayback(el, 95, 100);
    fireEvent.timeUpdate(el);
    fireEvent.ended(el);
    fireEvent.click(rowButton(4, 'closing'));
    fireEvent.ended(el);

    expect(markVideoWatched.mock.calls).toEqual([
      [TOPIC_ID, 'video-1'],
      [TOPIC_ID, 'video-2'],
      [TOPIC_ID, 'video-3'],
      [TOPIC_ID, 'video-4'],
    ]);
  });

  it('renders the player and no list for a single video', async () => {
    const { container } = renderList({ media: [makeMedia({})], onVideoWatched });
    const el = await player(container);

    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(copy.playlistTitle)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.nowPlaying)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.materialsTitle)).not.toBeInTheDocument();
    // The title is shown without its extension.
    expect(screen.getByText('lesson')).toBeInTheDocument();
    expect(screen.queryByText('lesson.mp4')).not.toBeInTheDocument();

    setPlayback(el, 91, 100);
    fireEvent.timeUpdate(el);
    setPlayback(el, 99, 100);
    fireEvent.timeUpdate(el);
    fireEvent.ended(el);

    expect(markVideoWatched).toHaveBeenCalledTimes(1);
    expect(markVideoWatched).toHaveBeenCalledWith(TOPIC_ID, 'video-1');
  });

  it('keeps the player rendered and shows no error when markVideoWatched rejects', async () => {
    markVideoWatched.mockRejectedValue(new Error('500'));
    const { container } = renderList({ media: [makeMedia({})], onVideoWatched });
    const el = await player(container);

    setPlayback(el, 95, 100);
    fireEvent.timeUpdate(el);
    await Promise.resolve();

    expect(markVideoWatched).toHaveBeenCalledTimes(1);
    expect(container.querySelector('video')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reports the visit on the first interaction only, and no watched without a handler', async () => {
    const onVisitTopic = vi.fn();
    const { container } = renderList({ media: FOUR_VIDEOS, onVisitTopic });
    const el = await player(container);

    // Loading the page is not an interaction.
    expect(onVisitTopic).not.toHaveBeenCalled();

    fireEvent.click(rowButton(2, 'kihon basics'));
    expect(onVisitTopic).toHaveBeenCalledTimes(1);

    fireEvent.play(el);
    setPlayback(el, 50, 100);
    fireEvent.timeUpdate(el);
    fireEvent.click(rowButton(3, 'advanced kata'));
    expect(() => fireEvent.ended(el)).not.toThrow();

    expect(onVisitTopic).toHaveBeenCalledTimes(1);
    expect(markVideoWatched).not.toHaveBeenCalled();
  });

  it('reports the visit when the player is the first thing touched', async () => {
    const onVisitTopic = vi.fn();
    const { container } = renderList({ media: [makeMedia({})], onVisitTopic });

    fireEvent.play(await player(container));

    expect(onVisitTopic).toHaveBeenCalledTimes(1);
  });
});

describe('MediaList — stored title, order and duration', () => {
  // Sort orders, names and dates all disagree with the array order on purpose:
  // the array order (the API's) is the only one that counts.
  const STAFF_VIDEOS = [
    makeMedia({
      id: 'video-a',
      url: 'https://example.com/a.mp4',
      originalName: 'zz_raw-upload.mp4',
      title: 'Warm-up',
      sortOrder: 2,
      durationSeconds: 754,
      createdAt: '2026-10-04T00:00:00.000Z',
    }),
    makeMedia({
      id: 'video-b',
      url: 'https://example.com/b.mp4',
      originalName: 'kihon_basics.mp4',
      title: null,
      sortOrder: 0,
      durationSeconds: null,
      createdAt: '2026-10-01T00:00:00.000Z',
    }),
    makeMedia({
      id: 'video-c',
      url: 'https://example.com/c.mp4',
      originalName: 'aa_long-class.mp4',
      title: '   ',
      sortOrder: 1,
      durationSeconds: 3723,
      createdAt: '2026-10-02T00:00:00.000Z',
    }),
  ];

  it('shows the stored title, falls back to the file-name title, and keeps the order received', async () => {
    const { container } = renderList({ media: STAFF_VIDEOS });
    const el = await player(container);

    expect(el).toHaveAttribute('src', 'https://example.com/a.mp4');
    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      copy.playVideoWithDuration(1, 'Warm-up', '12:34'),
      copy.playVideo(2, 'kihon basics'),
      copy.playVideoWithDuration(3, 'aa long class', '1:02:03'),
    ]);
    // The caption under the player reads the same title as its row.
    expect(screen.getAllByText('Warm-up')).toHaveLength(2);
    expect(screen.queryByText('zz raw upload')).not.toBeInTheDocument();
  });

  it('shows a duration on the rows that have one and nothing on the row that has none', async () => {
    const { container } = renderList({ media: STAFF_VIDEOS });
    const el = await player(container);

    const rows = within(screen.getByRole('list')).getAllByRole('button');
    const trailing = rows.map((r) => r.querySelector('[data-slot="row-trailing"]'));
    expect(trailing[0]).toHaveTextContent('12:34');
    expect(trailing[1]).toBeEmptyDOMElement();
    expect(trailing[2]).toHaveTextContent('1:02:03');
    expect(screen.queryByText('0:00')).not.toBeInTheDocument();

    // A video with no duration is still selectable and plays in the same player.
    fireEvent.click(rows[1]);
    expect(el).toHaveAttribute('src', 'https://example.com/b.mp4');
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
  });

  it('titles a material with its stored title, falling back to the file name', () => {
    renderList({
      media: [
        makeMedia({ ...PDF, id: 'pdf-titled', title: 'Class handout' }),
        makeMedia({ ...PDF, id: 'pdf-untitled', originalName: 'reading_list.pdf', title: null }),
      ],
    });

    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(within(rows[0]).getByText('Class handout')).toBeInTheDocument();
    expect(within(rows[1]).getByText('reading list')).toBeInTheDocument();
    expect(screen.queryByText('class handout 2026')).not.toBeInTheDocument();
  });
});

describe('MediaList — materials', () => {
  it('renders the materials list and no player for a topic with only a PDF', async () => {
    const onVisitTopic = vi.fn();
    const { container } = renderList({ media: [PDF], onVisitTopic });

    expect(screen.getByRole('heading', { name: copy.materialsTitle })).toBeInTheDocument();
    expect(container.querySelector('video')).not.toBeInTheDocument();
    expect(screen.queryByText(copy.playlistTitle)).not.toBeInTheDocument();

    // The row is a keyboard-reachable button titled without extension, `_` or `-`.
    const row = screen.getByRole('button', { name: /class handout 2026/ });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(onVisitTopic).not.toHaveBeenCalled();

    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(onVisitTopic).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByText(dictPt.catalog.mediaViewer.download)).toBeInTheDocument(),
    );

    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(dictPt.catalog.mediaViewer.download)).not.toBeInTheDocument();
  });

  it('renders the player first, then the playlist, then the materials', async () => {
    const { container } = renderList({ media: [PDF, ...FOUR_VIDEOS] });
    const el = await player(container);

    const playlist = screen.getByText(copy.playlistTitle);
    const materials = screen.getByText(copy.materialsTitle);
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(follows(el, playlist)).toBe(true);
    expect(follows(playlist, materials)).toBe(true);
    // Videos only in the playlist; the PDF only in the materials.
    expect(within(screen.getAllByRole('list')[0]).getAllByRole('button')).toHaveLength(4);
  });

  it('renders nothing when there is no media', () => {
    const { container } = renderList({ media: [] });
    expect(container).toBeEmptyDOMElement();
  });
});
