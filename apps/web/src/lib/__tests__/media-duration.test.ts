import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { readVideoDuration, toDurationSeconds } from '../media-duration';

/**
 * jsdom has no media pipeline: a `<video>` never fires `loadedmetadata`, and
 * `URL.createObjectURL` does not exist. Both are stubbed, and the element's
 * events are fired by hand.
 */

type FakeVideo = {
  preload: string;
  muted: boolean;
  src: string;
  duration: number;
  onloadedmetadata: (() => void) | null;
  onerror: (() => void) | null;
  removeAttribute: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
};

let videos: FakeVideo[] = [];
let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;
let createElement: MockInstance<typeof document.createElement>;
const realCreate = (URL as { createObjectURL?: unknown }).createObjectURL;
const realRevoke = (URL as { revokeObjectURL?: unknown }).revokeObjectURL;

function makeFile(type: string, name = 'aula.mp4'): File {
  return new File([new Uint8Array(16)], name, { type });
}

beforeEach(() => {
  videos = [];
  createObjectURL = vi.fn(() => 'blob:fake-url');
  revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });

  const original = document.createElement.bind(document);
  createElement = vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'video') return original(tag);
    const video: FakeVideo = {
      preload: '',
      muted: false,
      src: '',
      duration: Number.NaN,
      onloadedmetadata: null,
      onerror: null,
      removeAttribute: vi.fn(),
      load: vi.fn(),
    };
    videos.push(video);
    return video as unknown as HTMLElement;
  }) as typeof document.createElement);
});

afterEach(() => {
  vi.useRealTimers();
  createElement.mockRestore();
  Object.assign(URL, { createObjectURL: realCreate, revokeObjectURL: realRevoke });
});

describe('toDurationSeconds', () => {
  it('rounds to whole seconds', () => {
    expect(toDurationSeconds(754.4)).toBe(754);
    expect(toDurationSeconds(754.5)).toBe(755);
    expect(toDurationSeconds(0.6)).toBe(1);
  });

  it('keeps the bounds the API accepts', () => {
    expect(toDurationSeconds(1)).toBe(1);
    expect(toDurationSeconds(86_400)).toBe(86_400);
  });

  it('rejects what the API would refuse', () => {
    expect(toDurationSeconds(0)).toBeNull();
    expect(toDurationSeconds(0.4)).toBeNull();
    expect(toDurationSeconds(-3)).toBeNull();
    expect(toDurationSeconds(86_400.6)).toBeNull();
    expect(toDurationSeconds(Number.NaN)).toBeNull();
    expect(toDurationSeconds(Number.POSITIVE_INFINITY)).toBeNull();
    expect(toDurationSeconds(undefined)).toBeNull();
  });
});

describe('readVideoDuration', () => {
  it('resolves the rounded duration once the metadata loads, and releases the URL', async () => {
    const file = makeFile('video/mp4');
    const pending = readVideoDuration(file);

    expect(createObjectURL).toHaveBeenCalledWith(file);
    expect(videos).toHaveLength(1);
    expect(videos[0].preload).toBe('metadata');
    expect(videos[0].src).toBe('blob:fake-url');

    videos[0].duration = 123.6;
    videos[0].onloadedmetadata?.();

    await expect(pending).resolves.toBe(124);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-url');
    expect(videos[0].removeAttribute).toHaveBeenCalledWith('src');
  });

  it('resolves null for a non-finite or out-of-range duration', async () => {
    for (const duration of [Number.POSITIVE_INFINITY, Number.NaN, 0, 90_000]) {
      const pending = readVideoDuration(makeFile('video/mp4'));
      const video = videos[videos.length - 1];
      video.duration = duration;
      video.onloadedmetadata?.();
      await expect(pending).resolves.toBeNull();
    }
    expect(revokeObjectURL).toHaveBeenCalledTimes(4);
  });

  it('resolves null when the element reports an error, and releases the URL', async () => {
    const pending = readVideoDuration(makeFile('video/mp4'));
    videos[0].onerror?.();

    await expect(pending).resolves.toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-url');
  });

  it('resolves null on timeout, releases the URL and ignores a late event', async () => {
    vi.useFakeTimers();
    const pending = readVideoDuration(makeFile('video/mp4'), { timeoutMs: 500 });

    vi.advanceTimersByTime(499);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    await expect(pending).resolves.toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    // Handlers are detached, so a late metadata event cannot fire twice.
    expect(videos[0].onloadedmetadata).toBeNull();
  });

  it('resolves null, and still releases the URL, when the element cannot be created', async () => {
    createElement.mockImplementation(() => {
      throw new Error('no DOM for you');
    });

    await expect(readVideoDuration(makeFile('video/mp4'))).resolves.toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-url');
  });

  it('resolves null when creating the object URL throws', async () => {
    createObjectURL.mockImplementation(() => {
      throw new Error('quota');
    });

    await expect(readVideoDuration(makeFile('video/mp4'))).resolves.toBeNull();
    expect(videos).toHaveLength(0);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it.each([
    ['application/pdf', 'apostila.pdf'],
    ['image/png', 'foto.png'],
    ['', 'sem-tipo'],
  ])('never touches the DOM for a %s file', async (type, name) => {
    await expect(readVideoDuration(makeFile(type, name))).resolves.toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(createElement).not.toHaveBeenCalledWith('video');
  });

  it('resolves null where object URLs are unavailable', async () => {
    Object.assign(URL, { createObjectURL: undefined });

    await expect(readVideoDuration(makeFile('video/mp4'))).resolves.toBeNull();
    expect(createElement).not.toHaveBeenCalledWith('video');
  });
});
