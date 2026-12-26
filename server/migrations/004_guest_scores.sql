-- The public label belongs to a single submitted result. Preserve any
-- published preview scores without carrying a login into the new API.
ALTER TABLE runs ADD COLUMN nickname text CHECK (char_length(nickname) BETWEEN 2 AND 16);
UPDATE runs r SET nickname=p.nickname FROM players p
  WHERE r.player_id=p.id AND r.state IN ('review','published','revoked');
ALTER TABLE runs ADD CONSTRAINT submitted_name
  CHECK (state NOT IN ('review','published','revoked') OR nickname IS NOT NULL);
ALTER TABLE runs ADD COLUMN ticket_hash bytea;

-- Only iOS needs a persistent key, for App Attest counter verification.
-- The legacy players table stays outside the API role's grants.
CREATE TABLE app_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_id text UNIQUE NOT NULL,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0)
);
INSERT INTO app_installations(id,key_id,public_key,counter)
  SELECT id,substring(credential_id FROM 5),public_key,counter FROM players WHERE platform='ios';

-- Retire old sessions. Neither a stored login nor a prior verification
-- grants the ability to submit a score through the guest flow.
UPDATE sessions SET expires_at=least(expires_at,now()),player_id=NULL,challenge=NULL,challenge_until=NULL;
ALTER TABLE sessions DROP CONSTRAINT sessions_player_id_fkey;
ALTER TABLE sessions RENAME COLUMN player_id TO installation_id;
ALTER TABLE sessions ADD FOREIGN KEY (installation_id) REFERENCES app_installations;
ALTER TABLE sessions DROP COLUMN challenge, DROP COLUMN challenge_until;
ALTER INDEX player_sessions RENAME TO installation_sessions;

-- One board slot per short-lived Web session or attested iOS installation.
-- Keep the composite foreign key tying each best to its exact scored run.
ALTER TABLE runs DROP CONSTRAINT runs_player_id_fkey;
ALTER TABLE runs RENAME COLUMN player_id TO entrant_id;
ALTER TABLE leaderboard_bests RENAME COLUMN player_id TO entrant_id;
ALTER INDEX active_player RENAME TO active_entrant;
ALTER INDEX player_results RENAME TO entrant_results;

-- Keep the hot dismissal and cleanup paths bounded by open cards.
CREATE INDEX guest_cards ON runs(entrant_id) WHERE state='verified';
CREATE INDEX ticket_expiry ON runs(expires_at) WHERE ticket_hash IS NOT NULL;
