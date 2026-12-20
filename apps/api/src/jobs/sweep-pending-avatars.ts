import type { IStorageAdapter, IUserProfileRepository } from '@arenaquest/shared/ports';

/** A pending photo older than this is abandoned: its presigned PUT expired after 1 h (RFC 0031 section 6). */
export const STALE_PENDING_AVATAR_HOURS = 24;

/** Uploads handled per batch: one storage call and one round of row writes each. */
export const AVATAR_SWEEP_BATCH_SIZE = 100;

/** Upper bound on batches per run, so one invocation stays well inside the cron's CPU budget. */
export const AVATAR_SWEEP_MAX_BATCHES = 50;

export interface SweepPendingAvatarsDeps {
  profiles: IUserProfileRepository;
  storage: IStorageAdapter;
}

export interface AvatarSweepReport {
  /** Pending uploads cleared, their objects deleted. */
  cleared: number;
  /** True when a failure stopped the run early; what is left waits for the next run. */
  failed: boolean;
}

/**
 * Clears abandoned photo uploads (RFC 0031 section 6; M35 Task 07): every
 * pending key presigned more than 24 h ago, in batches of 100 — the objects
 * first, then the pending columns, so a key is never dropped while it is the
 * only pointer to its object. A live photo is never touched, and a pending key
 * replaced by a newer presign while the batch ran is left alone (the clear is
 * guarded on the key). A storage failure leaves the batch as it is and ends the
 * run; the next daily run retries it.
 *
 * Never throws (it runs next to billing in `scheduled()`), and logs only
 * counts — never a user id, a file name or a storage key.
 */
export async function sweepPendingAvatars(deps: SweepPendingAvatarsDeps): Promise<AvatarSweepReport> {
  let cleared = 0;
  let failed = false;

  try {
    for (let batch = 0; batch < AVATAR_SWEEP_MAX_BATCHES; batch++) {
      const stale = await deps.profiles.listStalePending(STALE_PENDING_AVATAR_HOURS, AVATAR_SWEEP_BATCH_SIZE);
      if (stale.length === 0) break;

      try {
        await deps.storage.deleteObjects(stale.map((row) => row.key));
      } catch {
        failed = true;
        break;
      }

      const results = await Promise.all(
        stale.map((row) => deps.profiles.clearAvatar(row.userId, { scope: 'pending', key: row.key })),
      );
      cleared += results.filter((keys) => keys.length > 0).length;
      if (stale.length < AVATAR_SWEEP_BATCH_SIZE) break;
    }
  } catch {
    failed = true;
  }

  const line = JSON.stringify({ event: 'avatars.sweep_pending', cleared, failed, at: new Date().toISOString() });
  if (failed) console.error(line);
  else console.log(line);
  return { cleared, failed };
}
