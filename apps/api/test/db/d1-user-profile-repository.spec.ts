import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { D1UserProfileRepository } from '@api/adapters/db/d1-user-profile-repository';
import { applyMigrations } from '../helpers/apply-migrations';

/**
 * Migration 0035 and its adapter (RFC 0031 §4). Three invariants are pinned
 * here because nothing above the adapter can guarantee them: a read never
 * inserts, only the fields present are written, and a mark never outlives its
 * number.
 */

const SYSTEM_ACTOR_ID = 'system:payment-gateway';

async function insertUser(id: string, opts: { name?: string; passwordHash?: string } = {}): Promise<void> {
  await env.DB
    .prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)')
    .bind(id, opts.name ?? 'Student', `u-${id}@example.com`, opts.passwordHash ?? 'hash')
    .run();
}

async function storedRow(userId: string): Promise<Record<string, unknown> | null> {
  return env.DB.prepare('SELECT * FROM user_profiles WHERE user_id = ?').bind(userId).first();
}

async function rowCount(): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_profiles').first<{ n: number }>();
  return row?.n ?? 0;
}

describe('D1UserProfileRepository', () => {
  let repo: D1UserProfileRepository;
  let userId: string;

  beforeAll(async () => {
    await applyMigrations(env.DB);
    // Foreign keys are off by default in the Miniflare D1; the cascade test
    // below would pass vacuously without this.
    await env.DB.exec('PRAGMA foreign_keys = ON');
    repo = new D1UserProfileRepository(env.DB);
  });

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM user_profiles').run();
    userId = crypto.randomUUID();
    await insertUser(userId, { name: 'Ana' });
  });

  describe('migration 0035', () => {
    it('gives a bare row the documented defaults', async () => {
      await env.DB.prepare('INSERT INTO user_profiles (user_id) VALUES (?)').bind(userId).run();
      const row = await storedRow(userId);
      expect(row).toMatchObject({
        user_id: userId,
        phone: null,
        phone_whatsapp: 0,
        phone_telegram: 0,
        bio: '',
        avatar_key: null,
        avatar_type: null,
        avatar_size_bytes: null,
        avatar_pending_key: null,
        avatar_pending_type: null,
        avatar_pending_at: null,
      });
      expect(row?.updated_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });

    it('refuses a mark that is not 0 or 1', async () => {
      await expect(
        env.DB.prepare('INSERT INTO user_profiles (user_id, phone_whatsapp) VALUES (?, 2)').bind(userId).run(),
      ).rejects.toThrow();
      await expect(
        env.DB.prepare('INSERT INTO user_profiles (user_id, phone_telegram) VALUES (?, -1)').bind(userId).run(),
      ).rejects.toThrow();
    });

    it('holds one row per user and follows the user on delete', async () => {
      await env.DB.prepare('INSERT INTO user_profiles (user_id) VALUES (?)').bind(userId).run();
      await expect(
        env.DB.prepare('INSERT INTO user_profiles (user_id) VALUES (?)').bind(userId).run(),
      ).rejects.toThrow();

      await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
      expect(await storedRow(userId)).toBeNull();
    });
  });

  describe('get', () => {
    it('reads a user with no row as the empty profile, and inserts nothing', async () => {
      const record = await repo.get(userId);
      expect(record).toEqual({
        profile: {
          userId,
          phone: null,
          phoneWhatsapp: false,
          phoneTelegram: false,
          bio: '',
          avatar: null,
          updatedAt: null,
        },
        name: 'Ana',
        email: `u-${userId}@example.com`,
        hasPassword: true,
        pendingAvatar: null,
      });
      expect(await rowCount()).toBe(0);
    });

    it('reports hasPassword false for an empty password hash', async () => {
      const googleOnly = crypto.randomUUID();
      await insertUser(googleOnly, { passwordHash: '' });
      expect((await repo.get(googleOnly))?.hasPassword).toBe(false);
    });

    it('returns null for an unknown user and for the system actor', async () => {
      expect(await repo.get('no-such-user')).toBeNull();
      expect(await repo.get(SYSTEM_ACTOR_ID)).toBeNull();
    });

    it('maps the avatar columns when a photo is stored', async () => {
      await env.DB
        .prepare(
          `INSERT INTO user_profiles (user_id, avatar_key, avatar_type, avatar_size_bytes) VALUES (?, ?, ?, ?)`,
        )
        .bind(userId, 'avatars/x', 'image/png', 1234)
        .run();
      expect((await repo.get(userId))?.profile.avatar).toEqual({ key: 'avatars/x', type: 'image/png', sizeBytes: 1234 });
    });
  });

  describe('upsert', () => {
    it('creates the row on the first write', async () => {
      await repo.upsert(userId, { bio: 'hello' });
      expect(await storedRow(userId)).toMatchObject({ phone: null, phone_whatsapp: 0, phone_telegram: 0, bio: 'hello' });
      expect(await rowCount()).toBe(1);
    });

    it('writes only the fields present', async () => {
      await repo.upsert(userId, { phone: '5511987654321', phoneWhatsapp: true, bio: 'first' });

      await repo.upsert(userId, { bio: 'second' });
      expect(await storedRow(userId)).toMatchObject({ phone: '5511987654321', phone_whatsapp: 1, phone_telegram: 0, bio: 'second' });

      await repo.upsert(userId, { phoneTelegram: true });
      expect(await storedRow(userId)).toMatchObject({ phone: '5511987654321', phone_whatsapp: 1, phone_telegram: 1, bio: 'second' });

      await repo.upsert(userId, { phone: '5511912345678' });
      expect(await storedRow(userId)).toMatchObject({ phone: '5511912345678', phone_whatsapp: 1, phone_telegram: 1, bio: 'second' });
    });

    it('lets a number hold both marks, one or none', async () => {
      await repo.upsert(userId, { phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true });
      expect(await storedRow(userId)).toMatchObject({ phone_whatsapp: 1, phone_telegram: 1 });

      await repo.upsert(userId, { phoneWhatsapp: false });
      expect(await storedRow(userId)).toMatchObject({ phone_whatsapp: 0, phone_telegram: 1 });

      await repo.upsert(userId, { phoneTelegram: false });
      expect(await storedRow(userId)).toMatchObject({ phone: '5511987654321', phone_whatsapp: 0, phone_telegram: 0 });
    });

    it('clearing the phone stores both marks as 0, whatever else the write carries', async () => {
      await repo.upsert(userId, { phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true, bio: 'kept' });

      await repo.upsert(userId, { phone: null, phoneWhatsapp: true, phoneTelegram: true });
      expect(await storedRow(userId)).toMatchObject({ phone: null, phone_whatsapp: 0, phone_telegram: 0, bio: 'kept' });
    });

    it('clearing the phone alone also zeroes marks it did not mention', async () => {
      await repo.upsert(userId, { phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true });
      await repo.upsert(userId, { phone: null });
      expect(await storedRow(userId)).toMatchObject({ phone: null, phone_whatsapp: 0, phone_telegram: 0 });
    });

    it('never stores a mark without a number', async () => {
      // First write, no phone: the insert path.
      await repo.upsert(userId, { phoneWhatsapp: true });
      expect(await storedRow(userId)).toMatchObject({ phone: null, phone_whatsapp: 0 });

      // Existing row, still no phone: the update path.
      await repo.upsert(userId, { phoneTelegram: true });
      expect(await storedRow(userId)).toMatchObject({ phone: null, phone_whatsapp: 0, phone_telegram: 0 });
    });

    it('bumps updated_at on a write and returns it on the next read', async () => {
      await env.DB
        .prepare(`INSERT INTO user_profiles (user_id, updated_at) VALUES (?, '2020-01-01 00:00:00')`)
        .bind(userId)
        .run();
      await repo.upsert(userId, { bio: 'x' });
      const record = await repo.get(userId);
      expect(record?.profile.updatedAt).not.toBe('2020-01-01 00:00:00');
      expect(record?.profile.updatedAt).toBe((await storedRow(userId))?.updated_at);
    });

    it('writes nothing for an unknown user or the system actor', async () => {
      await repo.upsert('no-such-user', { bio: 'x' });
      await repo.upsert(SYSTEM_ACTOR_ID, { bio: 'x' });
      expect(await rowCount()).toBe(0);
    });

    it('does not touch another user\'s row', async () => {
      const other = crypto.randomUUID();
      await insertUser(other);
      await repo.upsert(other, { phone: '5511900000000', phoneWhatsapp: true, bio: 'other' });
      await repo.upsert(userId, { phone: null, bio: 'mine' });
      expect(await storedRow(other)).toMatchObject({ phone: '5511900000000', phone_whatsapp: 1, bio: 'other' });
    });
  });
});

