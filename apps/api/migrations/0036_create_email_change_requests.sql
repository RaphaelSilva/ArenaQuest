-- Migration 0036: e-mail change requests (RFC 0031 §8)
-- A change of the sign-in e-mail is a request confirmed through a link mailed
-- to the new address; `users.email` is rewritten only when the link is opened.
-- The plaintext token is never stored; only its SHA-256 hex digest is persisted
-- (the shape of `password_reset_tokens`, migration 0012).
-- Additive: one new table and its index, no backfill. Rollback: drop the table.

CREATE TABLE IF NOT EXISTS email_change_requests (
  token_hash   TEXT    NOT NULL PRIMARY KEY,
  user_id      TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_email    TEXT    NOT NULL,
  expires_at   INTEGER NOT NULL,
  consumed_at  INTEGER,
  created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_change_requests_user_id
  ON email_change_requests (user_id);
