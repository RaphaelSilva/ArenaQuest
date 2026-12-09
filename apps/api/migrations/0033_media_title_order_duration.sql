-- Migration: 0033_media_title_order_duration
-- RFC 0028 §7 (milestone 32, Task 05): a media record gains what a playlist
-- needs — an optional title, an explicit position within its topic and an
-- optional duration.
-- Additive only. Rollback: drop idx_media_topic_order and the three columns.

-- NULL = fall back to the file name
ALTER TABLE media ADD COLUMN title TEXT;
ALTER TABLE media ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
-- NULL = unknown
ALTER TABLE media ADD COLUMN duration_seconds INTEGER;

-- Backfill: the order the API returned so far (oldest first, id as the
-- tie-breaker) becomes the explicit order, with consecutive positions per topic.
UPDATE media SET sort_order = (
  SELECT COUNT(*) FROM media AS m2
  WHERE m2.topic_node_id = media.topic_node_id
    AND (m2.created_at < media.created_at
         OR (m2.created_at = media.created_at AND m2.id < media.id))
);

CREATE INDEX IF NOT EXISTS idx_media_topic_order ON media (topic_node_id, sort_order);