/**
 * The read-only view's two statements (RFC 0031 section 10). What is pinned
 * here is the split itself: the public read has no contact column to leak, and
 * both reads answer for active users only.
 */
describe('D1UserProfileRepository — read-only view', () => {
  let repo: D1UserProfileRepository;
  let userId: string;

  const NOT_ACTIVE = ['inactive', 'pending', 'banned'] as const;

  async function setStatus(id: string, status: string): Promise<void> {
    await env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind(status, id).run();
  }

  beforeAll(async () => {
    await applyMigrations(env.DB);
    repo = new D1UserProfileRepository(env.DB);
  });

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM user_profiles').run();
    userId = crypto.randomUUID();
    await insertUser(userId, { name: 'Ana' });
  });

  describe('getPublic', () => {
    it('reads a user with no profile row as the empty public profile, and creates none', async () => {
      expect(await repo.getPublic(userId)).toEqual({ userId, name: 'Ana', bio: '', avatar: null });
      expect(await rowCount()).toBe(0);
    });

    it('returns name, bio and the avatar columns — and no contact field at all', async () => {
      await repo.upsert(userId, { phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true, bio: 'Olá' });
      await env.DB
        .prepare('UPDATE user_profiles SET avatar_key = ?, avatar_type = ?, avatar_size_bytes = ? WHERE user_id = ?')
        .bind('avatars/x/y.webp', 'image/webp', 1234, userId)
        .run();

      const pub = await repo.getPublic(userId);
      expect(pub).toEqual({
        userId,
        name: 'Ana',
        bio: 'Olá',
        avatar: { key: 'avatars/x/y.webp', type: 'image/webp', sizeBytes: 1234 },
      });
      expect(Object.keys(pub ?? {}).sort()).toEqual(['avatar', 'bio', 'name', 'userId']);
      // Nothing in the record, at any depth, is the e-mail or the phone.
      const serialised = JSON.stringify(pub);
      expect(serialised).not.toContain('5511987654321');
      expect(serialised).not.toContain(`u-${userId}@example.com`);
    });

    it('is null for an unknown id', async () => {
      expect(await repo.getPublic(crypto.randomUUID())).toBeNull();
    });

    it.each(NOT_ACTIVE)('is null for a user whose status is %s', async (status) => {
      await repo.upsert(userId, { bio: 'Olá' });
      await setStatus(userId, status);
      expect(await repo.getPublic(userId)).toBeNull();
    });

    it('is null for the system actor', async () => {
      expect(await repo.getPublic(SYSTEM_ACTOR_ID)).toBeNull();
    });
  });

  describe('getContact', () => {
    it('reads a user with no profile row as e-mail only', async () => {
      expect(await repo.getContact(userId)).toEqual({
        email: `u-${userId}@example.com`,
        phone: null,
        phoneWhatsapp: false,
        phoneTelegram: false,
      });
      expect(await rowCount()).toBe(0);
    });

    it('returns the e-mail, the digits and both marks', async () => {
      await repo.upsert(userId, { phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: false });
      expect(await repo.getContact(userId)).toEqual({
        email: `u-${userId}@example.com`,
        phone: '5511987654321',
        phoneWhatsapp: true,
        phoneTelegram: false,
      });
    });

    it('is null for an unknown id and for the system actor', async () => {
      expect(await repo.getContact(crypto.randomUUID())).toBeNull();
      expect(await repo.getContact(SYSTEM_ACTOR_ID)).toBeNull();
    });

    it.each(NOT_ACTIVE)('is null for a user whose status is %s', async (status) => {
      await repo.upsert(userId, { phone: '5511987654321' });
      await setStatus(userId, status);
      expect(await repo.getContact(userId)).toBeNull();
    });
  });
});

