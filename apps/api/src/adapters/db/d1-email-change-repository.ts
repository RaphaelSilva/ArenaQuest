import type {
  EmailChangeConsumeResult,
  IEmailChangeRepository,
  PendingEmailChange,
} from '@arenaquest/shared/ports';
import { sha256Hex } from './hash';

interface RequestRow {
  token_hash: string;
  user_id: string;
  new_email: string;
  expires_at: number;
  consumed_at: number | null;
}

/** `email_change_requests` (migration 0036): the shape of `password_reset_tokens` plus the address asked for. */
export class D1EmailChangeRepository implements IEmailChangeRepository {
  constructor(private readonly db: D1Database) {}

  async create(input: { plainToken: string; userId: string; newEmail: string; expiresAt: Date }): Promise<void> {
    const tokenHash = await sha256Hex(input.plainToken);
    // One batch, so one transaction: the earlier link dies with the new row's birth.
    await this.db.batch([
      this.db.prepare('DELETE FROM email_change_requests WHERE user_id = ?').bind(input.userId),
      this.db
        .prepare(
          `INSERT INTO email_change_requests (token_hash, user_id, new_email, expires_at, consumed_at, created_at)
           VALUES (?, ?, ?, ?, NULL, ?)`,
        )
        .bind(tokenHash, input.userId, input.newEmail, input.expiresAt.getTime(), Date.now()),
    ]);
  }

  async findPendingForUser(userId: string, now: Date): Promise<PendingEmailChange | null> {
    const row = await this.db
      .prepare(
        `SELECT new_email, expires_at
           FROM email_change_requests
          WHERE user_id = ? AND consumed_at IS NULL AND expires_at > ?
          ORDER BY created_at DESC
          LIMIT 1`,
      )
      .bind(userId, now.getTime())
      .first<Pick<RequestRow, 'new_email' | 'expires_at'>>();
    if (!row) return null;
    return { newEmail: row.new_email, expiresAt: new Date(row.expires_at) };
  }

  async consumeByPlainToken(plainToken: string): Promise<EmailChangeConsumeResult> {
    const tokenHash = await sha256Hex(plainToken);
    const now = Date.now();

    const row = await this.db
      .prepare(
        `SELECT token_hash, user_id, new_email, expires_at, consumed_at
           FROM email_change_requests
          WHERE token_hash = ?`,
      )
      .bind(tokenHash)
      .first<RequestRow>();

    if (!row) return { outcome: 'invalid' };
    if (row.consumed_at !== null) return { outcome: 'already_used' };
    if (row.expires_at <= now) return { outcome: 'expired' };

    // Atomic claim: a concurrent request may have taken it since the SELECT.
    const claim = await this.db
      .prepare(
        `UPDATE email_change_requests
            SET consumed_at = ?
          WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?
          RETURNING user_id, new_email`,
      )
      .bind(now, tokenHash, now)
      .first<Pick<RequestRow, 'user_id' | 'new_email'>>();

    if (!claim) return { outcome: 'already_used' };
    return { outcome: 'consumed', userId: claim.user_id, newEmail: claim.new_email };
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.db.prepare('DELETE FROM email_change_requests WHERE user_id = ?').bind(userId).run();
  }
}
