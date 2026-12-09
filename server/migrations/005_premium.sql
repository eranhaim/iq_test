-- Premium training games: rounds, levels and daily workouts. See docs/premium.md.

-- The level a user plays each game at. A manual level choice (or accepting a
-- suggestion) moves streak_started_at, so earlier rounds stop counting toward
-- the next suggestion.
CREATE TABLE game_levels (
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game              text NOT NULL,
  mode              text NOT NULL DEFAULT 'standard',
  level             smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  streak_started_at timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game, mode)
);

-- One workout per user per local (Asia/Jerusalem) day; day_number cycles 1..7.
CREATE TABLE workouts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date        date NOT NULL,
  day_number        smallint NOT NULL CHECK (day_number BETWEEN 1 AND 7),
  created_at        timestamptz NOT NULL DEFAULT now(),
  started_at        timestamptz,
  completed_at      timestamptz,
  finished_early_at timestamptz,
  UNIQUE (user_id, local_date)
);

CREATE TABLE workout_items (
  workout_id         uuid NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  position           smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
  game               text NOT NULL,
  planned_game       text NOT NULL,
  completed_round_id uuid,
  completed_at       timestamptz,
  PRIMARY KEY (workout_id, position)
);

-- A round is the scored unit. Its content is stored (and can be rebuilt from
-- game, level, seed and content_version). kind: scored rounds count toward
-- history and suggestions; tutorial (guided example) and practice (replay
-- after the solution was shown) never do. A void round (interrupted or
-- cancelled) is not a failure and has no score.
CREATE TABLE game_rounds (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_round_id  text NOT NULL,
  game             text NOT NULL,
  level            smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  mode             text NOT NULL DEFAULT 'standard',
  kind             text NOT NULL CHECK (kind IN ('scored', 'tutorial', 'practice')),
  scoring_version  smallint NOT NULL,
  content_version  smallint NOT NULL,
  seed             text NOT NULL,
  source           text NOT NULL CHECK (source IN ('generated', 'fallback', 'reference', 'replay')),
  item             jsonb NOT NULL,
  practice_of      uuid REFERENCES game_rounds(id) ON DELETE SET NULL,
  workout_id       uuid REFERENCES workouts(id) ON DELETE SET NULL,
  workout_position smallint,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'void')),
  void_reason      text CHECK (void_reason IN ('interrupted', 'cancelled')),
  draft            jsonb,
  input_method     text CHECK (input_method IN ('touch', 'mouse', 'keyboard', 'pen')),
  response         jsonb,
  points           double precision,
  max_points       double precision,
  raw              double precision CHECK (raw BETWEEN 0 AND 1),
  extra_ok         boolean,
  details          jsonb,
  recommendation   jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz,
  UNIQUE (user_id, client_round_id),
  CHECK (status <> 'completed' OR (raw IS NOT NULL AND completed_at IS NOT NULL))
);
CREATE INDEX game_rounds_history_idx ON game_rounds (user_id, game, mode, level, completed_at)
  WHERE status = 'completed' AND kind = 'scored';
CREATE INDEX game_rounds_workout_idx ON game_rounds (workout_id) WHERE workout_id IS NOT NULL;