/**
 * The photo's four writes (RFC 0031 section 6; M35 Task 07). What is pinned
 * here is what only SQL can guarantee: each write decides by its own WHERE
 * clause, hands back exactly the key it displaced, and never touches the slot
 * it was not asked about.
 */
describe('D1UserProfileRepository — the photo', () => {
  let repo: D1UserProfileRepository;
  let userId: string;

  const key = (name: string) => `avatars/${userId}/${crypto.randomUUID()}-${name}`;

  async function slots(id = userId) {
    return env.DB
      .prepare(
        `SELECT avatar_key, avatar_type, avatar_size_bytes,
                avatar_pending_key, avatar_pending_type, avatar_pending_at
           FROM user_profiles WHERE user_id = ?`,
      )
      .bind(id)
      .first<Record<string, unknown>>();
  }

  async function agePending(id: string, hours: number): Promise<void> {
    await env.DB
      .prepare(`UPDATE user_profiles SET avatar_pending_at = datetime('now', ?) WHERE user_id = ?`)
      .bind(`-${hours} hours`, id)
      .run();
  }

  beforeAll(async () => {
    await applyMigrations(env.DB);
    repo = new D1UserProfileRepository(env.DB);
  });

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM user_profiles').run();
    userId = crypto.randomUUID();
    await insertUser(userId, { name: 'Ana' });
  });

  describe('setPendingAvatar', () => {
    it('creates the row for a user who never saved a profile, with the documented defaults', async () => {
      const pending = key('a.jpg');
      expect(await repo.setPendingAvatar(userId, { key: pending, type: 'image/jpeg' })).toEqual({
        replacedPendingKey: null,
      });
      expect(await storedRow(userId)).toMatchObject({
        phone: null,
        phone_whatsapp: 0,
        phone_telegram: 0,
        bio: '',
        avatar_key: null,
        avatar_pending_key: pending,
        avatar_pending_type: 'image/jpeg',
      });
      expect((await slots())?.avatar_pending_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });

    it('replaces an earlier pending key and hands it back, leaving the profile and the live photo alone', async () => {
      await repo.upsert(userId, { phone: '5511987654321', phoneWhatsapp: true, bio: 'oi' });
      const live = key('live.jpg');
      await repo.setPendingAvatar(userId, { key: live, type: 'image/jpeg' });
      await repo.promotePendingAvatar(userId, live, 10);

      const first = key('first.png');
      const second = key('second.webp');
      expect(await repo.setPendingAvatar(userId, { key: first, type: 'image/png' })).toEqual({ replacedPendingKey: null });
      expect(await repo.setPendingAvatar(userId, { key: second, type: 'image/webp' })).toEqual({
        replacedPendingKey: first,
      });

      expect(await storedRow(userId)).toMatchObject({
        phone: '5511987654321',
        phone_whatsapp: 1,
        bio: 'oi',
        avatar_key: live,
        avatar_type: 'image/jpeg',
        avatar_size_bytes: 10,
        avatar_pending_key: second,
        avatar_pending_type: 'image/webp',
      });
    });

    it('writes nothing for an unknown user and for the system actor', async () => {
      await env.DB
        .prepare(`INSERT OR IGNORE INTO users (id, name, email, password_hash, status) VALUES (?, 'System', 'system@internal.invalid', '', 'system')`)
        .bind(SYSTEM_ACTOR_ID)
        .run();
      expect(await repo.setPendingAvatar('no-such-user', { key: 'avatars/x/y', type: 'image/jpeg' })).toBeNull();
      expect(await repo.setPendingAvatar(SYSTEM_ACTOR_ID, { key: 'avatars/x/y', type: 'image/jpeg' })).toBeNull();
      expect(await rowCount()).toBe(0);
    });

    it('shows the pending upload on the owner read only, and never as the photo', async () => {
      const pending = key('a.jpg');
      await repo.setPendingAvatar(userId, { key: pending, type: 'image/jpeg' });
      const own = await repo.get(userId);
      expect(own?.profile.avatar).toBeNull();
      expect(own?.pendingAvatar).toMatchObject({ key: pending, type: 'image/jpeg' });
      expect(await repo.getPublic(userId)).toEqual({ userId, name: 'Ana', bio: '', avatar: null });
    });
  });

  describe('promotePendingAvatar', () => {
    it('moves the pending key, its type and the stored size into the live slot and empties the pending one', async () => {
      const pending = key('a.png');
      await repo.setPendingAvatar(userId, { key: pending, type: 'image/png' });
      expect(await repo.promotePendingAvatar(userId, pending, 4321)).toEqual({ displacedKey: null });
      expect(await slots()).toEqual({
        avatar_key: pending,
        avatar_type: 'image/png',
        avatar_size_bytes: 4321,
        avatar_pending_key: null,
        avatar_pending_type: null,
        avatar_pending_at: null,
      });
      expect((await repo.get(userId))?.profile.avatar).toEqual({ key: pending, type: 'image/png', sizeBytes: 4321 });
      expect((await repo.getPublic(userId))?.avatar).toEqual({ key: pending, type: 'image/png', sizeBytes: 4321 });
    });

    it('hands back the live key it displaced', async () => {
      const first = key('first.jpg');
      const second = key('second.jpg');
      await repo.setPendingAvatar(userId, { key: first, type: 'image/jpeg' });
      await repo.promotePendingAvatar(userId, first, 10);
      await repo.setPendingAvatar(userId, { key: second, type: 'image/jpeg' });
      expect(await repo.promotePendingAvatar(userId, second, 20)).toEqual({ displacedKey: first });
      expect(await slots()).toMatchObject({ avatar_key: second, avatar_size_bytes: 20, avatar_pending_key: null });
    });

    it('writes nothing when the pending key is no longer the one asked for', async () => {
      const first = key('first.jpg');
      const live = key('live.jpg');
      await repo.setPendingAvatar(userId, { key: live, type: 'image/jpeg' });
      await repo.promotePendingAvatar(userId, live, 10);
      await repo.setPendingAvatar(userId, { key: first, type: 'image/jpeg' });
      const newer = key('newer.jpg');
      await repo.setPendingAvatar(userId, { key: newer, type: 'image/jpeg' });

      expect(await repo.promotePendingAvatar(userId, first, 99)).toBeNull();
      expect(await slots()).toMatchObject({ avatar_key: live, avatar_size_bytes: 10, avatar_pending_key: newer });
    });

    it('is null with nothing pending and for a user with no row', async () => {
      expect(await repo.promotePendingAvatar(userId, 'avatars/x/y', 1)).toBeNull();
      expect(await rowCount()).toBe(0);
    });
  });

  describe('clearAvatar', () => {
    it('all: empties both slots, hands both keys back and keeps the rest of the profile', async () => {
      await repo.upsert(userId, { bio: 'oi' });
      const live = key('live.jpg');
      const pending = key('pending.jpg');
      await repo.setPendingAvatar(userId, { key: live, type: 'image/jpeg' });
      await repo.promotePendingAvatar(userId, live, 10);
      await repo.setPendingAvatar(userId, { key: pending, type: 'image/jpeg' });

      expect(await repo.clearAvatar(userId, { scope: 'all' })).toEqual([live, pending]);
      expect(await slots()).toEqual({
        avatar_key: null,
        avatar_type: null,
        avatar_size_bytes: null,
        avatar_pending_key: null,
        avatar_pending_type: null,
        avatar_pending_at: null,
      });
      expect((await storedRow(userId))?.bio).toBe('oi');
    });

    it('all: is [] and creates no row for a user with no photo or no profile', async () => {
      expect(await repo.clearAvatar(userId, { scope: 'all' })).toEqual([]);
      expect(await rowCount()).toBe(0);
      await repo.upsert(userId, { bio: 'oi' });
      expect(await repo.clearAvatar(userId, { scope: 'all' })).toEqual([]);
    });

    it('pending: empties the pending slot only', async () => {
      const live = key('live.jpg');
      const pending = key('pending.jpg');
      await repo.setPendingAvatar(userId, { key: live, type: 'image/jpeg' });
      await repo.promotePendingAvatar(userId, live, 10);
      await repo.setPendingAvatar(userId, { key: pending, type: 'image/png' });

      expect(await repo.clearAvatar(userId, { scope: 'pending', key: pending })).toEqual([pending]);
      expect(await slots()).toEqual({
        avatar_key: live,
        avatar_type: 'image/jpeg',
        avatar_size_bytes: 10,
        avatar_pending_key: null,
        avatar_pending_type: null,
        avatar_pending_at: null,
      });
    });

    it('pending: leaves a newer pending key alone', async () => {
      const older = key('older.jpg');
      const newer = key('newer.jpg');
      await repo.setPendingAvatar(userId, { key: older, type: 'image/jpeg' });
      await repo.setPendingAvatar(userId, { key: newer, type: 'image/jpeg' });
      expect(await repo.clearAvatar(userId, { scope: 'pending', key: older })).toEqual([]);
      expect((await slots())?.avatar_pending_key).toBe(newer);
    });
  });

  describe('listStalePending', () => {
    it('lists pending keys older than the threshold, oldest first, and never a live photo', async () => {
      const others = await Promise.all(
        ['old', 'older', 'fresh', 'live-only'].map(async (name) => {
          const id = crypto.randomUUID();
          await insertUser(id, { name });
          return id;
        }),
      );
      const [old, older, fresh, liveOnly] = others;
      const keyOf = (id: string) => `avatars/${id}/${crypto.randomUUID()}-a.jpg`;
      const keys = { old: keyOf(old), older: keyOf(older), fresh: keyOf(fresh), live: keyOf(liveOnly) };

      await repo.setPendingAvatar(old, { key: keys.old, type: 'image/jpeg' });
      await agePending(old, 25);
      await repo.setPendingAvatar(older, { key: keys.older, type: 'image/jpeg' });
      await agePending(older, 72);
      await repo.setPendingAvatar(fresh, { key: keys.fresh, type: 'image/jpeg' });
      await agePending(fresh, 23);
      // A promoted photo, however old, is not pending.
      await repo.setPendingAvatar(liveOnly, { key: keys.live, type: 'image/jpeg' });
      await repo.promotePendingAvatar(liveOnly, keys.live, 10);
      await env.DB.prepare(`UPDATE user_profiles SET updated_at = datetime('now', '-90 days') WHERE user_id = ?`).bind(liveOnly).run();

      expect(await repo.listStalePending(24, 100)).toEqual([
        { userId: older, key: keys.older },
        { userId: old, key: keys.old },
      ]);
      expect(await repo.listStalePending(24, 1)).toEqual([{ userId: older, key: keys.older }]);
      expect(await repo.listStalePending(100, 100)).toEqual([]);
    });

    it('counts a pending key with no timestamp as stale', async () => {
      const pending = key('a.jpg');
      await repo.setPendingAvatar(userId, { key: pending, type: 'image/jpeg' });
      await env.DB.prepare('UPDATE user_profiles SET avatar_pending_at = NULL WHERE user_id = ?').bind(userId).run();
      expect(await repo.listStalePending(24, 100)).toEqual([{ userId, key: pending }]);
    });
  });
});
