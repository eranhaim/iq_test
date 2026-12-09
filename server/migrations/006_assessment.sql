-- The reasoning assessment (60 items, six domains). Replaces the legacy
-- 40-question quiz for new attempts. Legacy rows in quiz_attempts are kept
-- as they are (kind 'legacy_iq', their stored IQ is never recalculated).

-- A finished attempt of either kind is a quiz_attempts row, so the existing
-- funnel (email, checkout, unlock, account) works for both.
ALTER TABLE quiz_attempts
  ADD COLUMN kind               text NOT NULL DEFAULT 'legacy_iq'
                                CHECK (kind IN ('legacy_iq', 'reasoning')),
  ADD COLUMN assessment_version text,
  ADD COLUMN content_hash       text,
  ADD COLUMN domain_scores      jsonb,
  ADD COLUMN invalid_count      int;

-- One in-progress (or finished) assessment session. The item order, the
-- choice order per item and the language are fixed when it starts.
CREATE TABLE assessment_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_session_id text NOT NULL,
  visitor_id        text NOT NULL,
  user_id           uuid REFERENCES users(id) ON DELETE SET NULL,
  version           text NOT NULL,
  content_hash      text NOT NULL,
  lang              text NOT NULL,
  item_order        jsonb NOT NULL,           -- ["IQS-LOG-01", ...]
  choice_orders     jsonb NOT NULL,           -- {"IQS-LOG-01": ["C","A","D","B"], ...}
  position          int  NOT NULL DEFAULT 0,  -- index into item_order of the current item
  status            text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'completed', 'abandoned')),
  end_reason        text,
  attempt_id        uuid REFERENCES quiz_attempts(id) ON DELETE SET NULL,
  started_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  completed_at      timestamptz,
  UNIQUE (visitor_id, client_session_id)
);
CREATE INDEX assessment_sessions_visitor_idx ON assessment_sessions (visitor_id, status);
CREATE INDEX assessment_sessions_user_idx ON assessment_sessions (user_id, status);

-- One row per item that was reached. The first answer counts; an item can be
-- invalidated instead (a memory exposure that was interrupted) and is then
-- left out of the denominator.
CREATE TABLE assessment_responses (
  session_id            uuid NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
  item_id               text NOT NULL,
  position              int  NOT NULL,
  status                text NOT NULL DEFAULT 'presented'
                        CHECK (status IN ('presented', 'exposing', 'answerable', 'answered', 'invalid')),
  choice_id             text,
  correct               boolean,
  invalid_reason        text,
  presented_at          timestamptz NOT NULL,
  exposure_started_at   timestamptz,
  exposure_completed_at timestamptz,
  answered_at           timestamptz,
  PRIMARY KEY (session_id, item_id)
);
