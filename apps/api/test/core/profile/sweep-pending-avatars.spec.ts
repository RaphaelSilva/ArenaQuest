import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  sweepPendingAvatars,
  AVATAR_SWEEP_BATCH_SIZE,
  STALE_PENDING_AVATAR_HOURS,
} from '@api/jobs/sweep-pending-avatars';
import type { ClearAvatarScope, IStorageAdapter, IUserProfileRepository, StalePendingAvatar } from '@arenaquest/shared/ports';

/**
 * The abandoned-photo sweep (RFC 0031 section 6; M35 Task 07) against fakes:
 * the 24 h threshold and the batch size it asks for, object-before-column
 * order, a storage failure stopping the run without throwing, and a log line
 * that carries counts only. The end-to-end run through `scheduled()` lives in
 * `test/db/sweep-pending-avatars.spec.ts`.
 */

const pending = (i: number): StalePendingAvatar => ({
  userId: `secret-user-${i}`,
  key: `avatars/secret-user-${i}/k-${i}-private-name.jpg`,
});

/** A repository whose stale queue drains as pending keys are cleared. */
function fakeRepo(count: number, opts: { replaced?: Set<string> } = {}) {
  const rows = Array.from({ length: count }, (_, i) => pending(i));
  const order: string[] = [];
  const repo = {
    listStalePending: vi.fn(async (_hours: number, limit: number) => rows.slice(0, limit)),
    clearAvatar: vi.fn(async (userId: string, scope: ClearAvatarScope) => {
      if (scope.scope !== 'pending') throw new Error('the sweep must never clear a live photo');
      const index = rows.findIndex((r) => r.userId === userId);
      rows.splice(index, 1);
      // A newer presign replaced the key while the batch ran: nothing cleared.
      if (opts.replaced?.has(userId)) return [];
      order.push(`row:${scope.key}`);
      return [scope.key];
    }),
  } as unknown as IUserProfileRepository;
  return { repo, rows, order };
}

afterEach(() => vi.restoreAllMocks());

describe('sweepPendingAvatars', () => {
  it('clears every stale pending upload in batches of 100, objects before columns', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { repo, rows, order } = fakeRepo(250);
    const deleteObjects = vi.fn(async (keys: string[]) => {
      order.push(`objects:${keys.length}`);
    });

    const report = await sweepPendingAvatars({ profiles: repo, storage: { deleteObjects } as unknown as IStorageAdapter });

    expect(report).toEqual({ cleared: 250, failed: false });
    expect(rows).toHaveLength(0);
    expect(repo.listStalePending).toHaveBeenCalledWith(STALE_PENDING_AVATAR_HOURS, AVATAR_SWEEP_BATCH_SIZE);
    expect(STALE_PENDING_AVATAR_HOURS).toBe(24);
    expect(AVATAR_SWEEP_BATCH_SIZE).toBe(100);
    expect(deleteObjects.mock.calls.map(([keys]) => keys.length)).toEqual([100, 100, 50]);
    // Each batch: one storage call, then its hundred column clears.
    expect(order[0]).toBe('objects:100');
    expect(order.slice(1, 101).every((entry) => entry.startsWith('row:'))).toBe(true);
    expect(order[101]).toBe('objects:100');
  });

  it('does nothing, and calls no storage, when nothing is stale', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { repo } = fakeRepo(0);
    const deleteObjects = vi.fn();
    expect(await sweepPendingAvatars({ profiles: repo, storage: { deleteObjects } as unknown as IStorageAdapter })).toEqual({
      cleared: 0,
      failed: false,
    });
    expect(deleteObjects).not.toHaveBeenCalled();
  });

  it('a storage failure keeps the pending keys, ends the run and does not throw', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { repo, rows } = fakeRepo(3);
    const deleteObjects = vi.fn(async () => {
      throw new Error('R2 is down for avatars/secret-user-0/');
    });

    const report = await sweepPendingAvatars({ profiles: repo, storage: { deleteObjects } as unknown as IStorageAdapter });

    expect(report).toEqual({ cleared: 0, failed: true });
    expect(rows).toHaveLength(3);
    expect(repo.clearAvatar).not.toHaveBeenCalled();
    expect(JSON.parse(String(error.mock.calls[0][0]))).toMatchObject({ event: 'avatars.sweep_pending', cleared: 0, failed: true });
  });

  it('a failing repository does not throw either', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const repo = {
      listStalePending: vi.fn(async () => {
        throw new Error('D1 is down');
      }),
    } as unknown as IUserProfileRepository;
    expect(await sweepPendingAvatars({ profiles: repo, storage: {} as IStorageAdapter })).toEqual({ cleared: 0, failed: true });
  });

  it('does not count a key a newer presign replaced while the batch ran', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { repo } = fakeRepo(3, { replaced: new Set(['secret-user-1']) });
    const report = await sweepPendingAvatars({
      profiles: repo,
      storage: { deleteObjects: vi.fn(async () => {}) } as unknown as IStorageAdapter,
    });
    expect(report).toEqual({ cleared: 2, failed: false });
  });

  it('logs counts only: no user id, file name or storage key', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { repo } = fakeRepo(2);
    await sweepPendingAvatars({ profiles: repo, storage: { deleteObjects: vi.fn(async () => {}) } as unknown as IStorageAdapter });

    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(Object.keys(JSON.parse(line)).sort()).toEqual(['at', 'cleared', 'event', 'failed']);
    expect(line).not.toMatch(/secret-user|private-name|avatars\//);
  });
});
