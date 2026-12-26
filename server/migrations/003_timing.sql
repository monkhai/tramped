-- Bound comparisons to recent recordings of the same control sequence.
-- The exact fingerprint remains useful after private recordings expire.
ALTER TABLE runs ADD COLUMN control_pattern bytea;
CREATE INDEX comparable_controls ON runs (board_id,control_pattern,finished_at DESC)
  WHERE control_pattern IS NOT NULL AND replay IS NOT NULL AND state IN ('review','published','revoked');
