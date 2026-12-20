import type { Entities } from '../types/entities';

/**
 * User profile persistence contract (RFC 0031 section 4).
 *
 * This file **describes**; it names no store, no SQL and no provider type. The
 * implementation lives in `apps/api/src/adapters/db/`.
 *
 * Rules the implementation owes this contract:
 *
 * - **A read never writes.** A user who never saved a profile reads as the
 *   empty one; the row is created by the first {@link IUserProfileRepository.upsert}.
 * - **A machine actor has no profile.** A `system` user is not found by `get`
 *   and is never written by `upsert`.
 * - **A mark never outlives its number.** Whatever the input says, a profile
 *   left with no phone is stored with both marks `false`, in the same statement
 *   as the write.
 * - **Contact data has its own read.** {@link IUserProfileRepository.getPublic}
 *   carries no e-mail, phone or mark, and nothing but
 *   {@link IUserProfileRepository.getContact} does (RFC 0031 section 10). They
 *   are two reads, never one read trimmed afterwards, so the split survives a
 *   change of store.
 * - **One photo per user, and a key is never dropped while it is the only
 *   pointer to its object** (RFC 0031 section 6). The four photo methods move
 *   keys between the pending and the live slot and hand back every key they
 *   displaced, so the caller can delete those objects from storage. They never
 *   touch storage themselves.
 */

/** An upload presigned but not yet finalized. */
export interface PendingAvatarRecord {
  key: string;
  /** The content type declared at presign. */
  type: string;
  /** When it was presigned, as the store wrote it (UTC), or `null`. */
  at: string | null;
}

/**
 * The caller's own profile together with the three facts of the user record
 * the profile page shows beside it.
 */
export interface OwnProfileRecord {
  profile: Entities.Identity.Profile;
  name: string;
  email: string;
  /** `false` for an account that holds no password (created through a provider and never given one). */
  hasPassword: boolean;
  /**
   * The upload waiting for its finalize, or `null`. Only the owner's own read
   * carries it: it is not part of the profile anyone else sees.
   */
  pendingAvatar: PendingAvatarRecord | null;
}

/** The key and declared type of an upload about to be presigned. */
export interface SetPendingAvatarInput {
  key: string;
  type: string;
}

/** Which keys {@link IUserProfileRepository.clearAvatar} lets go of. */
export type ClearAvatarScope =
  /** The live photo and the pending upload: the user ends with no photo at all. */
  | { scope: 'all' }
  /**
   * The pending upload only, and only while it is still `key` — a newer
   * presign is never cleared by a caller holding an older key. The live photo
   * is untouched.
   */
  | { scope: 'pending'; key: string };

/** A pending upload the daily sweep may clear. */
export interface StalePendingAvatar {
  userId: string;
  key: string;
}

/**
 * The fields of one profile write. **Only the keys present are written**; an
 * absent key leaves the stored value as it is.
 */
export interface UpsertUserProfileInput {
  /** Already-normalised digits, or `null` to clear the number (and both marks). */
  phone?: string | null;
  phoneWhatsapp?: boolean;
  phoneTelegram?: boolean;
  /** Already-sanitised Markdown source. */
  bio?: string;
}

/**
 * What any signed-in user may read of someone else's profile. It carries **no
 * contact data by construction**: there is no field here a mapping mistake
 * could fill with an e-mail or a phone.
 */
export interface PublicProfileRecord {
  userId: string;
  name: string;
  /** Markdown source, already sanitised; `''` for a user who never wrote one. */
  bio: string;
  avatar: Entities.Identity.ProfileAvatar | null;
}

/** The contact block of a profile: read only for its owner and for staff. */
export interface ProfileContactRecord {
  email: string;
  /** Digits, or `null`. */
  phone: string | null;
  phoneWhatsapp: boolean;
  phoneTelegram: boolean;
}

export interface IUserProfileRepository {
  /** The user's profile, or `null` when no such (human) user exists. */
  get(userId: string): Promise<OwnProfileRecord | null>;
  /**
   * Create the user's profile row or update the fields present. A no-op for an
   * unknown or `system` user.
   */
  upsert(userId: string, input: UpsertUserProfileInput): Promise<void>;
  /**
   * The name, bio and photo of an **active** user, and nothing else. `null`
   * for an unknown id and for a user in any other status (inactive, pending,
   * banned, `system`) — the caller cannot tell the two apart.
   */
  getPublic(userId: string): Promise<PublicProfileRecord | null>;
  /**
   * The contact data of an **active** user, or `null`. The caller decides who
   * may see it and must not call this for anyone else: a viewer who may not
   * see contact data never causes it to be read.
   */
  getContact(userId: string): Promise<ProfileContactRecord | null>;

  /**
   * Record `input` as the user's pending upload, creating the profile row when
   * there is none, and stamp it with the current time. Resolves to the pending
   * key it **replaced** (`null` when there was none) so its object can be
   * deleted, or to `null` for an unknown or `system` user, for whom nothing is
   * written. The live photo is untouched.
   */
  setPendingAvatar(
    userId: string,
    input: SetPendingAvatarInput,
  ): Promise<{ replacedPendingKey: string | null } | null>;
  /**
   * Make the pending upload the live photo, **in one write**: the live slot
   * takes `pendingKey`, its declared type and `sizeBytes` (the stored length),
   * and the pending slot empties. It happens only while the pending key still
   * is `pendingKey`; otherwise nothing is written and the result is `null`.
   * Resolves to the live key it **displaced** (`null` when there was none),
   * which the caller deletes from storage only after this resolves.
   */
  promotePendingAvatar(
    userId: string,
    pendingKey: string,
    sizeBytes: number,
  ): Promise<{ displacedKey: string | null } | null>;
  /**
   * Empty the slots `scope` names and resolve to the keys that were let go
   * (possibly none), for the caller to delete from storage. A no-op resolving
   * to `[]` for a user with no row or nothing to clear.
   */
  clearAvatar(userId: string, scope: ClearAvatarScope): Promise<string[]>;
  /**
   * Pending uploads presigned more than `olderThanHours` ago, oldest first, at
   * most `limit`. A live photo is never listed.
   */
  listStalePending(olderThanHours: number, limit: number): Promise<StalePendingAvatar[]>;
}
