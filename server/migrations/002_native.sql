-- An App Attest key identifies one installation. The player only picks a
-- public name when first posting. Keep name uniqueness local to each platform.
ALTER TABLE players ADD COLUMN platform text NOT NULL DEFAULT 'web' CHECK (platform IN ('web','ios'));
ALTER TABLE players ALTER COLUMN nickname DROP NOT NULL;
ALTER TABLE players ADD CONSTRAINT named_web_player CHECK (platform='ios' OR nickname IS NOT NULL);
ALTER TABLE players ADD CONSTRAINT platform_credential CHECK ((platform='ios')=(credential_id LIKE 'ios:%'));
DROP INDEX players_name;
CREATE UNIQUE INDEX players_name ON players(platform,lower(nickname));

CREATE TABLE app_challenges (
  digest bytea PRIMARY KEY,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '3 minutes'
);
CREATE INDEX app_expiry ON app_challenges(expires_at);
CREATE INDEX player_sessions ON sessions(player_id);

-- Only the migration owner can open native posting after device validation.
-- The existing iOS boards stay disabled. Web permissions are unaffected.
