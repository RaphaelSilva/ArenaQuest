import type { HttpTransport } from './api-client';

export type MediaStatus = 'pending' | 'ready' | 'deleted';

export type Media = {
  id: string;
  topicNodeId: string;
  url: string;
  type: string;
  storageKey: string;
  sizeBytes: number;
  originalName: string;
  uploadedById: string;
  status: MediaStatus;
  /** Display title; `null` falls back to the file name. */
  title: string | null;
  /** Position within the topic. May repeat or leave gaps; lists arrive already ordered. */
  sortOrder: number;
  /** Length in whole seconds; `null` when unknown. */
  durationSeconds: number | null;
  createdAt: string;
  updatedAt: string;
};

export type PresignInput = {
  fileName: string;
  contentType: string;
  sizeBytes: number;
};

export type PresignResponse = {
  uploadUrl: string;
  media: Media;
};

/**
 * A non-OK answer from a media write endpoint (move, title, reorder), carrying the HTTP status and
 * the server's `error` code (`SameTopic`, `NotFound`, `MediaNotReady`, ...) and
 * its optional `detail`, so a caller can pick its message per answer.
 */
export class AdminMediaApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail?: string;

  constructor(status: number, code: string, detail?: string) {
    super(detail ?? code);
    this.name = 'AdminMediaApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

async function toApiError(res: Response): Promise<AdminMediaApiError> {
  const body = (await res.json().catch(() => ({}))) as { error?: unknown; detail?: unknown };
  return new AdminMediaApiError(
    res.status,
    typeof body.error === 'string' ? body.error : `HTTP_${res.status}`,
    typeof body.detail === 'string' ? body.detail : undefined,
  );
}

export function createAdminMediaApi(http: HttpTransport) {
  return {
    async list(topicId: string): Promise<Media[]> {
      const res = await http('GET', `/admin/topics/${topicId}/media`);
      if (!res.ok) throw new Error(`Failed to list media (${res.status})`);
      const body = (await res.json()) as { data: Media[] };
      return body.data;
    },

    async getPresignedUrl(topicId: string, data: PresignInput): Promise<PresignResponse> {
      const res = await http('POST', `/admin/topics/${topicId}/media/presign`, {
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
        throw new Error(body.detail ?? body.error ?? `Failed to get presigned URL (${res.status})`);
      }
      return res.json();
    },

    /**
     * Marks the upload ready. `durationSeconds` (a video's length, whole seconds)
     * is sent only when given; without it the request carries no body at all.
     */
    async finalize(
      topicId: string,
      mediaId: string,
      options?: { durationSeconds?: number },
    ): Promise<Media> {
      const path = `/admin/topics/${topicId}/media/${mediaId}/finalize`;
      const res =
        options?.durationSeconds === undefined
          ? await http('POST', path)
          : await http('POST', path, {
              body: JSON.stringify({ durationSeconds: options.durationSeconds }),
            });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
        throw new Error(body.detail ?? body.error ?? `Failed to finalize media (${res.status})`);
      }
      return res.json();
    },

    /** Reassigns a ready media item to `targetTopicId`; rejects with `AdminMediaApiError`. */
    async move(topicId: string, mediaId: string, targetTopicId: string): Promise<Media> {
      const res = await http('POST', `/admin/topics/${topicId}/media/${mediaId}/move`, {
        body: JSON.stringify({ targetTopicId }),
      });
      if (!res.ok) throw await toApiError(res);
      return (await res.json()) as Media;
    },

    /** Sets (trimmed, 1–120 chars) or clears (`null`) a media title; rejects with `AdminMediaApiError`. */
    async updateMedia(topicId: string, mediaId: string, data: { title: string | null }): Promise<Media> {
      const res = await http('PATCH', `/admin/topics/${topicId}/media/${mediaId}`, {
        body: JSON.stringify(data),
      });
      if (!res.ok) throw await toApiError(res);
      return (await res.json()) as Media;
    },

    /**
     * Rewrites the order of a topic's ready media. `orderedIds` must hold every
     * ready media id of the topic exactly once; a stale list rejects with an
     * `AdminMediaApiError` of status `400` (`MediaOrderStale`). Resolves to the
     * ready media in the new order.
     */
    async reorderMedia(topicId: string, orderedIds: string[]): Promise<Media[]> {
      const res = await http('POST', `/admin/topics/${topicId}/media/reorder`, {
        body: JSON.stringify({ orderedIds }),
      });
      if (!res.ok) throw await toApiError(res);
      const body = (await res.json()) as { data: Media[] };
      return body.data;
    },

    async delete(topicId: string, mediaId: string): Promise<void> {
      const res = await http('DELETE', `/admin/topics/${topicId}/media/${mediaId}`);
      if (!res.ok && res.status !== 204) {
        throw new Error(`Failed to delete media (${res.status})`);
      }
    },
  };
}

const _err = () => { throw new Error('adminMediaApi is deprecated. Use useApiClient() hook instead.'); };
export const adminMediaApi = { list: _err, getPresignedUrl: _err, finalize: _err, move: _err, updateMedia: _err, reorderMedia: _err, delete: _err };
