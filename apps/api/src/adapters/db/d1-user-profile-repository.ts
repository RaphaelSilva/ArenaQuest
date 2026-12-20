import { D1Database } from '@cloudflare/workers-types';
import type {
  ClearAvatarScope,
  IUserProfileRepository,
  OwnProfileRecord,
  ProfileContactRecord,
  PublicProfileRecord,
  SetPendingAvatarInput,
  StalePendingAvatar,
  UpsertUserProfileInput,
} from '@arenaquest/shared/ports';

/** A `status = 'system'` row is a machine actor (RFC 0026 R8), never a profile owner. */
const NOT_SYSTEM = `u.status <> 'system'`;

/**
 * The read-only view answers for active users only (RFC 0031 section 10): an
 * inactive, pending, banned or `system` row reads exactly like no row at all.
 */
const ACTIVE = `u.status = 'active'`;

type PublicProfileRow = {
  id: string;
  name: string;
  bio: string | null;
  avatar_key: string | null;
  avatar_type: string | null;
  avatar_size_bytes: number | null;
};

type ProfileContactRow = {
  email: string;
  phone: string | null;
  phone_whatsapp: number | null;
  phone_telegram: number | null;
};

type OwnProfileRow = {
  id: string;
  name: string;
  email: string;
  has_password: number;
  // LEFT JOIN: every profile column is null for a user with no row.
  phone: string | null;
  phone_whatsapp: number | null;
  phone_telegram: number | null;
  bio: string | null;
  avatar_key: string | null;
  avatar_type: string | null;
  avatar_size_bytes: number | null;
  avatar_pending_key: string | null;
  avatar_pending_type: string | null;
  avatar_pending_at: string | null;
  updated_at: string | null;
};

/** The two key slots of one row, as they were before a write in the same batch. */
type AvatarKeysRow = { avatar_key: string | null; avatar_pending_key: string | null };

/** Rows one sweep batch may ask for, whatever the caller passes. */
const STALE_PENDING_MAX = 500;

function rowToOwnProfile(row: OwnProfileRow): OwnProfileRecord {
  return {
    profile: {
      userId: row.id,
      phone: row.phone,
      phoneWhatsapp: row.phone_whatsapp === 1,
      phoneTelegram: row.phone_telegram === 1,
      bio: row.bio ?? '',
      avatar:
        row.avatar_key !== null
          ? { key: row.avatar_key, type: row.avatar_type ?? '', sizeBytes: row.avatar_size_bytes ?? 0 }
          : null,
      updatedAt: row.updated_at,
    },
    name: row.name,
    email: row.email,
    hasPassword: row.has_password === 1,
    pendingAvatar:
      row.avatar_pending_key !== null
        ? { key: row.avatar_pending_key, type: row.avatar_pending_type ?? '', at: row.avatar_pending_at }
        : null,
  };
}

export class D1UserProfileRepository implements IUserProfileRepository {
  constructor(private readonly db: D1Database) {}

