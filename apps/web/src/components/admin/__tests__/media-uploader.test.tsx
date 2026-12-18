/**
 * The shared uploader and the two targets it is configured with.
 *
 * The component is parameterised rather than forked, so this file has to prove
 * two things at once: that the *topics* lifecycle still runs exactly as it did
 * (same endpoints, same arguments), and that the event flyer runs the same
 * three steps against its own endpoints.
 *
 * The assertion that matters most in both is `sizeBytes === file.size` and the
 * `PUT` carrying that very `File`. The presign signs the declared byte count
 * into the URL as `ContentLength`, a *signed header* — a rounded number, a
 * ceiling, or bytes from a transformed blob all fail the signature.
 */

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { dictPt } from '@web/i18n';
import { DictProvider } from '@web/context/dict-context';
import { AdminEventsApiError } from '@web/lib/admin-events-api';

const mockAdminMedia = vi.hoisted(() => ({
  getPresignedUrl: vi.fn(),
  finalize: vi.fn(),
}));
const mockAdminEvents = vi.hoisted(() => ({
  presignFlyer: vi.fn(),
  finalizeFlyer: vi.fn(),
}));

const mockReadVideoDuration = vi.hoisted(() => vi.fn());
vi.mock('@web/lib/media-duration', () => ({ readVideoDuration: mockReadVideoDuration }));

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return {
    ...actual,
    useApiClient: () => ({ adminMedia: mockAdminMedia, adminEvents: mockAdminEvents }),
  };
});

import { MediaUploader } from '@web/components/admin/MediaUploader';
import type { MediaUploadTarget } from '@web/components/admin/media-upload-target';
import { useTopicMediaTarget } from '@web/components/admin/use-topic-media-target';
import { useEventFlyerTarget } from '@web/components/admin/events/use-event-flyer-target';

// ---------------------------------------------------------------------------
// A fake XHR that records exactly what was sent
// ---------------------------------------------------------------------------

let sentBodies: unknown[] = [];
const realXhr = globalThis.XMLHttpRequest;

class FakeXhr {
  status = 200;
  upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  abort() {
    this.onabort?.();
  }
  send(body: unknown) {
    sentBodies.push(body);
    // Resolve on the next tick so the component observes `uploading` first.
    setTimeout(() => this.onload?.(), 0);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  mockReadVideoDuration.mockResolvedValue(null);
  sentBodies = [];
  globalThis.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest;
});

afterEach(() => {
  globalThis.XMLHttpRequest = realXhr;
});

// ---------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------

function makeFile(bytes: number, name = 'flyer.jpg', type = 'image/jpeg'): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe('MediaUploader', () => {
  it('declares exactly file.size and PUTs that same File', async () => {
    const user = userEvent.setup();
    const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://r2.example/put', handle: 'h1' });
    const finalize = vi.fn().mockResolvedValue(undefined);
    const target: MediaUploadTarget = {
      presign,
      finalize,
      maxBytes: 5 * 1024 * 1024,
      multiple: false,
      labels: { dropzoneTitle: 'Enviar', dropzoneHint: 'dica', fileTooBig: 'grande demais' },
    };
    const onUploadComplete = vi.fn();

    render(
      <DictProvider value={dictPt}>
        <MediaUploader target={target} onUploadComplete={onUploadComplete} />
      </DictProvider>,
    );

    const file = makeFile(1234);
    await user.upload(screen.getByLabelText('Enviar'), file);

    await waitFor(() => expect(presign).toHaveBeenCalledTimes(1));
    expect(presign).toHaveBeenCalledWith({
      fileName: 'flyer.jpg',
      contentType: 'image/jpeg',
      sizeBytes: file.size,
    });
    expect(presign.mock.calls[0][0].sizeBytes).toBe(1234);

    await waitFor(() => expect(finalize).toHaveBeenCalledWith('h1'));
    // The very same object, not a re-encoded copy.
    expect(sentBodies).toEqual([file]);
    expect(onUploadComplete).toHaveBeenCalled();
  });

  it('refuses a file over the target ceiling without calling presign', async () => {
    const user = userEvent.setup();
    const presign = vi.fn();
    const target: MediaUploadTarget = {
      presign,
      finalize: vi.fn(),
      maxBytes: 1000,
      multiple: false,
      labels: { dropzoneTitle: 'Enviar', dropzoneHint: 'dica', fileTooBig: 'Passa do limite' },
    };

    render(
      <DictProvider value={dictPt}>
        <MediaUploader target={target} onUploadComplete={vi.fn()} />
      </DictProvider>,
    );

    await user.upload(screen.getByLabelText('Enviar'), makeFile(2000));

    expect(await screen.findByText('Passa do limite')).toBeInTheDocument();
    expect(presign).not.toHaveBeenCalled();
  });

  it('surfaces a finalize-time rejection as an error rather than a silent failure', async () => {
    const user = userEvent.setup();
    const target: MediaUploadTarget = {
      presign: vi.fn().mockResolvedValue({ uploadUrl: 'https://r2.example/put', handle: '' }),
      finalize: vi.fn().mockRejectedValue(new Error('Recusado pela API')),
      maxBytes: 5 * 1024 * 1024,
      multiple: false,
      labels: { dropzoneTitle: 'Enviar', dropzoneHint: 'dica', fileTooBig: 'grande demais' },
    };

    render(
      <DictProvider value={dictPt}>
        <MediaUploader target={target} onUploadComplete={vi.fn()} />
      </DictProvider>,
    );

    await user.upload(screen.getByLabelText('Enviar'), makeFile(10));
    expect(await screen.findByRole('alert')).toHaveTextContent('Recusado pela API');
  });
});

