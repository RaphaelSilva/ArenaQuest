import { env, createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import worker, { type AppEnv } from '../../src/index';
import { applyMigrations } from '../helpers/apply-migrations';

/**
 * The abandoned-photo sweep through the real `scheduled()` handler (RFC 0031
 * section 6; M35 Task 07), against a real D1 and R2: a pending upload presigned
 * 25 h ago is cleared with its object, a 23 h old one is kept, a live photo is
 * never touched, the hourly trigger does not run it, and neither billing nor
 * the submissions sweep is disturbed.
 */

beforeAll(async () => {
  await applyMigrations(env.DB);
});

afterEach(() => vi.restoreAllMocks());

/** A user with a live photo and, when `pendingAgeHours` is given, an upload that old; both stored. */
async function insert(opts: { pendingAgeHours?: number; live?: boolean }) {
  const userId = crypto.randomUUID();
  const liveKey = opts.live ? `avatars/${userId}/${crypto.randomUUID()}-live.jpg` : null;
  const pendingKey = opts.pendingAgeHours !== undefined ? `avatars/${userId}/${crypto.randomUUID()}-pending.jpg` : null;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)')
      .bind(userId, 'Sweep Student', `${userId}@student.test`, 'hash'),
    env.DB.prepare(
      `INSERT INTO user_profiles
         (user_id, avatar_key, avatar_type, avatar_size_bytes, avatar_pending_key, avatar_pending_type, avatar_pending_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, CASE WHEN ?5 IS NULL THEN NULL ELSE datetime('now', ?7) END, datetime('now', '-90 days'))`,
    ).bind(
      userId,
      liveKey,
      liveKey ? 'image/jpeg' : null,
      liveKey ? 10 : null,
      pendingKey,
      pendingKey ? 'image/jpeg' : null,
      `-${opts.pendingAgeHours ?? 0} hours`,
    ),
  ]);
  if (liveKey) await env.R2.put(liveKey, new Uint8Array(10));
  if (pendingKey) await env.R2.put(pendingKey, new Uint8Array(10));
  return { userId, liveKey, pendingKey };
}

async function slots(userId: string) {
  return env.DB
    .prepare('SELECT avatar_key, avatar_pending_key, avatar_pending_type, avatar_pending_at FROM user_profiles WHERE user_id = ?')
    .bind(userId)
    .first<Record<string, string | null>>();
}

async function runScheduled(workerEnv: AppEnv = env as AppEnv, cron = '0 6 * * *') {
  const controller = createScheduledController({ scheduledTime: Date.now(), cron });
  const ctx = createExecutionContext();
  await worker.scheduled(controller, workerEnv, ctx);
  await waitOnExecutionContext(ctx);
}

/** The structured log lines with an `event` field, from one console method's spy. */
function events(spy: ReturnType<typeof vi.spyOn>): Array<Record<string, unknown>> {
  return spy.mock.calls.flatMap((call) => {
    try {
      const parsed = JSON.parse(String(call[0]));
      return parsed && typeof parsed === 'object' && 'event' in parsed ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

describe('scheduled() - pending avatars sweep', () => {
  it('clears a 25 h old pending upload with its object, keeps a 23 h old one and every live photo, and still runs the other daily jobs', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const stale = await insert({ pendingAgeHours: 25, live: true });
    const fresh = await insert({ pendingAgeHours: 23 });
    const liveOnly = await insert({ live: true });

    await runScheduled();

    // The abandoned upload is gone, columns and object; the photo beside it is not.
    expect(await slots(stale.userId)).toEqual({
      avatar_key: stale.liveKey,
      avatar_pending_key: null,
      avatar_pending_type: null,
      avatar_pending_at: null,
    });
    expect(await env.R2.head(stale.pendingKey!)).toBeNull();
    expect(await env.R2.head(stale.liveKey!)).not.toBeNull();

    expect((await slots(fresh.userId))?.avatar_pending_key).toBe(fresh.pendingKey);
    expect(await env.R2.head(fresh.pendingKey!)).not.toBeNull();

    expect((await slots(liveOnly.userId))?.avatar_key).toBe(liveOnly.liveKey);
    expect(await env.R2.head(liveOnly.liveKey!)).not.toBeNull();

    const lines = events(log);
    expect(lines).toContainEqual(expect.objectContaining({ event: 'avatars.sweep_pending', cleared: 1, failed: false }));
    expect(lines).toContainEqual(expect.objectContaining({ event: 'submissions.sweep_pending', failed: false }));
    expect(events(info).map((e) => e.event)).toContain('billing.invoice_run');

    // Counts only: no user id and no key in the sweep's line.
    const line = JSON.stringify(lines.find((l) => l.event === 'avatars.sweep_pending'));
    expect(line).not.toContain(stale.userId);
    expect(line).not.toContain('avatars/');
  });

  it('a failing R2 keeps the stale upload, and neither throws nor stops billing', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const stale = await insert({ pendingAgeHours: 30 });

    const real = env.R2;
    const failingR2 = {
      head: (k: string) => real.head(k),
      get: (k: string, o?: R2GetOptions) => real.get(k, o),
      put: real.put.bind(real),
      list: real.list.bind(real),
      delete: () => Promise.reject(new Error('R2 is down')),
    };
    await expect(runScheduled({ ...env, R2: failingR2 } as unknown as AppEnv)).resolves.toBeUndefined();

    expect((await slots(stale.userId))?.avatar_pending_key).toBe(stale.pendingKey);
    expect(events(error)).toContainEqual(expect.objectContaining({ event: 'avatars.sweep_pending', cleared: 0, failed: true }));
    expect(events(info).map((e) => e.event)).toContain('billing.invoice_run');
  });

  it('does not run on the hourly trigger', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const stale = await insert({ pendingAgeHours: 48 });

    await runScheduled(env as AppEnv, '17 * * * *');

    expect((await slots(stale.userId))?.avatar_pending_key).toBe(stale.pendingKey);
    expect(events(log).map((e) => e.event)).not.toContain('avatars.sweep_pending');
  });
});
