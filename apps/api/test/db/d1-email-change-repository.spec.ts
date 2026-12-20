import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { D1EmailChangeRepository } from '@api/adapters/db/d1-email-change-repository';
import { sha256Hex } from '@api/adapters/db/hash';
import { applyMigrations } from '../helpers/apply-migrations';

const USER_ID = 'email-change-repo-user';
const OTHER_USER_ID = 'email-change-repo-other';
const HOUR = 3_600_000;

const inAnHour = () => new Date(Date.now() + HOUR);

async function rows(userId = USER_ID): Promise<Array<Record<string, unknown>>> {
  const { results } = await env.DB
    .prepare('SELECT * FROM email_change_requests WHERE user_id = ? ORDER BY created_at')
    .bind(userId)
    .all<Record<string, unknown>>();
  return results;
}

describe('D1EmailChangeRepository', () => {
  let repo: D1EmailChangeRepository;

  beforeAll(async () => {
    await applyMigrations(env.DB);
    await env.DB.batch([
      env.DB
        .prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)')
        .bind(USER_ID, 'Change User', 'change-repo@example.com', 'hash'),
      env.DB
        .prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)')
        .bind(OTHER_USER_ID, 'Other User', 'change-repo-other@example.com', 'hash'),
    ]);
    repo = new D1EmailChangeRepository(env.DB);
  });

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM email_change_requests').run();
  });

  it('stores a hash: the plaintext token is not in the table', async () => {
    await repo.create({ plainToken: 'plain-token-1', userId: USER_ID, newEmail: 'new@example.com', expiresAt: inAnHour() });

    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0].token_hash).toBe(await sha256Hex('plain-token-1'));
    expect(stored[0].token_hash).not.toBe('plain-token-1');
    expect(stored[0].new_email).toBe('new@example.com');
    expect(stored[0].consumed_at).toBeNull();
  });

  it('create + consumeByPlainToken round-trip, once only', async () => {
    await repo.create({ plainToken: 'tok-a', userId: USER_ID, newEmail: 'new@example.com', expiresAt: inAnHour() });

    expect(await repo.consumeByPlainToken('tok-a')).toEqual({
      outcome: 'consumed',
      userId: USER_ID,
      newEmail: 'new@example.com',
    });
    expect(await repo.consumeByPlainToken('tok-a')).toEqual({ outcome: 'already_used' });
  });

  it('exactly one of two concurrent consumptions wins', async () => {
    await repo.create({ plainToken: 'tok-race', userId: USER_ID, newEmail: 'new@example.com', expiresAt: inAnHour() });

    const outcomes = await Promise.all([repo.consumeByPlainToken('tok-race'), repo.consumeByPlainToken('tok-race')]);
    expect(outcomes.filter((o) => o.outcome === 'consumed')).toHaveLength(1);
  });

  it('an unknown token is invalid and an expired one is expired, neither consumed', async () => {
    expect(await repo.consumeByPlainToken('never-issued')).toEqual({ outcome: 'invalid' });

    await repo.create({ plainToken: 'tok-old', userId: USER_ID, newEmail: 'new@example.com', expiresAt: new Date(Date.now() - 1) });
    expect(await repo.consumeByPlainToken('tok-old')).toEqual({ outcome: 'expired' });
    expect((await rows())[0].consumed_at).toBeNull();
  });

  it('a new request replaces the earlier ones of the same user only', async () => {
    await repo.create({ plainToken: 'tok-first', userId: USER_ID, newEmail: 'first@example.com', expiresAt: inAnHour() });
    await repo.create({ plainToken: 'tok-theirs', userId: OTHER_USER_ID, newEmail: 'theirs@example.com', expiresAt: inAnHour() });
    await repo.create({ plainToken: 'tok-second', userId: USER_ID, newEmail: 'second@example.com', expiresAt: inAnHour() });

    expect(await rows()).toHaveLength(1);
    expect(await repo.consumeByPlainToken('tok-first')).toEqual({ outcome: 'invalid' });
    expect((await repo.consumeByPlainToken('tok-theirs')).outcome).toBe('consumed');
    expect((await repo.consumeByPlainToken('tok-second')).outcome).toBe('consumed');
  });

  it('findPendingForUser reports the live request, and none once consumed or expired', async () => {
    expect(await repo.findPendingForUser(USER_ID, new Date())).toBeNull();

    const expiresAt = inAnHour();
    await repo.create({ plainToken: 'tok-p', userId: USER_ID, newEmail: 'pending@example.com', expiresAt });
    expect(await repo.findPendingForUser(USER_ID, new Date())).toEqual({ newEmail: 'pending@example.com', expiresAt });
    expect(await repo.findPendingForUser(OTHER_USER_ID, new Date())).toBeNull();

    // Past its life: no longer pending, though the row is still there.
    expect(await repo.findPendingForUser(USER_ID, new Date(expiresAt.getTime() + 1))).toBeNull();

    await repo.consumeByPlainToken('tok-p');
    expect(await repo.findPendingForUser(USER_ID, new Date())).toBeNull();
  });

  it('deleteAllForUser removes the request, so its token is unknown; safe with none', async () => {
    await repo.create({ plainToken: 'tok-d', userId: USER_ID, newEmail: 'new@example.com', expiresAt: inAnHour() });
    await repo.create({ plainToken: 'tok-keep', userId: OTHER_USER_ID, newEmail: 'keep@example.com', expiresAt: inAnHour() });

    await repo.deleteAllForUser(USER_ID);
    await repo.deleteAllForUser(USER_ID);

    expect(await rows()).toHaveLength(0);
    expect(await repo.consumeByPlainToken('tok-d')).toEqual({ outcome: 'invalid' });
    expect(await rows(OTHER_USER_ID)).toHaveLength(1);
  });

  it('a deleted user takes its requests along', async () => {
    await env.DB
      .prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)')
      .bind('email-change-repo-gone', 'Gone', 'change-repo-gone@example.com', 'hash')
      .run();
    await repo.create({ plainToken: 'tok-gone', userId: 'email-change-repo-gone', newEmail: 'x@example.com', expiresAt: inAnHour() });

    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind('email-change-repo-gone').run();

    expect(await rows('email-change-repo-gone')).toHaveLength(0);
  });
});
