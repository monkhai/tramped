-- Run as the migration owner. Each deployment environment has its own database.
CREATE TABLE boards (
  id text PRIMARY KEY,
  platform text NOT NULL CHECK (platform IN ('web','ios')),
  event text NOT NULL CHECK (event IN ('trampoline','dmt')),
  rules integer NOT NULL CHECK (rules > 0),
  enabled boolean NOT NULL DEFAULT false,
  review_at integer NOT NULL CHECK (review_at > 0),
  UNIQUE (platform, event, rules)
);
INSERT INTO boards (id,platform,event,rules,enabled,review_at) VALUES
  ('web-trampoline-1','web','trampoline',1,true,4200),
  ('web-dmt-1','web','dmt',1,true,1400),
  ('ios-trampoline-1','ios','trampoline',1,false,4200),
  ('ios-dmt-1','ios','dmt',1,false,1400);

-- One discoverable passkey per player. Only nickname is public.
CREATE TABLE players (
  id uuid PRIMARY KEY,
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 2 AND 16),
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL CHECK (counter >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX players_name ON players (lower(nickname));

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash bytea NOT NULL UNIQUE,
  player_id uuid REFERENCES players,
  challenge jsonb,
  challenge_until timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE rate_limits (
  subject bytea NOT NULL,
  minute timestamptz NOT NULL DEFAULT date_trunc('minute', now()),
  hits integer NOT NULL DEFAULT 1,
  PRIMARY KEY (minute, subject)
);

CREATE TABLE runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id text NOT NULL REFERENCES boards,
  engine_build text NOT NULL,
  session_id uuid NOT NULL,
  player_id uuid REFERENCES players,
  state text NOT NULL CHECK (state IN ('ready','live','incomplete','verified','review','published','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '25 seconds',
  finished_at timestamptz,
  published_at timestamptz,
  points integer CHECK (points BETWEEN 1 AND 10000),
  parts jsonb,
  reason text,
  replay jsonb,
  fingerprint bytea,
  review_reason text,
  reviewed_at timestamptz,
  CHECK (state NOT IN ('verified','review','published','revoked') OR
    (points IS NOT NULL AND parts IS NOT NULL AND finished_at IS NOT NULL AND fingerprint IS NOT NULL)),
  CHECK (state NOT IN ('review','published','revoked') OR player_id IS NOT NULL),
  CHECK (state <> 'published' OR published_at IS NOT NULL),
  UNIQUE (board_id,player_id,id,points,finished_at)
);
CREATE UNIQUE INDEX active_session ON runs (session_id) WHERE state IN ('ready','live');
CREATE UNIQUE INDEX active_player ON runs (player_id) WHERE state IN ('ready','live');
CREATE INDEX recent_results ON runs (session_id,board_id,finished_at DESC);
CREATE INDEX player_results ON runs (board_id,player_id,points DESC,finished_at,id) WHERE state='published';
CREATE INDEX review_queue ON runs (finished_at) WHERE state='review';
CREATE INDEX same_replay ON runs (board_id,fingerprint) WHERE state IN ('review','published','revoked');
CREATE INDEX run_expiry ON runs (expires_at) WHERE state IN ('ready','live','incomplete','verified');
CREATE INDEX replay_expiry ON runs (finished_at) WHERE replay IS NOT NULL;

CREATE TABLE leaderboard_bests (
  board_id text NOT NULL,
  player_id uuid NOT NULL,
  run_id uuid NOT NULL,
  points integer NOT NULL,
  finished_at timestamptz NOT NULL,
  PRIMARY KEY (board_id,player_id),
  FOREIGN KEY (board_id,player_id,run_id,points,finished_at)
    REFERENCES runs(board_id,player_id,id,points,finished_at)
);
CREATE INDEX board_order ON leaderboard_bests(board_id,points DESC,finished_at,player_id);
