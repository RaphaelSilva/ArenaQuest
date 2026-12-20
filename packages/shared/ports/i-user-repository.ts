import type { Entities } from '../types/entities';

export interface UserRecord extends Entities.Identity.User {
  passwordHash: string;
}

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash: string;
  status?: Entities.Config.UserStatus;
  /** Role names to assign on creation (e.g. ['student']). Defaults to no roles. */
  roleNames?: string[];
}

export interface UpdateUserInput {
  name?: string;
  status?: Entities.Config.UserStatus;
  /** Replace the user's roles with this list of role names. Omit to leave roles unchanged. */
  roleNames?: string[];
}

/**
 * What {@link IUserRepository.updateEmail} did.
 * - `updated` — the user now signs in with the new address.
 * - `taken`   — another account holds the address; nothing was written.
 * - `missing` — no such user (or a machine actor); nothing was written.
 */
export type UpdateEmailOutcome = 'updated' | 'taken' | 'missing';

export interface IUserRepository {
  findById(id: string): Promise<Entities.Identity.User | null>;
  /** Returns the full record including passwordHash — never expose this over the wire. */
  findByEmail(email: string): Promise<UserRecord | null>;
  create(data: CreateUserInput): Promise<Entities.Identity.User>;
  update(id: string, data: Partial<UpdateUserInput>): Promise<Entities.Identity.User>;
  delete(id: string): Promise<void>;
  list(opts?: { limit?: number; offset?: number }): Promise<Entities.Identity.User[]>;
  count(): Promise<number>;
  /**
   * Count distinct users who are currently `active` AND hold the `admin` role.
   * Used to prevent mutations that would leave the platform with no admins.
   */
  countActiveAdmins(): Promise<number>;
  /**
   * Update only the password hash column for a user.
   * Used by the transparent PBKDF2 rehash path — isolated from the general
   * `update` method to avoid accidentally overwriting other fields.
   */
  updatePasswordHash(id: string, hash: string): Promise<void>;
  /**
   * Rewrite only the sign-in e-mail of a user (RFC 0031 section 8). The check
   * that no other account holds the address and the write are one atomic step,
   * so two confirmations racing for one address cannot both win. Kept apart
   * from `update`, which must never carry an e-mail.
   */
  updateEmail(id: string, email: string): Promise<UpdateEmailOutcome>;
}
