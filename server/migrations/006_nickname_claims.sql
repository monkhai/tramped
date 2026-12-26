-- One-time reset of the pre-launch guest boards. Keep the active board
-- switches, review thresholds and registered App Attest installations.
DELETE FROM leaderboard_bests;
DELETE FROM runs;
DELETE FROM sessions;
DELETE FROM boards WHERE rules=1;
DROP TABLE players;

-- A first-time guest uses its session ID as the entrant. Later sessions
-- point to that same entrant after proving possession of the browser secret.
ALTER TABLE sessions
  ADD COLUMN guest_id uuid,
  ADD COLUMN browser_hash bytea,
  ADD CONSTRAINT guest_platform CHECK (
    (installation_id IS NOT NULL AND guest_id IS NULL AND browser_hash IS NULL)
    OR (installation_id IS NULL AND browser_hash IS NOT NULL AND octet_length(browser_hash)=32)
  );

-- Both games and platforms share one namespace. Native installations use
-- their existing device key and never receive a browser secret.
CREATE TABLE nickname_claims (
  entrant_id uuid PRIMARY KEY,
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 2 AND 16),
  name_key text COLLATE "C" NOT NULL CONSTRAINT nickname_unique UNIQUE,
  browser_hash bytea UNIQUE CHECK (octet_length(browser_hash)=32),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX nickname_expiry ON nickname_claims(expires_at);
ALTER TABLE leaderboard_bests ADD FOREIGN KEY (entrant_id)
  REFERENCES nickname_claims(entrant_id) ON DELETE CASCADE;

-- Use the same active set for top ten, record review and post receipts.
-- An expired name leaves the board even before the next cleanup runs.
CREATE VIEW active_bests AS
  SELECT b.*, n.nickname FROM leaderboard_bests b
  JOIN nickname_claims n USING (entrant_id)
  WHERE n.expires_at > now();
