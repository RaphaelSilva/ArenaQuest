import type { IMediaRepository, CreateMediaInput } from '@arenaquest/shared/ports';
import type { Entities } from '@arenaquest/shared/types/entities';

/** The position right after the last row of a topic (deleted and pending rows included; gaps mean nothing). */
const NEXT_POSITION_SQL = 'SELECT COALESCE(MAX(sort_order), -1) + 1 FROM media WHERE topic_node_id = ?';

type MediaRow = {
  id: string;
  topic_node_id: string;
  uploaded_by: string;
  storage_key: string;
  original_name: string;
  type: string;
  size_bytes: number;
  status: string;
  title: string | null;
  sort_order: number;
  duration_seconds: number | null;
  created_at: string;
  updated_at: string;
};

export class D1MediaRepository implements IMediaRepository {
  constructor(private readonly db: D1Database) {}

  private rowToMedia(row: MediaRow): Entities.Content.Media {
    return {
      id: row.id,
      topicNodeId: row.topic_node_id,
      url: '',
      type: row.type,
      storageKey: row.storage_key,
      sizeBytes: row.size_bytes,
      originalName: row.original_name,
      uploadedById: row.uploaded_by,
      status: row.status as Entities.Config.MediaStatus,
      title: row.title,
      sortOrder: row.sort_order,
      durationSeconds: row.duration_seconds,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  async findById(id: string): Promise<Entities.Content.Media | null> {
    const row = await this.db
      .prepare('SELECT * FROM media WHERE id = ?')
      .bind(id)
      .first<MediaRow>();

    if (!row) return null;
    return this.rowToMedia(row);
  }

  async listByTopic(
    topicNodeId: string,
    opts?: { includePending?: boolean },
  ): Promise<Entities.Content.Media[]> {
    const includePending = opts?.includePending ?? false;

    const bindings: unknown[] = [topicNodeId];
    let sql = "SELECT * FROM media WHERE topic_node_id = ? AND status != 'deleted'";

    if (!includePending) {
      sql += " AND status != 'pending'";
    }

    // Total order: two rows may share a position (concurrent uploads).
    sql += ' ORDER BY sort_order ASC, created_at ASC, id ASC';

    const { results } = await this.db.prepare(sql).bind(...bindings).all<MediaRow>();
    return results.map(row => this.rowToMedia(row));
  }

  async create(data: CreateMediaInput): Promise<Entities.Content.Media> {
    const id = data.id ?? crypto.randomUUID();

    await this.db
      .prepare(
        // Appends at the end of the topic. The MAX is not transactional across
        // requests — the same accepted trade-off as the topic tree.
        `INSERT INTO media (id, topic_node_id, uploaded_by, storage_key, original_name, type, size_bytes, status, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', (${NEXT_POSITION_SQL}))`,
      )
      .bind(
        id,
        data.topicNodeId,
        data.uploadedById,
        data.storageKey,
        data.originalName,
        data.type,
        data.sizeBytes,
        data.topicNodeId,
      )
      .run();

    const media = await this.findById(id);
    if (!media) throw new Error(`D1MediaRepository: failed to fetch media after create (id=${id})`);
    return media;
  }

  async markReady(id: string, opts?: { durationSeconds?: number }): Promise<Entities.Content.Media> {
    await this.db
      .prepare(
        "UPDATE media SET status = 'ready', duration_seconds = COALESCE(?, duration_seconds), updated_at = datetime('now') WHERE id = ?",
      )
      .bind(opts?.durationSeconds ?? null, id)
      .run();

    const media = await this.findById(id);
    if (!media) throw new Error(`D1MediaRepository: media not found (id=${id})`);
    return media;
  }

  async updateTitle(
    id: string,
    topicNodeId: string,
    title: string | null,
  ): Promise<Entities.Content.Media | null> {
    const result = await this.db
      .prepare(
        "UPDATE media SET title = ?, updated_at = datetime('now') WHERE id = ? AND topic_node_id = ? AND status != 'deleted'",
      )
      .bind(title, id, topicNodeId)
      .run();

    if ((result.meta.changes ?? 0) === 0) return null;
    return this.findById(id);
  }

  async reorder(topicNodeId: string, orderedIds: string[]): Promise<void> {
    if (orderedIds.length === 0) return;

    // One batch = one transaction: a topic is never left half-ordered.
    const statement = this.db.prepare('UPDATE media SET sort_order = ? WHERE id = ? AND topic_node_id = ?');
    await this.db.batch(orderedIds.map((id, position) => statement.bind(position, id, topicNodeId)));
  }

  async moveToTopic(
    id: string,
    fromTopicId: string,
    toTopicId: string,
  ): Promise<Entities.Content.Media | null> {
    const result = await this.db
      .prepare(
        // Appends at the end of the target topic.
        `UPDATE media SET topic_node_id = ?, sort_order = (${NEXT_POSITION_SQL}), updated_at = datetime('now')
         WHERE id = ? AND topic_node_id = ? AND status = 'ready'`,
      )
      .bind(toTopicId, toTopicId, id, fromTopicId)
      .run();

    if ((result.meta.changes ?? 0) === 0) return null;
    return this.findById(id);
  }

  async softDelete(id: string): Promise<void> {
    await this.db
      .prepare("UPDATE media SET status = 'deleted', updated_at = datetime('now') WHERE id = ?")
      .bind(id)
      .run();
  }

  async hardDelete(id: string): Promise<void> {
    await this.db.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
  }
}
