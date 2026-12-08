-- Users sign in with a one-time email code; no passwords are stored.
CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL,
  name           text,
  role           text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  lang           text,
  first_visitor_id text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at  timestamptz
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

-- Only a hash of each code is stored.
CREATE TABLE login_codes (
  id          bigserial PRIMARY KEY,
  email       text NOT NULL,
  code_hash   text NOT NULL,
  attempts    int  NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  ip          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_codes_email_idx ON login_codes (lower(email), created_at DESC);

-- The session cookie holds a random token; only its SHA-256 lives here.
CREATE TABLE sessions (
  token_hash   text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent   text,
  ip           text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- Analytics. visitor_id is an anonymous cookie set on first visit, linked to
-- user_id once that visitor signs in.
CREATE TABLE events (
  id          bigserial PRIMARY KEY,
  visitor_id  text NOT NULL,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  name        text NOT NULL,
  path        text,
  props       jsonb NOT NULL DEFAULT '{}'::jsonb,
  country     text,
  referrer    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_name_time_idx ON events (name, created_at);
CREATE INDEX events_visitor_idx   ON events (visitor_id);
CREATE INDEX events_user_idx      ON events (user_id);

CREATE TABLE quiz_attempts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id       text NOT NULL,
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  answers          jsonb NOT NULL,
  correct          int   NOT NULL,
  total            int   NOT NULL,
  duration_seconds int,
  lang             text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quiz_attempts_user_idx    ON quiz_attempts (user_id);
CREATE INDEX quiz_attempts_visitor_idx ON quiz_attempts (visitor_id);

-- A user has at most one current subscription row; history lives in payments.
CREATE TABLE subscriptions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status             text NOT NULL CHECK (status IN ('pending', 'active', 'past_due', 'canceled')),
  plan               text NOT NULL DEFAULT 'monthly',
  provider           text NOT NULL,           -- 'upay', 'manual', ...
  provider_ref       text,                    -- the provider's standing-order / token id
  current_period_end timestamptz,
  started_at         timestamptz NOT NULL DEFAULT now(),
  canceled_at        timestamptz,
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX subscriptions_user_key ON subscriptions (user_id);

-- Every notification a payment provider sends is kept, verified or not.
-- Revenue reports only count status = 'paid'.
CREATE TABLE payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  subscription_id  uuid REFERENCES subscriptions(id) ON DELETE SET NULL,
  provider         text NOT NULL,
  provider_txn_id  text,
  amount_agorot    int,                       -- 3 ILS = 300
  currency         text NOT NULL DEFAULT 'ILS',
  status           text NOT NULL CHECK (status IN ('unverified', 'paid', 'failed', 'refunded')),
  raw              jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payments_provider_txn_key ON payments (provider, provider_txn_id)
  WHERE provider_txn_id IS NOT NULL;
CREATE INDEX payments_status_time_idx ON payments (status, created_at);