  /** One statement, a LEFT JOIN: reading a profile never creates its row. */
  async get(userId: string): Promise<OwnProfileRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT u.id, u.name, u.email,
                (u.password_hash <> '') AS has_password,
                p.phone, p.phone_whatsapp, p.phone_telegram, p.bio,
                p.avatar_key, p.avatar_type, p.avatar_size_bytes,
                p.avatar_pending_key, p.avatar_pending_type, p.avatar_pending_at, p.updated_at
           FROM users u
           LEFT JOIN user_profiles p ON p.user_id = u.id
          WHERE u.id = ? AND ${NOT_SYSTEM}`,
      )
      .bind(userId)
      .first<OwnProfileRow>();

    return row ? rowToOwnProfile(row) : null;
  }

  /**
   * One statement. The row is inserted from `users`, so an unknown or `system`
   * user inserts nothing; on conflict only the fields present are assigned.
   *
   * Marks: a write that clears the phone assigns both marks `0` here, whatever
   * the input carries. A write that leaves the phone untouched assigns a mark
   * only while the stored row holds a number (a `SET` expression reads the row
   * as it was before the statement), so no interleaving of two writes can leave
   * a mark without a phone.
   */
  async upsert(userId: string, input: UpsertUserProfileInput): Promise<void> {
    const phoneGiven = input.phone !== undefined;
    const phone = input.phone ?? null;
    const clearing = phoneGiven && phone === null;
    // A fresh row has a number only when this write brings one.
    const hasNumber = phoneGiven && !clearing;
    const bit = (value: boolean | undefined): number => (value === true ? 1 : 0);

    const sets: string[] = [];
    const setValues: unknown[] = [];
    const assignMark = (column: string, value: boolean | undefined): void => {
      if (clearing) {
        sets.push(`${column} = 0`);
      } else if (value !== undefined) {
        sets.push(
          phoneGiven
            ? `${column} = ?`
            : `${column} = CASE WHEN user_profiles.phone IS NULL THEN 0 ELSE ? END`,
        );
        setValues.push(bit(value));
      }
    };

    if (phoneGiven) {
      sets.push('phone = ?');
      setValues.push(phone);
    }
    assignMark('phone_whatsapp', input.phoneWhatsapp);
    assignMark('phone_telegram', input.phoneTelegram);
    if (input.bio !== undefined) {
      sets.push('bio = ?');
      setValues.push(input.bio);
    }
    sets.push(`updated_at = datetime('now')`);

    await this.db
      .prepare(
        `INSERT INTO user_profiles (user_id, phone, phone_whatsapp, phone_telegram, bio)
         SELECT u.id, ?, ?, ?, ?
           FROM users u
          WHERE u.id = ? AND ${NOT_SYSTEM}
         ON CONFLICT (user_id) DO UPDATE SET ${sets.join(', ')}`,
      )
      .bind(
        phone,
        hasNumber ? bit(input.phoneWhatsapp) : 0,
        hasNumber ? bit(input.phoneTelegram) : 0,
        input.bio ?? '',
        userId,
        ...setValues,
      )
      .run();
  }

  /**
   * The public half of the read-only view. The column list is the privacy
   * rule: no `email`, no `phone`, no mark is selected here, so nothing mapped
   * from this row can carry one.
   */
  async getPublic(userId: string): Promise<PublicProfileRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT u.id, u.name,
                p.bio, p.avatar_key, p.avatar_type, p.avatar_size_bytes
           FROM users u
           LEFT JOIN user_profiles p ON p.user_id = u.id
          WHERE u.id = ? AND ${ACTIVE}`,
      )
      .bind(userId)
      .first<PublicProfileRow>();
    if (!row) return null;

    return {
      userId: row.id,
      name: row.name,
      bio: row.bio ?? '',
      avatar:
        row.avatar_key !== null
          ? { key: row.avatar_key, type: row.avatar_type ?? '', sizeBytes: row.avatar_size_bytes ?? 0 }
          : null,
    };
  }

  /**
   * The contact half, a statement of its own: it runs only when the controller
   * decided the caller may see it. It repeats the status filter rather than
   * trusting that `getPublic` ran first.
   */
  async getContact(userId: string): Promise<ProfileContactRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT u.email, p.phone, p.phone_whatsapp, p.phone_telegram
           FROM users u
           LEFT JOIN user_profiles p ON p.user_id = u.id
          WHERE u.id = ? AND ${ACTIVE}`,
      )
      .bind(userId)
      .first<ProfileContactRow>();
    if (!row) return null;

    return {
      email: row.email,
      phone: row.phone,
      phoneWhatsapp: row.phone_whatsapp === 1,
      phoneTelegram: row.phone_telegram === 1,
    };
  }

  // ── The photo (RFC 0031 section 6) ─────────────────────────────────────────
  //
  // Each method below is one D1 batch — a single transaction — holding the read
  // of the key about to be displaced and the one statement that writes. The
  // write decides by its own WHERE clause, never by that read, so two requests
  // racing on one row cannot both win; the read only names the object to delete.

  /**
   * The row is inserted from `users`, so an unknown or `system` user inserts
   * nothing. `updated_at` is left alone: a pending upload changes nothing a
   * reader of the profile can see.
   */
  async setPendingAvatar(
    userId: string,
    input: SetPendingAvatarInput,
  ): Promise<{ replacedPendingKey: string | null } | null> {
    const [before, write] = await this.db.batch<AvatarKeysRow>([
      this.db
        .prepare('SELECT avatar_key, avatar_pending_key FROM user_profiles WHERE user_id = ?')
        .bind(userId),
      this.db
        .prepare(
          `INSERT INTO user_profiles (user_id, avatar_pending_key, avatar_pending_type, avatar_pending_at)
           SELECT u.id, ?, ?, datetime('now')
             FROM users u
            WHERE u.id = ? AND ${NOT_SYSTEM}
           ON CONFLICT (user_id) DO UPDATE SET
             avatar_pending_key = excluded.avatar_pending_key,
             avatar_pending_type = excluded.avatar_pending_type,
             avatar_pending_at = excluded.avatar_pending_at`,
        )
        .bind(input.key, input.type, userId),
    ]);
    if ((write.meta.changes ?? 0) === 0) return null;
    return { replacedPendingKey: before.results[0]?.avatar_pending_key ?? null };
  }

  /**
   * The promotion is the single UPDATE: live slot filled from the pending one,
   * pending slot emptied, guarded on the pending key still being `pendingKey`.
   */
  async promotePendingAvatar(
    userId: string,
    pendingKey: string,
    sizeBytes: number,
  ): Promise<{ displacedKey: string | null } | null> {
    const [before, write] = await this.db.batch<AvatarKeysRow>([
      this.db
        .prepare(
          'SELECT avatar_key, avatar_pending_key FROM user_profiles WHERE user_id = ? AND avatar_pending_key = ?',
        )
        .bind(userId, pendingKey),
      this.db
        .prepare(
          `UPDATE user_profiles
              SET avatar_key = avatar_pending_key,
                  avatar_type = avatar_pending_type,
                  avatar_size_bytes = ?,
                  avatar_pending_key = NULL,
                  avatar_pending_type = NULL,
                  avatar_pending_at = NULL,
                  updated_at = datetime('now')
            WHERE user_id = ? AND avatar_pending_key = ?`,
        )
        .bind(sizeBytes, userId, pendingKey),
    ]);
    if ((write.meta.changes ?? 0) === 0) return null;
    return { displacedKey: before.results[0]?.avatar_key ?? null };
  }

  async clearAvatar(userId: string, scope: ClearAvatarScope): Promise<string[]> {
    if (scope.scope === 'pending') {
      const write = await this.db
        .prepare(
          `UPDATE user_profiles
              SET avatar_pending_key = NULL, avatar_pending_type = NULL, avatar_pending_at = NULL
            WHERE user_id = ? AND avatar_pending_key = ?`,
        )
        .bind(userId, scope.key)
        .run();
      return (write.meta.changes ?? 0) > 0 ? [scope.key] : [];
    }

    const [before, write] = await this.db.batch<AvatarKeysRow>([
      this.db
        .prepare(
          `SELECT avatar_key, avatar_pending_key FROM user_profiles
            WHERE user_id = ? AND (avatar_key IS NOT NULL OR avatar_pending_key IS NOT NULL)`,
        )
        .bind(userId),
      this.db
        .prepare(
          `UPDATE user_profiles
              SET avatar_key = NULL, avatar_type = NULL, avatar_size_bytes = NULL,
                  avatar_pending_key = NULL, avatar_pending_type = NULL, avatar_pending_at = NULL,
                  updated_at = datetime('now')
            WHERE user_id = ? AND (avatar_key IS NOT NULL OR avatar_pending_key IS NOT NULL)`,
        )
        .bind(userId),
    ]);
    if ((write.meta.changes ?? 0) === 0) return [];
    const row = before.results[0];
    return [row?.avatar_key, row?.avatar_pending_key].filter((key): key is string => typeof key === 'string');
  }

  /** A pending key with no timestamp cannot be aged, so it counts as stale. */
  async listStalePending(olderThanHours: number, limit: number): Promise<StalePendingAvatar[]> {
    const { results } = await this.db
      .prepare(
        `SELECT user_id, avatar_pending_key
           FROM user_profiles
          WHERE avatar_pending_key IS NOT NULL
            AND (avatar_pending_at IS NULL OR datetime(avatar_pending_at) < datetime('now', ?))
          ORDER BY avatar_pending_at ASC, user_id ASC
          LIMIT ?`,
      )
      .bind(
        `-${Math.max(0, olderThanHours)} hours`,
        Math.min(Math.max(1, Math.trunc(limit) || 1), STALE_PENDING_MAX),
      )
      .all<{ user_id: string; avatar_pending_key: string }>();
    return results.map((row) => ({ userId: row.user_id, key: row.avatar_pending_key }));
  }
}
