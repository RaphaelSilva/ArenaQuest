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
 */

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
}
