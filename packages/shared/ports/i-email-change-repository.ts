/**
 * IEmailChangeRepository
 *
 * Persists the requests to change a user's sign-in e-mail (RFC 0031 section 8).
 * A request is a single-use, time-limited token bound to a user and to the
 * address asked for. The plaintext token travels only in the confirmation
 * mail; only its hash is stored, so a leaked dump cannot be replayed.
 *
 * This file **describes**; it names no store, no SQL and no provider type.
 *
 * Rules the implementation owes this contract:
 *
 * - **One request per user.** `create` removes every earlier request of the
 *   user in the same unit of work as the insert, so an older link stops
 *   working the moment a newer one exists.
 * - **Atomic consumption.** `consumeByPlainToken` checks that the token is
 *   unconsumed and unexpired and marks it consumed in one conditional write:
 *   concurrent double-submits result in exactly one `consumed`.
 * - **The user row is not this port's.** Nothing here reads or writes the
 *   user's current e-mail.
 */

export interface PendingEmailChange {
  /** The address waiting for its confirmation. */
  newEmail: string;
  expiresAt: Date;
}

export type EmailChangeConsumeResult =
  | { outcome: 'consumed'; userId: string; newEmail: string }
  | { outcome: 'expired' }
  | { outcome: 'already_used' }
  | { outcome: 'invalid' };

export interface IEmailChangeRepository {
  /**
   * Store a new request, replacing every earlier one of the user.
   * `plainToken` is hashed before storage.
   */
  create(input: { plainToken: string; userId: string; newEmail: string; expiresAt: Date }): Promise<void>;

  /** The user's request that is neither consumed nor expired at `now`, or `null`. */
  findPendingForUser(userId: string, now: Date): Promise<PendingEmailChange | null>;

  /**
   * Atomically consume a plaintext token.
   * - `consumed`     — the token was valid and is now claimed.
   * - `expired`      — the token existed but its life has elapsed.
   * - `already_used` — the token was already consumed.
   * - `invalid`      — no such token.
   */
  consumeByPlainToken(plainToken: string): Promise<EmailChangeConsumeResult>;

  /** Remove every request of the user (a cancel). Safe when there is none. */
  deleteAllForUser(userId: string): Promise<void>;
}
