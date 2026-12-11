import { z } from 'zod';
import type { ITopicNodeRepository, IMediaRepository, IStorageAdapter } from '@arenaquest/shared/ports';
import { Entities } from '@arenaquest/shared/types/entities';
import type { ControllerResult } from '@api/core/result';
import {
  ALLOWED_MEDIA_TYPES,
  MEDIA_SIZE_LIMIT_BYTES,
} from '@arenaquest/shared/domain/media/limits';
import { sanitizeFileName } from '@arenaquest/shared/utils/sanitize-file-name';


// ---------------------------------------------------------------------------
// Validation constants
// ---------------------------------------------------------------------------
//
// The allowed types and their ceilings live in `@arenaquest/shared/domain/media`
// — the single source of truth this file used to hold as a literal. The values
// are unchanged; `ALLOWED_MEDIA_TYPES` is a readonly tuple, so `z.enum` still
// narrows `contentType` to the same five literals and the route contract is
// byte-identical.

export const PresignSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.enum(ALLOWED_MEDIA_TYPES),
  sizeBytes: z.number().int().positive(),
});

/** Longest media title, counted after trimming (RFC 0028 §7). */
export const MEDIA_TITLE_MAX_LENGTH = 120;
/** Upper bound of a media duration: 24 hours, in seconds. */
export const MEDIA_DURATION_MAX_SECONDS = 86_400;
/** Upper bound of one reorder request; far above any real topic, it only caps the batch. */
export const MEDIA_REORDER_MAX_IDS = 500;

/** `{ title }` — trimmed, 1–120 characters, or `null` to clear it. Strict: an unknown key is rejected. */
export const UpdateMediaSchema = z
  .object({
    title: z.string().trim().min(1).max(MEDIA_TITLE_MAX_LENGTH).nullable(),
  })
  .strict();

/** `{ orderedIds }` — every ready media id of the topic, exactly once. Strict. */
export const ReorderMediaSchema = z
  .object({
    orderedIds: z.array(z.string().uuid()).max(MEDIA_REORDER_MAX_IDS),
  })
  .strict();