// ---------------------------------------------------------------------------
// Video duration — a best-effort hint that never gates the upload
// ---------------------------------------------------------------------------

describe('MediaUploader — several files at once', () => {
  it('parity #17 — uploads every picked file, shows each one\'s progress and cancels one without touching the other', async () => {
    const user = userEvent.setup();
    const requests: ManualXhr[] = [];
    /** An upload that stays in flight until the test completes or aborts it. */
    class ManualXhr extends FakeXhr {
      body: File | null = null;
      aborted = false;
      constructor() {
        super();
        requests.push(this);
      }
      abort() {
        this.aborted = true;
        super.abort();
      }
      send(body: unknown) {
        this.body = body as File;
      }
    }
    globalThis.XMLHttpRequest = ManualXhr as unknown as typeof XMLHttpRequest;

    const presign = vi.fn(async ({ fileName }: { fileName: string }) => ({
      uploadUrl: `https://r2.example/${fileName}`,
      handle: fileName,
    }));
    const finalize = vi.fn().mockResolvedValue(undefined);
    const onUploadComplete = vi.fn();
    const target: MediaUploadTarget = {
      presign,
      finalize,
      maxBytes: 100 * 1024 * 1024,
      multiple: true,
      labels: { dropzoneTitle: 'Enviar', dropzoneHint: 'dica', fileTooBig: 'grande demais' },
    };
    render(
      <DictProvider value={dictPt}>
        <MediaUploader target={target} onUploadComplete={onUploadComplete} />
      </DictProvider>,
    );

    const input = screen.getByLabelText('Enviar') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    await user.upload(input, [
      makeFile(2048, 'kata.mp4', 'video/mp4'),
      makeFile(1024, 'apostila.pdf', 'application/pdf'),
    ]);

    // Both files are in flight at once, each on its own row.
    await waitFor(() => expect(requests.filter((r) => r.body).length).toBe(2));
    expect(presign).toHaveBeenCalledTimes(2);
    expect(screen.getByText('kata.mp4')).toBeInTheDocument();
    expect(screen.getByText('apostila.pdf')).toBeInTheDocument();
    const cancelLabel = dictPt.admin.uploader.cancelLabel;
    expect(screen.getAllByRole('button', { name: cancelLabel })).toHaveLength(2);

    const video = requests.find((r) => r.body?.name === 'kata.mp4') as ManualXhr;
    const pdf = requests.find((r) => r.body?.name === 'apostila.pdf') as ManualXhr;

    // Progress is reported per file.
    act(() => {
      video.upload.onprogress?.({ lengthComputable: true, loaded: 40, total: 100 } as ProgressEvent);
    });
    expect(await screen.findByText('40%')).toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();

    // Cancelling the PDF aborts its request and removes its row only.
    const pdfRow = screen.getByText('apostila.pdf').closest('div.relative') as HTMLElement;
    await user.click(within(pdfRow).getByRole('button', { name: cancelLabel }));
    await waitFor(() => expect(screen.queryByText('apostila.pdf')).not.toBeInTheDocument());
    expect(pdf.aborted).toBe(true);
    expect(video.aborted).toBe(false);
    expect(screen.getByText('kata.mp4')).toBeInTheDocument();

    // The other upload still completes.
    act(() => {
      video.onload?.();
    });
    await waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
    expect(finalize).toHaveBeenCalledWith('kata.mp4');
    await waitFor(() => expect(onUploadComplete).toHaveBeenCalledTimes(1));
  });
});

