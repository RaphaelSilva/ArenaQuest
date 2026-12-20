import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { D1UserRepository } from '@api/adapters/db/d1-user-repository';
import { SYSTEM_PAYMENT_ACTOR_ID } from '@api/adapters/db/d1-gateway-repository';
import { Entities } from '@arenaquest/shared/types/entities';
import { applyMigrations } from '../helpers/apply-migrations';


describe('D1UserRepository', () => {
  let repo: D1UserRepository;

  beforeAll(async () => {
    await applyMigrations(env.DB);
    repo = new D1UserRepository(env.DB);
  });

  it('create + findByEmail round-trip', async () => {
    const created = await repo.create({
      name: 'Alice',
      email: 'alice@example.com',
      passwordHash: 'pbkdf2:100000:aabbcc:ddeeff',
    });

    expect(created.id).toBeTypeOf('string');
    expect(created.email).toBe('alice@example.com');
    expect(created.status).toBe(Entities.Config.UserStatus.ACTIVE);
    expect(created.roles).toEqual([]);

    const record = await repo.findByEmail('alice@example.com');
    expect(record).not.toBeNull();
    expect(record!.id).toBe(created.id);
    expect(record!.name).toBe('Alice');
    expect(record!.passwordHash).toBe('pbkdf2:100000:aabbcc:ddeeff');
  });

  it('findById returns null for unknown id', async () => {
    const result = await repo.findById('00000000-0000-0000-0000-000000000000');
    expect(result).toBeNull();
  });

  it('delete removes the record', async () => {
    const user = await repo.create({
      name: 'Bob',
      email: 'bob@example.com',
      passwordHash: 'pbkdf2:100000:112233:445566',
    });

    await repo.delete(user.id);

    const deleted = await repo.findById(user.id);
    expect(deleted).toBeNull();
  });

  it('findByEmail returns null for unknown email', async () => {
    const result = await repo.findByEmail('nobody@example.com');
    expect(result).toBeNull();
  });

  it('update modifies name and status', async () => {
    const user = await repo.create({
      name: 'Carol',
      email: 'carol@example.com',
      passwordHash: 'pbkdf2:100000:778899:aabbcc',
    });

    const updated = await repo.update(user.id, {
      name: 'Carol Updated',
      status: Entities.Config.UserStatus.INACTIVE,
    });

    expect(updated.name).toBe('Carol Updated');
    expect(updated.status).toBe(Entities.Config.UserStatus.INACTIVE);
  });

  it('list returns paginated users', async () => {
    await repo.create({ name: 'Dave', email: 'dave@example.com', passwordHash: 'hash1' });
    await repo.create({ name: 'Eve', email: 'eve@example.com', passwordHash: 'hash2' });

    const page = await repo.list({ limit: 2, offset: 0 });
    expect(Array.isArray(page)).toBe(true);
    expect(page.length).toBe(2);

    const all = await repo.list({ limit: 100, offset: 0 });
    expect(all.length).toBeGreaterThanOrEqual(2);
  });

  it('countActiveAdmins counts only active users with the admin role', async () => {
    // Ensure the admin role row exists for this isolated test DB.
    await env.DB
      .prepare(
        `INSERT OR IGNORE INTO roles (id, name, description) VALUES (?, 'admin', 'Full platform access')`,
      )
      .bind('bace0701-15e3-5144-97c5-47487d543032')
      .run();

    const before = await repo.countActiveAdmins();

    const activeAdmin = await repo.create({
      name: 'Active Admin',
      email: 'active-admin@example.com',
      passwordHash: 'h',
      roleNames: ['admin'],
    });
    const inactiveAdmin = await repo.create({
      name: 'Inactive Admin',
      email: 'inactive-admin@example.com',
      passwordHash: 'h',
      status: Entities.Config.UserStatus.INACTIVE,
      roleNames: ['admin'],
    });
    // Non-admin user — must not be counted.
    await repo.create({
      name: 'Not Admin',
      email: 'not-admin@example.com',
      passwordHash: 'h',
    });

    const after = await repo.countActiveAdmins();
    expect(after).toBe(before + 1);

    // Demoting the active admin should drop the count again.
    await repo.update(activeAdmin.id, { roleNames: [] });
    expect(await repo.countActiveAdmins()).toBe(before);

    // Re-activating the inactive admin should raise it back.
    await repo.update(inactiveAdmin.id, { status: Entities.Config.UserStatus.ACTIVE });
    expect(await repo.countActiveAdmins()).toBe(before + 1);
  });

  // -------------------------------------------------------------------------
  // The system actor (RFC 0026 R8, migration 0034) is not a person
  // -------------------------------------------------------------------------

  describe('updateEmail', () => {
    it('rewrites the e-mail and nothing else', async () => {
      const user = await repo.create({ name: 'Mover', email: 'mover-old@example.com', passwordHash: 'pbkdf2:1:aa:bb' });

      expect(await repo.updateEmail(user.id, 'mover-new@example.com')).toBe('updated');

      expect(await repo.findByEmail('mover-old@example.com')).toBeNull();
      const record = await repo.findByEmail('mover-new@example.com');
      expect(record!.id).toBe(user.id);
      expect(record!.name).toBe('Mover');
      expect(record!.passwordHash).toBe('pbkdf2:1:aa:bb');
    });

    it('is taken when another account holds the address, whatever its case, and writes nothing', async () => {
      const holder = await repo.create({ name: 'Holder', email: 'Held@Example.com', passwordHash: 'x' });
      const user = await repo.create({ name: 'Asker', email: 'asker@example.com', passwordHash: 'x' });

      expect(await repo.updateEmail(user.id, 'held@example.com')).toBe('taken');

      expect((await repo.findById(user.id))!.email).toBe('asker@example.com');
      expect((await repo.findById(holder.id))!.email).toBe('Held@Example.com');
    });

    it('lets a user re-case their own address', async () => {
      const user = await repo.create({ name: 'Caser', email: 'Caser@Example.com', passwordHash: 'x' });
      expect(await repo.updateEmail(user.id, 'caser@example.com')).toBe('updated');
      expect((await repo.findById(user.id))!.email).toBe('caser@example.com');
    });

    it('is missing for an unknown id and for the system actor, which is never re-keyed', async () => {
      expect(await repo.updateEmail('00000000-0000-0000-0000-000000000000', 'nobody@example.com')).toBe('missing');

      const before = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(SYSTEM_PAYMENT_ACTOR_ID).first<{ email: string }>();
      expect(before).not.toBeNull();
      expect(await repo.updateEmail(SYSTEM_PAYMENT_ACTOR_ID, 'hijack@example.com')).toBe('missing');
      const after = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(SYSTEM_PAYMENT_ACTOR_ID).first<{ email: string }>();
      expect(after!.email).toBe(before!.email);
    });
  });

  describe('system actor', () => {
    const SYSTEM_EMAIL = 'payment-gateway@system.invalid';

    async function rawRow() {
      return env.DB
        .prepare('SELECT id, name, email, password_hash, status FROM users WHERE id = ?')
        .bind(SYSTEM_PAYMENT_ACTOR_ID)
        .first();
    }

    it('is not found by id, not listed and not counted', async () => {
      expect(await rawRow()).not.toBeNull();
      expect(await repo.findById(SYSTEM_PAYMENT_ACTOR_ID)).toBeNull();

      const raw = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
      const total = await repo.count();
      expect(total).toBe((raw?.n ?? 0) - 1);

      const all = await repo.list({ limit: 1000, offset: 0 });
      expect(all).toHaveLength(total);
      expect(all.some((u) => u.id === SYSTEM_PAYMENT_ACTOR_ID)).toBe(false);
    });

    it('keeps its reserved address taken: findByEmail still returns the record', async () => {
      const record = await repo.findByEmail(SYSTEM_EMAIL);
      expect(record).toMatchObject({
        id: SYSTEM_PAYMENT_ACTOR_ID,
        status: Entities.Config.UserStatus.SYSTEM,
        passwordHash: '',
        roles: [],
      });
    });

    it('is never counted as an active admin, even with an admin role row', async () => {
      const before = await repo.countActiveAdmins();
      await env.DB
        .prepare(
          `INSERT OR IGNORE INTO user_roles (user_id, role_id)
           SELECT ?, id FROM roles WHERE name = 'admin'`,
        )
        .bind(SYSTEM_PAYMENT_ACTOR_ID)
        .run();
      try {
        expect(await repo.countActiveAdmins()).toBe(before);
      } finally {
        await env.DB.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(SYSTEM_PAYMENT_ACTOR_ID).run();
      }
    });

    it('cannot be changed, re-roled, re-keyed or deleted through the repository', async () => {
      const before = await rawRow();

      await expect(
        repo.update(SYSTEM_PAYMENT_ACTOR_ID, {
          name: 'Renamed',
          status: Entities.Config.UserStatus.ACTIVE,
          roleNames: ['admin'],
        }),
      ).rejects.toThrow(/user not found/);
      await repo.updatePasswordHash(SYSTEM_PAYMENT_ACTOR_ID, 'pbkdf2:100000:aabbcc:ddeeff');
      await repo.delete(SYSTEM_PAYMENT_ACTOR_ID);

      expect(await rawRow()).toEqual(before);
      const roles = await env.DB
        .prepare('SELECT COUNT(*) AS n FROM user_roles WHERE user_id = ?')
        .bind(SYSTEM_PAYMENT_ACTOR_ID)
        .first<{ n: number }>();
      expect(roles?.n).toBe(0);
    });
  });
});
