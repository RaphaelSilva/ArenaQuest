-- Migration 0035: user profiles
-- Milestone 35 — User profile page (Task 01)
-- Derived from RFC 0031 section 4. Purely additive: it creates one table and
-- issues no ALTER, DROP or UPDATE against any table that existed before it.
-- No backfill: a user with no row here reads as an empty profile (reads LEFT
-- JOIN and never insert; the row is created on the first write).
-- Rollback is dropping the table.
-- Apply locally with: make db-migrate-local

-- One row per user. `name` and `email` stay on `users`.
--   phone                digits only, 10 to 15, or NULL
--   phone_whatsapp       where the number answers; meaningless without a phone,
--   phone_telegram       so a write that leaves phone empty stores both as 0
--   bio                  Markdown source, sanitised, at most 500 characters
--   avatar_key/type/size the live photo, or NULL (unused until Task 07)
--   avatar_pending_*     an upload presigned but not finalized (Task 07)
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id             TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone               TEXT,
  phone_whatsapp      INTEGER NOT NULL DEFAULT 0 CHECK (phone_whatsapp IN (0, 1)),
  phone_telegram      INTEGER NOT NULL DEFAULT 0 CHECK (phone_telegram IN (0, 1)),
  bio                 TEXT NOT NULL DEFAULT '',
  avatar_key          TEXT,
  avatar_type         TEXT,
  avatar_size_bytes   INTEGER,
  avatar_pending_key  TEXT,
  avatar_pending_type TEXT,
  avatar_pending_at   TEXT,
  updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
);
