-- Provider-independent billing: 3 ILS today -> 7 days of premium -> 60 ILS a month.
-- Amounts are in minor units (agorot for ILS).

-- Checkouts: one row per "Pay" click, with the consent the buyer gave.
ALTER TABLE checkouts RENAME COLUMN amount_cents TO amount_minor;
ALTER TABLE checkouts
  ADD COLUMN status               text NOT NULL DEFAULT 'pending'
                                  CHECK (status IN ('pending', 'paid', 'failed')),
  ADD COLUMN provider             text,
  ADD COLUMN renewal_amount_minor int,
  ADD COLUMN paid_at              timestamptz,
  ADD COLUMN lang                 text,
  ADD COLUMN consent_version      text,
  ADD COLUMN consent_text         text,
  ADD COLUMN consent_at           timestamptz,
  ADD COLUMN consent_ip           text,
  ADD COLUMN consent_user_agent   text;
CREATE INDEX checkouts_attempt_idx ON checkouts (attempt_id);

-- Subscriptions: the full lifecycle.
--   trialing  : paid 3 ILS, inside the 7 introductory days
--   active    : at least one 60 ILS renewal paid
--   past_due  : a renewal failed; retries are scheduled, no premium access
--   canceled  : the member canceled and the paid period has ended
--   expired   : renewals kept failing, or a manual grant ran out
-- "Cancellation pending" is trialing/active with cancel_at_period_end = true.
ALTER TABLE subscriptions DROP CONSTRAINT subscriptions_status_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN ('pending', 'trialing', 'active', 'past_due', 'canceled', 'expired'));
ALTER TABLE subscriptions
  ADD COLUMN currency             text NOT NULL DEFAULT 'ILS',
  ADD COLUMN renewal_amount_minor int,
  ADD COLUMN anchor_at            timestamptz,  -- first renewal date; later periods are whole months from it
  ADD COLUMN renewal_count        int NOT NULL DEFAULT 0,
  ADD COLUMN next_charge_at       timestamptz,  -- null = nothing will be charged
  ADD COLUMN failed_attempts      int NOT NULL DEFAULT 0,
  ADD COLUMN cancel_at_period_end boolean NOT NULL DEFAULT false,
  ADD COLUMN reminder_sent_for    timestamptz,  -- the next_charge_at the last reminder was about
  ADD COLUMN ended_at             timestamptz,
  ADD COLUMN checkout_id          uuid REFERENCES checkouts(id) ON DELETE SET NULL;
CREATE INDEX subscriptions_due_idx ON subscriptions (next_charge_at)
  WHERE next_charge_at IS NOT NULL;

-- Payments: every provider event and every charge we start.
ALTER TABLE payments DROP CONSTRAINT payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check
  CHECK (status IN ('unverified', 'pending', 'paid', 'failed', 'rejected', 'refunded'));
ALTER TABLE payments
  ADD COLUMN kind            text CHECK (kind IN ('initial', 'renewal')),
  ADD COLUMN checkout_id     uuid REFERENCES checkouts(id) ON DELETE SET NULL,
  ADD COLUMN idempotency_key text,
  ADD COLUMN failure_reason  text,
  ADD COLUMN needs_refund    boolean NOT NULL DEFAULT false,
  ADD COLUMN period_end      timestamptz,
  ADD COLUMN updated_at      timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX payments_idempotency_key ON payments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- A purchased result belongs to its owner for good, separately from premium access.
ALTER TABLE quiz_attempts
  ADD COLUMN unlocked_at          timestamptz,
  ADD COLUMN unlocked_by_checkout uuid REFERENCES checkouts(id) ON DELETE SET NULL,
  ADD COLUMN key_version          int NOT NULL DEFAULT 1;

-- Transactional emails. Delivery is mocked for now: rows are the outbox.
CREATE TABLE email_outbox (
  id          bigserial PRIMARY KEY,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  to_email    text NOT NULL,
  template    text NOT NULL,
  lang        text,
  subject     text NOT NULL,
  body        text NOT NULL,
  dedupe_key  text UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