describe('MediaUploader — video duration', () => {
  function renderUploader() {
    const presign = vi.fn().mockResolvedValue({ uploadUrl: 'https://r2.example/put', handle: 'h1' });
    const finalize = vi.fn().mockResolvedValue(undefined);
    const onUploadComplete = vi.fn();
    const target: MediaUploadTarget = {
      presign,
      finalize,
      maxBytes: 100 * 1024 * 1024,
      multiple: true,
      labels: { dropzoneTitle: 'Enviar', dropzoneHint: 'dica', fileTooBig: 'grande demais' },
    };
    render(
      <DictProvider value={dictPt}>
        <MediaUploader target={target} onUploadComplete={onUploadComplete} />
      </DictProvider>,
    );
    return { finalize, onUploadComplete };
  }

  it('sends the duration read from a video file with finalize', async () => {
    const user = userEvent.setup();
    mockReadVideoDuration.mockResolvedValue(754);
    const { finalize, onUploadComplete } = renderUploader();

    const file = makeFile(2048, 'aula.mp4', 'video/mp4');
    await user.upload(screen.getByLabelText('Enviar'), file);

    await waitFor(() => expect(finalize).toHaveBeenCalledWith('h1', { durationSeconds: 754 }));
    expect(mockReadVideoDuration).toHaveBeenCalledTimes(1);
    expect(mockReadVideoDuration).toHaveBeenCalledWith(file);
    // The bytes are untouched by the read.
    expect(sentBodies).toEqual([file]);
    expect(onUploadComplete).toHaveBeenCalled();
  });

  it('finalizes without a duration when the metadata cannot be read or the read times out', async () => {
    const user = userEvent.setup();
    // Unreadable and timed-out reads both surface as `null` from the helper.
    mockReadVideoDuration.mockResolvedValue(null);
    const { finalize, onUploadComplete } = renderUploader();

    await user.upload(screen.getByLabelText('Enviar'), makeFile(2048, 'aula.mp4', 'video/mp4'));

    await waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
    expect(finalize.mock.calls[0]).toEqual(['h1']);
    expect(onUploadComplete).toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('still completes the upload when the read itself throws', async () => {
    const user = userEvent.setup();
    mockReadVideoDuration.mockRejectedValue(new Error('boom'));
    const { finalize, onUploadComplete } = renderUploader();

    await user.upload(screen.getByLabelText('Enviar'), makeFile(2048, 'aula.mp4', 'video/mp4'));

    await waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
    expect(finalize.mock.calls[0]).toEqual(['h1']);
    expect(onUploadComplete).toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['a PDF', 'apostila.pdf', 'application/pdf'],
    ['an image', 'foto.png', 'image/png'],
  ])('reads and sends no duration for %s', async (_label, name, type) => {
    const user = userEvent.setup();
    mockReadVideoDuration.mockResolvedValue(754);
    const { finalize } = renderUploader();

    await user.upload(screen.getByLabelText('Enviar'), makeFile(512, name, type));

    await waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
    expect(finalize.mock.calls[0]).toEqual(['h1']);
    expect(mockReadVideoDuration).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// The two targets
// ---------------------------------------------------------------------------

function Harness({ use }: { use: () => MediaUploadTarget }) {
  const target = use();
  captured = target;
  return null;
}
let captured: MediaUploadTarget | null = null;

function renderTarget(use: () => MediaUploadTarget): MediaUploadTarget {
  render(
    <DictProvider value={dictPt}>
      <Harness use={use} />
    </DictProvider>,
  );
  return captured as MediaUploadTarget;
}

describe('useTopicMediaTarget — the topics lifecycle, unchanged', () => {
  it('parity #17 — still presigns and finalizes against the topic endpoints with the declared size', async () => {
    mockAdminMedia.getPresignedUrl.mockResolvedValue({
      uploadUrl: 'https://r2.example/topic',
      media: { id: 'media-7' },
    });
    mockAdminMedia.finalize.mockResolvedValue({});

    const target = renderTarget(() => useTopicMediaTarget('topic-42'));

    const ticket = await target.presign({
      fileName: 'aula.mp4',
      contentType: 'video/mp4',
      sizeBytes: 999,
    });
    expect(mockAdminMedia.getPresignedUrl).toHaveBeenCalledWith('topic-42', {
      fileName: 'aula.mp4',
      contentType: 'video/mp4',
      sizeBytes: 999,
    });
    expect(ticket).toEqual({ uploadUrl: 'https://r2.example/topic', handle: 'media-7' });

    await target.finalize('media-7');
    expect(mockAdminMedia.finalize).toHaveBeenCalledWith('topic-42', 'media-7');
    expect(mockAdminMedia.finalize.mock.calls[0]).toHaveLength(2);

    // The 100 MB courtesy check the inline implementation used to make.
    expect(target.maxBytes).toBe(100 * 1024 * 1024);
    expect(target.multiple).toBe(true);
    expect(target.labels.dropzoneTitle).toBe(dictPt.admin.topics.media.uploader.dropzoneTitle);
  });
});

describe('useTopicMediaTarget — video duration', () => {
  it('forwards a duration to the topic finalize call', async () => {
    mockAdminMedia.finalize.mockResolvedValue({});
    const target = renderTarget(() => useTopicMediaTarget('topic-42'));

    await target.finalize('media-7', { durationSeconds: 754 });
    expect(mockAdminMedia.finalize).toHaveBeenCalledWith('topic-42', 'media-7', {
      durationSeconds: 754,
    });
  });

  it('keeps the call unchanged when the details carry no duration', async () => {
    mockAdminMedia.finalize.mockResolvedValue({});
    const target = renderTarget(() => useTopicMediaTarget('topic-42'));

    await target.finalize('media-7', {});
    expect(mockAdminMedia.finalize.mock.calls[0]).toEqual(['topic-42', 'media-7']);
  });
});

describe('useEventFlyerTarget — the same lifecycle, event endpoints', () => {
  it('presigns and finalizes the one flyer, with the shared 5 MB image ceiling', async () => {
    mockAdminEvents.presignFlyer.mockResolvedValue({
      uploadUrl: 'https://r2.example/flyer',
      expiresInSeconds: 3600,
      maxBytes: 5 * 1024 * 1024,
      flyer: { status: 'pending', key: 'k', type: 'image/jpeg', sizeBytes: 10, name: 'f.jpg' },
    });
    mockAdminEvents.finalizeFlyer.mockResolvedValue({});

    const target = renderTarget(() => useEventFlyerTarget('event-1'));

    const ticket = await target.presign({
      fileName: 'f.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 10,
    });
    expect(mockAdminEvents.presignFlyer).toHaveBeenCalledWith('event-1', {
      fileName: 'f.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 10,
    });
    // An event owns exactly one flyer, so finalize needs no second id.
    expect(ticket.handle).toBe('');

    await target.finalize('');
    expect(mockAdminEvents.finalizeFlyer).toHaveBeenCalledWith('event-1');

    // A flyer has no duration: details handed to this target go nowhere.
    mockAdminEvents.finalizeFlyer.mockClear();
    await target.finalize('', { durationSeconds: 754 });
    expect(mockAdminEvents.finalizeFlyer.mock.calls[0]).toEqual(['event-1']);

    expect(target.maxBytes).toBe(5 * 1024 * 1024);
    // A second file would race the first for the one slot.
    expect(target.multiple).toBe(false);
  });

  it('translates the API rejections into this build language', async () => {
    const target = renderTarget(() => useEventFlyerTarget('event-1'));
    const d = dictPt.admin.events.flyer;

    mockAdminEvents.presignFlyer.mockRejectedValueOnce(
      new AdminEventsApiError(422, 'FileTooLarge', 'too big', 5 * 1024 * 1024),
    );
    await expect(
      target.presign({ fileName: 'f.jpg', contentType: 'image/jpeg', sizeBytes: 9_000_000 }),
    ).rejects.toThrow(d.errorTooLarge(5));

    mockAdminEvents.presignFlyer.mockRejectedValueOnce(
      new AdminEventsApiError(422, 'UnsupportedMediaType', 'not an image'),
    );
    await expect(
      target.presign({ fileName: 'f.pdf', contentType: 'application/pdf', sizeBytes: 10 }),
    ).rejects.toThrow(d.errorUnsupported);

    mockAdminEvents.finalizeFlyer.mockRejectedValueOnce(
      new AdminEventsApiError(422, 'NotUploaded', 'nothing there'),
    );
    await expect(target.finalize('')).rejects.toThrow(d.errorNotUploaded);
  });
});