/** Optional finalize body. `durationSeconds` is a display hint read in the uploader's browser. Strict. */
export const FinalizeUploadSchema = z
  .object({
    durationSeconds: z.number().int().min(1).max(MEDIA_DURATION_MAX_SECONDS).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Moved to `@arenaquest/shared/utils/sanitize-file-name` (RFC 0020 §2); re-exported for existing importers. */
export { sanitizeFileName };

// ---------------------------------------------------------------------------
// Result payload types
// ---------------------------------------------------------------------------

export type PresignResult = { uploadUrl: string; media: Entities.Content.Media };

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

export class AdminMediaController {
  constructor(
    private readonly topics: ITopicNodeRepository,
    private readonly media: IMediaRepository,
    private readonly storage: IStorageAdapter,
  ) {}

  async listMedia(topicId: string): Promise<ControllerResult<Entities.Content.Media[]>> {
    const topic = await this.topics.findById(topicId);
    if (!topic) return { ok: false, status: 404, error: 'NotFound', meta: { detail: 'topic not found' } };

    const mediaItems = await this.media.listByTopic(topicId, { includePending: true });

    const mediaWithUrls = await Promise.all(mediaItems.map(m => this.withDownloadUrl(m)));

    return { ok: true, data: mediaWithUrls };
  }

  async presignUpload(
    topicId: string,
    body: z.infer<typeof PresignSchema>,
    userId: string,
  ): Promise<ControllerResult<PresignResult>> {
    const topic = await this.topics.findById(topicId);
    if (!topic) return { ok: false, status: 404, error: 'NotFound', meta: { detail: 'topic not found' } };

    const { fileName, contentType, sizeBytes } = body;
    const maxBytes = MEDIA_SIZE_LIMIT_BYTES[contentType];
    if (sizeBytes > maxBytes) {
      return {
        ok: false,
        status: 422,
        error: 'FileTooLarge',
        meta: { detail: `${contentType} files must be ≤ ${maxBytes / (1024 * 1024)} MB`, maxBytes },
      };
    }

    const mediaId = crypto.randomUUID();
    const safeName = sanitizeFileName(fileName);
    const storageKey = `topics/${topicId}/${mediaId}-${safeName}`;

    const uploadUrl = await this.storage.getPresignedUploadUrl(storageKey, {
      expiresInSeconds: 3600,
      contentType,
      maxSizeBytes: sizeBytes,
    });

    const record = await this.media.create({
      id: mediaId,
      topicNodeId: topicId,
      storageKey,
      sizeBytes,
      originalName: fileName,
      type: contentType,
      uploadedById: userId,
    });

    return { ok: true, data: { uploadUrl, media: record } };
  }

  async finalizeUpload(
    topicId: string,
    mediaId: string,
    body: z.infer<typeof FinalizeUploadSchema> = {},
  ): Promise<ControllerResult<Entities.Content.Media>> {
    const record = await this.media.findById(mediaId);
    if (!record || record.topicNodeId !== topicId) {
      return { ok: false, status: 404, error: 'NotFound' };
    }

    if (record.status === Entities.Config.MediaStatus.READY) {
      return { ok: true, data: record };
    }

    const exists = await this.storage.objectExists(record.storageKey);
    if (!exists) {
      return {
        ok: false,
        status: 422,
        error: 'NotUploaded',
        meta: { detail: 'object not found in storage; complete the upload first' },
      };
    }

    const updated =
      body.durationSeconds === undefined
        ? await this.media.markReady(mediaId)
        : await this.media.markReady(mediaId, { durationSeconds: body.durationSeconds });
    return { ok: true, data: updated };
  }

  /** Sets or clears the title of a media item that is on `topicId`. */
  async updateMedia(
    topicId: string,
    mediaId: string,
    body: z.infer<typeof UpdateMediaSchema>,
  ): Promise<ControllerResult<Entities.Content.Media>> {
    const updated = await this.media.updateTitle(mediaId, topicId, body.title);
    if (!updated) return { ok: false, status: 404, error: 'NotFound' };

    return { ok: true, data: await this.withDownloadUrl(updated) };
  }

  /**
   * Reorders a topic's READY media. `orderedIds` must be exactly the topic's
   * current ready media, each id once: a missing, duplicated or foreign id is a
   * stale list and is rejected before any write, so the caller reloads rather
   * than silently dropping a file uploaded meanwhile.
   */
  async reorderMedia(
    topicId: string,
    body: z.infer<typeof ReorderMediaSchema>,
  ): Promise<ControllerResult<Entities.Content.Media[]>> {
    const topic = await this.topics.findById(topicId);
    if (!topic) return { ok: false, status: 404, error: 'NotFound', meta: { detail: 'topic not found' } };

    const { orderedIds } = body;
    const current = await this.media.listByTopic(topicId);
    const currentIds = new Set(current.map(m => m.id));
    const requested = new Set(orderedIds);
    const sameSet =
      requested.size === orderedIds.length &&
      requested.size === currentIds.size &&
      orderedIds.every(id => currentIds.has(id));
    if (!sameSet) {
      return {
        ok: false,
        status: 400,
        error: 'MediaOrderStale',
        meta: { detail: "orderedIds must list every ready media of the topic exactly once; reload the list and retry" },
      };
    }

    await this.media.reorder(topicId, orderedIds);

    const reordered = await this.media.listByTopic(topicId);
    return { ok: true, data: await Promise.all(reordered.map(m => this.withDownloadUrl(m))) };
  }

  /** READY rows get a fresh signed `url`; any other row is returned as is. */
  private async withDownloadUrl(media: Entities.Content.Media): Promise<Entities.Content.Media> {
    if (media.status !== Entities.Config.MediaStatus.READY) return media;
    return { ...media, url: await this.storage.getPresignedDownloadUrl(media.storageKey, { expiresInSeconds: 3600 }) };
  }

  async deleteMedia(topicId: string, mediaId: string): Promise<ControllerResult<null>> {
    const record = await this.media.findById(mediaId);
    if (!record || record.topicNodeId !== topicId) {
      return { ok: false, status: 404, error: 'NotFound' };
    }

    // DB update before storage to prevent orphan files or broken references.
    await this.media.softDelete(mediaId);
    await this.storage.deleteObject(record.storageKey).catch(() => {});

    return { ok: true, data: null };
  }

  /**
   * Logical transfer of a READY media item to another topic: only the row's
   * topic changes. The storage object is neither copied nor renamed — its key
   * keeps the original topic id, and ownership is resolved from the database.
   */
  async moveMedia(
    topicId: string,
    mediaId: string,
    targetTopicId: string,
  ): Promise<ControllerResult<Entities.Content.Media>> {
    if (targetTopicId === topicId) {
      return { ok: false, status: 400, error: 'SameTopic', meta: { detail: 'target topic equals the current topic' } };
    }

    const record = await this.media.findById(mediaId);
    const notReady = this.moveRejection(record, topicId);
    if (notReady) return notReady;

    // Any existing topic is a valid target, archived included — the same rule
    // `presignUpload` applies to its own topic.
    const target = await this.topics.findById(targetTopicId);
    if (!target) return { ok: false, status: 404, error: 'NotFound', meta: { detail: 'target topic not found' } };

    const moved = await this.media.moveToTopic(mediaId, topicId, targetTopicId);
    if (!moved) {
      // The conditional write lost a race (deleted, moved, or no longer ready).
      const current = await this.media.findById(mediaId);
      return this.moveRejection(current, topicId) ?? { ok: false, status: 404, error: 'NotFound' };
    }

    const url = await this.storage.getPresignedDownloadUrl(moved.storageKey, { expiresInSeconds: 3600 });
    return { ok: true, data: { ...moved, url } };
  }

  /** The 404/409 answer for a media row that cannot be moved from `topicId`, or `null` when it can. */
  private moveRejection(
    record: Entities.Content.Media | null,
    topicId: string,
  ): ControllerResult<never> | null {
    if (!record || record.topicNodeId !== topicId || record.status === Entities.Config.MediaStatus.DELETED) {
      return { ok: false, status: 404, error: 'NotFound' };
    }
    if (record.status !== Entities.Config.MediaStatus.READY) {
      return { ok: false, status: 409, error: 'MediaNotReady', meta: { detail: 'only ready media can be moved' } };
    }
    return null;
  }
}
