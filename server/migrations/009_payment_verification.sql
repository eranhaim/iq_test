-- What the provider returned when the checkout was created, so a payment can
-- be verified against it (payment page request, provider-side customer).
ALTER TABLE checkouts
  ADD COLUMN provider_session_ref text,
  ADD COLUMN provider_customer_ref text;

-- For providers without idempotent refunds: a refund attempt is recorded
-- before the provider is called and never sent twice.
ALTER TABLE payments ADD COLUMN refund_attempted_at timestamptz;
