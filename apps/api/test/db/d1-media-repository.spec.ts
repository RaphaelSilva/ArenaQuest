import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { D1MediaRepository } from '@api/adapters/db/d1-media-repository';
import { Entities } from '@arenaquest/shared/types/entities';
import { applyMigrations, parseStatements } from '../helpers/apply-migrations';
import migration0033 from '../../migrations/0033_media_title_order_duration.sql?raw';


describe('D1MediaRepository', () => {
  let repo: D1MediaRepository;
  let topicNodeId: string;
  let uploadedById: string;

  beforeAll(async () => {
    await applyMigrations(env.DB);
    repo = new D1MediaRepository(env.DB);

    // Seed a user and topic node to satisfy FK constraints
    uploadedById = crypto.randomUUID();
    await env.DB
      .prepare("INSERT INTO users (id, name, email, password_hash) VALUES (?, 'Uploader', 'uploader@test.com', 'hash')")
      .bind(uploadedById)
      .run();

    topicNodeId = crypto.randomUUID();
    await env.DB
      .prepare("INSERT INTO topic_nodes (id, title) VALUES (?, 'Test Topic')")
      .bind(topicNodeId)
      .run();
  });

  const makeInput = (overrides?: Partial<{ storageKey: string; originalName: string; type: string; sizeBytes: number }>) => ({
    topicNodeId,
    uploadedById,
    storageKey: overrides?.storageKey ?? 'uploads/test.mp4',
    originalName: overrides?.originalName ?? 'test.mp4',
    type: overrides?.type ?? 'video/mp4',
    sizeBytes: overrides?.sizeBytes ?? 1024,
  });

  it('create always inserts with status = pending', async () => {
    const m = await repo.create(makeInput());

    expect(m.id).toBeTypeOf('string');
    expect(m.status).toBe(Entities.Config.MediaStatus.PENDING);
    expect(m.topicNodeId).toBe(topicNodeId);
    expect(m.uploadedById).toBe(uploadedById);
    expect(m.storageKey).toBe('uploads/test.mp4');
    expect(m.sizeBytes).toBe(1024);
  });

  it('findById returns null for unknown id', async () => {
    expect(await repo.findById('00000000-0000-0000-0000-000000000000')).toBeNull();
  });

  it('markReady transitions PENDING → READY', async () => {
    const m = await repo.create(makeInput({ storageKey: 'uploads/ready.mp4' }));
    expect(m.status).toBe(Entities.Config.MediaStatus.PENDING);

    const ready = await repo.markReady(m.id);
    expect(ready.status).toBe(Entities.Config.MediaStatus.READY);

    const fetched = await repo.findById(m.id);
    expect(fetched!.status).toBe(Entities.Config.MediaStatus.READY);
  });

  it('listByTopic excludes PENDING and DELETED rows by default', async () => {
    const pending = await repo.create(makeInput({ storageKey: 'uploads/pending.mp4' }));
    const ready = await repo.create(makeInput({ storageKey: 'uploads/ready2.mp4' }));
    await repo.markReady(ready.id);
    const toDelete = await repo.create(makeInput({ storageKey: 'uploads/deleted.mp4' }));
    await repo.markReady(toDelete.id);
    await repo.softDelete(toDelete.id);

    const list = await repo.listByTopic(topicNodeId);
    const ids = list.map(m => m.id);

    expect(ids).not.toContain(pending.id);
    expect(ids).not.toContain(toDelete.id);
    expect(ids).toContain(ready.id);
    expect(list.every(m => m.status === Entities.Config.MediaStatus.READY)).toBe(true);
  });

  it('listByTopic with includePending=true returns PENDING and READY but not DELETED', async () => {
    const pending = await repo.create(makeInput({ storageKey: 'uploads/pending2.mp4' }));
    const ready = await repo.create(makeInput({ storageKey: 'uploads/ready3.mp4' }));
    await repo.markReady(ready.id);
    const deleted = await repo.create(makeInput({ storageKey: 'uploads/deleted2.mp4' }));
    await repo.softDelete(deleted.id);

    const list = await repo.listByTopic(topicNodeId, { includePending: true });
    const ids = list.map(m => m.id);

    expect(ids).toContain(pending.id);
    expect(ids).toContain(ready.id);
    expect(ids).not.toContain(deleted.id);
  });

  it('softDelete hides row from listByTopic but keeps it in the database', async () => {
    const m = await repo.create(makeInput({ storageKey: 'uploads/soft.mp4' }));
    await repo.markReady(m.id);
    await repo.softDelete(m.id);

    const list = await repo.listByTopic(topicNodeId);
    expect(list.map(r => r.id)).not.toContain(m.id);

    const fetched = await repo.findById(m.id);
    expect(fetched).not.toBeNull();
    expect(fetched!.status).toBe(Entities.Config.MediaStatus.DELETED);
  });

  it('hardDelete removes the row entirely', async () => {
    const m = await repo.create(makeInput({ storageKey: 'uploads/hard.mp4' }));
    await repo.hardDelete(m.id);

    expect(await repo.findById(m.id)).toBeNull();
  });

  describe('moveToTopic', () => {
    let targetTopicId: string;

    beforeAll(async () => {
      targetTopicId = crypto.randomUUID();
      await env.DB
        .prepare("INSERT INTO topic_nodes (id, title) VALUES (?, 'Target Topic')")
        .bind(targetTopicId)
        .run();
    });

    /** Backdates a row so an `updated_at` bump is observable within one second. */
    const backdate = (id: string) =>
      env.DB
        .prepare("UPDATE media SET created_at = '2020-01-01 00:00:00', updated_at = '2020-01-01 00:00:00' WHERE id = ?")
        .bind(id)
        .run();

    it('moves a READY row, keeping storage_key and created_at and advancing updated_at', async () => {
      const m = await repo.create(makeInput({ storageKey: 'topics/src/move-ready.mp4' }));
      await repo.markReady(m.id);
      await backdate(m.id);
      const before = (await repo.findById(m.id))!;

      const moved = await repo.moveToTopic(m.id, topicNodeId, targetTopicId);

      expect(moved).not.toBeNull();
      expect(moved!.topicNodeId).toBe(targetTopicId);
      expect(moved!.status).toBe(Entities.Config.MediaStatus.READY);
      expect(moved!.storageKey).toBe(before.storageKey);
      expect(moved!.createdAt.getTime()).toBe(before.createdAt.getTime());
      expect(moved!.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());

      expect((await repo.listByTopic(targetTopicId)).map(r => r.id)).toContain(m.id);
      expect((await repo.listByTopic(topicNodeId)).map(r => r.id)).not.toContain(m.id);
    });

    it('leaves a PENDING row untouched and returns null', async () => {
      const m = await repo.create(makeInput({ storageKey: 'topics/src/move-pending.mp4' }));

      expect(await repo.moveToTopic(m.id, topicNodeId, targetTopicId)).toBeNull();
      expect((await repo.findById(m.id))!.topicNodeId).toBe(topicNodeId);
    });

    it('leaves a DELETED row untouched and returns null', async () => {
      const m = await repo.create(makeInput({ storageKey: 'topics/src/move-deleted.mp4' }));
      await repo.markReady(m.id);
      await repo.softDelete(m.id);

      expect(await repo.moveToTopic(m.id, topicNodeId, targetTopicId)).toBeNull();
      const fetched = (await repo.findById(m.id))!;
      expect(fetched.topicNodeId).toBe(topicNodeId);
      expect(fetched.status).toBe(Entities.Config.MediaStatus.DELETED);
    });

    it('leaves a row that is not on the given source topic untouched and returns null', async () => {
      const m = await repo.create(makeInput({ storageKey: 'topics/src/move-wrong-source.mp4' }));
      await repo.markReady(m.id);

      expect(await repo.moveToTopic(m.id, targetTopicId, targetTopicId)).toBeNull();
      expect((await repo.findById(m.id))!.topicNodeId).toBe(topicNodeId);
    });

    it('returns null for an unknown id', async () => {
      expect(await repo.moveToTopic('00000000-0000-0000-0000-000000000000', topicNodeId, targetTopicId)).toBeNull();
    });
  });
  // ── RFC 0028 §7: title, position and duration ─────────────────────────────

  describe('title, order and duration', () => {
    let seq = 0;

    async function newTopic(title = 'Order Topic'): Promise<string> {
      const id = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO topic_nodes (id, title) VALUES (?, ?)').bind(id, title).run();
      return id;
    }

    /** Creates a READY row on `topic`. */
    async function readyOn(topic: string) {
      const m = await repo.create({ ...makeInput({ storageKey: `topics/order/${++seq}.mp4` }), topicNodeId: topic });
      return repo.markReady(m.id);
    }

    const ids = async (topic: string, opts?: { includePending?: boolean }) =>
      (await repo.listByTopic(topic, opts)).map(m => m.id);

    it('a new row has no title, no duration and is appended at the end of its topic', async () => {
      const topic = await newTopic();
      const first = await repo.create({ ...makeInput({ storageKey: 'topics/order/first.mp4' }), topicNodeId: topic });
      const second = await repo.create({ ...makeInput({ storageKey: 'topics/order/second.mp4' }), topicNodeId: topic });
      const third = await repo.create({ ...makeInput({ storageKey: 'topics/order/third.mp4' }), topicNodeId: topic });

      expect(first.title).toBeNull();
      expect(first.durationSeconds).toBeNull();
      expect([first.sortOrder, second.sortOrder, third.sortOrder]).toEqual([0, 1, 2]);
      expect(await ids(topic, { includePending: true })).toEqual([first.id, second.id, third.id]);
    });

    it('positions are per topic', async () => {
      const a = await newTopic();
      const b = await newTopic();
      await readyOn(a);
      await readyOn(a);
      const onB = await readyOn(b);
      expect(onB.sortOrder).toBe(0);
    });

    it('listByTopic orders by position, then creation time, then id', async () => {
      const topic = await newTopic();
      const rows = [await readyOn(topic), await readyOn(topic), await readyOn(topic), await readyOn(topic)];
      const [w, x, y, z] = rows.map(r => r.id);
      const set = (id: string, sortOrder: number, createdAt: string) =>
        env.DB.prepare('UPDATE media SET sort_order = ?, created_at = ? WHERE id = ?').bind(sortOrder, createdAt, id).run();

      // z first by position; w before the y/x pair by creation time; y/x share
      // position and creation time, so the id decides.
      await set(z, 0, '2024-01-01 00:00:00');
      await set(w, 5, '2024-01-01 00:00:00');
      await set(x, 5, '2024-01-02 00:00:00');
      await set(y, 5, '2024-01-02 00:00:00');

      expect(await ids(topic)).toEqual([z, w, ...[x, y].sort()]);
    });

    it('reorder writes positions 0..n-1 and the next listing reflects it', async () => {
      const topic = await newTopic();
      const a = await readyOn(topic);
      const b = await readyOn(topic);
      const c = await readyOn(topic);

      await repo.reorder(topic, [c.id, a.id, b.id]);

      const list = await repo.listByTopic(topic);
      expect(list.map(m => m.id)).toEqual([c.id, a.id, b.id]);
      expect(list.map(m => m.sortOrder)).toEqual([0, 1, 2]);
    });

    it('reorder never touches a row of another topic and clears shared positions', async () => {
      const topic = await newTopic();
      const other = await newTopic();
      const a = await readyOn(topic);
      const b = await readyOn(topic);
      const foreign = await readyOn(other);
      await env.DB.prepare('UPDATE media SET sort_order = 7 WHERE id IN (?, ?, ?)').bind(a.id, b.id, foreign.id).run();

      await repo.reorder(topic, [b.id, foreign.id, a.id]);

      expect((await repo.findById(foreign.id))!.sortOrder).toBe(7);
      expect(await ids(topic)).toEqual([b.id, a.id]);
      await repo.reorder(topic, []);
      expect(await ids(topic)).toEqual([b.id, a.id]);
    });

    it('a new upload appears last after a reorder', async () => {
      const topic = await newTopic();
      const a = await readyOn(topic);
      const b = await readyOn(topic);
      await repo.reorder(topic, [b.id, a.id]);

      const c = await readyOn(topic);

      expect(c.sortOrder).toBe(2);
      expect(await ids(topic)).toEqual([b.id, a.id, c.id]);
    });

    it('moveToTopic appends at the end of the target topic', async () => {
      const source = await newTopic('Source');
      const target = await newTopic('Target');
      const moving = await readyOn(source); // position 0 on the source
      const t1 = await readyOn(target);
      const t2 = await readyOn(target);

      const moved = await repo.moveToTopic(moving.id, source, target);

      expect(moved!.sortOrder).toBe(2);
      expect(await ids(target)).toEqual([t1.id, t2.id, moving.id]);
    });

    it('moveToTopic into an empty topic lands at position 0', async () => {
      const source = await newTopic('Source');
      const target = await newTopic('Empty Target');
      await readyOn(source);
      const moving = await readyOn(source); // position 1 on the source

      const moved = await repo.moveToTopic(moving.id, source, target);

      expect(moved!.sortOrder).toBe(0);
    });

    it('updateTitle sets and clears the title, scoped to the topic', async () => {
      const topic = await newTopic();
      const other = await newTopic();
      const m = await readyOn(topic);

      const titled = await repo.updateTitle(m.id, topic, 'Opening kata');
      expect(titled!.title).toBe('Opening kata');
      expect((await repo.findById(m.id))!.title).toBe('Opening kata');

      expect(await repo.updateTitle(m.id, other, 'Wrong topic')).toBeNull();
      expect((await repo.findById(m.id))!.title).toBe('Opening kata');

      const cleared = await repo.updateTitle(m.id, topic, null);
      expect(cleared!.title).toBeNull();
    });

    it('updateTitle returns null for an unknown or deleted row', async () => {
      const topic = await newTopic();
      const m = await readyOn(topic);
      await repo.softDelete(m.id);

      expect(await repo.updateTitle(m.id, topic, 'Gone')).toBeNull();
      expect((await repo.findById(m.id))!.title).toBeNull();
      expect(await repo.updateTitle('00000000-0000-0000-0000-000000000000', topic, 'None')).toBeNull();
    });

    it('markReady stores a given duration and leaves it null when omitted', async () => {
      const topic = await newTopic();
      const withDuration = await repo.create({ ...makeInput({ storageKey: 'topics/order/d1.mp4' }), topicNodeId: topic });
      const without = await repo.create({ ...makeInput({ storageKey: 'topics/order/d2.mp4' }), topicNodeId: topic });

      expect((await repo.markReady(withDuration.id, { durationSeconds: 312 })).durationSeconds).toBe(312);
      expect((await repo.markReady(without.id)).durationSeconds).toBeNull();
      // A later markReady without a duration does not erase a stored one.
      expect((await repo.markReady(withDuration.id)).durationSeconds).toBe(312);
    });

    it('the 0033 backfill gives each topic consecutive positions in created_at, then id order', async () => {
      const topicA = await newTopic('Backfill A');
      const topicB = await newTopic('Backfill B');
      const insert = (id: string, topic: string, createdAt: string) =>
        env.DB
          .prepare(
            "INSERT INTO media (id, topic_node_id, uploaded_by, storage_key, original_name, type, size_bytes, status, sort_order, created_at) VALUES (?, ?, ?, ?, 'f.mp4', 'video/mp4', 1, 'ready', 0, ?)",
          )
          .bind(id, topic, uploadedById, `topics/backfill/${id}`, createdAt)
          .run();

      // As before the migration: every row at position 0.
      await insert('bf-a-newest', topicA, '2024-03-01 00:00:00');
      await insert('bf-a-tie-2', topicA, '2024-02-01 00:00:00');
      await insert('bf-a-oldest', topicA, '2024-01-01 00:00:00');
      await insert('bf-a-tie-1', topicA, '2024-02-01 00:00:00');
      await insert('bf-b-second', topicB, '2024-01-02 00:00:00');
      await insert('bf-b-first', topicB, '2024-01-01 00:00:00');

      const backfill = parseStatements(migration0033).find(sql => sql.startsWith('UPDATE media SET sort_order'));
      expect(backfill).toBeDefined();
      await env.DB.prepare(backfill!).run();

      const listA = await repo.listByTopic(topicA);
      expect(listA.map(m => m.id)).toEqual(['bf-a-oldest', 'bf-a-tie-1', 'bf-a-tie-2', 'bf-a-newest']);
      expect(listA.map(m => m.sortOrder)).toEqual([0, 1, 2, 3]);

      const listB = await repo.listByTopic(topicB);
      expect(listB.map(m => m.id)).toEqual(['bf-b-first', 'bf-b-second']);
      expect(listB.map(m => m.sortOrder)).toEqual([0, 1]);
    });
  });
});
