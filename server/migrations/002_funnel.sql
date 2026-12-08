-- Post-quiz funnel: estimated IQ and the email given before checkout.
ALTER TABLE quiz_attempts
  ADD COLUMN iq    int,
  ADD COLUMN email text;
CREATE INDEX quiz_attempts_email_idx ON quiz_attempts (lower(email));

-- One row per click on "Pay". `ref` travels to UPay inside paymentdetails so
-- a payment notification can be matched back to the visitor and email.
CREATE TABLE checkouts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref           text NOT NULL UNIQUE,
  visitor_id    text NOT NULL,
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  attempt_id    uuid REFERENCES quiz_attempts(id) ON DELETE SET NULL,
  email         text,
  amount_cents  int  NOT NULL,
  currency      text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
