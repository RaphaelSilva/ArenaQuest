import type { Entities } from '../types/entities';

export interface CreateMediaInput {
  /** If omitted, the repository generates a UUID. Pass an explicit id when the caller needs it before insert (e.g. to build the storage key). */
  id?: string;
  topicNodeId: string;
  storageKey: string;
  sizeBytes: number;
  originalName: string;
  type: string;
  uploadedById: string;
}

export interface IMediaRepository {
  findById(id: string): Promise<Entities.Content.Media | null>;
  /**
   * List READY rows for a topic node, ordered by position, then creation time,
   * then id (a total order even when two rows share a position).
   * Pass `{ includePending: true }` to also include PENDING rows.
   * DELETED rows are always excluded.
   */
  listByTopic(topicNodeId: string, opts?: { includePending?: boolean }): Promise<Entities.Content.Media[]>;
  /**
   * Always inserts with status = 'pending', appended at the end of its topic
   * (`sortOrder` = the topic's highest position + 1). Two concurrent creates may
   * share a position; the listing's tie-breakers keep the order total.
   */
  create(data: CreateMediaInput): Promise<Entities.Content.Media>;
  /**
   * Transitions a PENDING row to READY. `durationSeconds`, when given, is stored
   * as is; when omitted the stored value is left untouched.
   */
  markReady(id: string, opts?: { durationSeconds?: number }): Promise<Entities.Content.Media>;
  /**
   * Sets (or, with `null`, clears) the title of a non-deleted row, conditional
   * on the row being on `topicNodeId`. Returns the updated row, or `null` when
   * no such row exists on that topic.
   */
  updateTitle(id: string, topicNodeId: string, title: string | null): Promise<Entities.Content.Media | null>;
  /**
   * Writes positions `0..n-1` to the given ids, in the given order, atomically:
   * either every position is written or none is. Ids that are not on
   * `topicNodeId` are left untouched. The caller is responsible for passing the
   * complete, duplicate-free list it wants ordered.
   */
  reorder(topicNodeId: string, orderedIds: string[]): Promise<void>;
  /**
   * Reassigns a READY row from `fromTopicId` to `toTopicId` — a logical move:
   * `topic_node_id` and `updated_at` change and the row is appended at the end
   * of the target topic; `storage_key` and `created_at` are kept. Conditional on
   * the row still being READY and still on `fromTopicId`, in one statement, so a
   * concurrent delete or a second move is never overwritten. Returns the updated
   * row, or `null` when nothing changed.
   */
  moveToTopic(id: string, fromTopicId: string, toTopicId: string): Promise<Entities.Content.Media | null>;
  /** Status → 'deleted'; row is retained in the database. */
  softDelete(id: string): Promise<void>;
  /** Removes the row from the database entirely. */
  hardDelete(id: string): Promise<void>;
}
