-- Two ways a provider can bill renewals, and no database locks held while a
-- provider is called. See docs/billing.md.

-- merchant: this server charges a saved payment-method token each period.
-- provider: the provider runs the subscription and notifies us of renewals;
--           cancelling must also cancel it at the provider.
ALTER TABLE subscriptions
  ADD COLUMN billing_mode             text NOT NULL DEFAULT 'merchant'
                                      CHECK (billing_mode IN ('merchant', 'provider')),
  ADD COLUMN provider_subscription_id text,
  -- Cancelled here, not yet confirmed by the provider (provider mode). Retried.
  ADD COLUMN provider_cancel_pending  boolean NOT NULL DEFAULT false,
  -- A renewal charge claimed and possibly in flight at the provider (merchant mode).
  ADD COLUMN charging_payment_id      uuid REFERENCES payments(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX subscriptions_provider_sub_key ON subscriptions (provider, provider_subscription_id)
  WHERE provider_subscription_id IS NOT NULL;

-- Payments taken after a confirmed cancellation are refunded automatically.
ALTER TABLE payments
  ADD COLUMN auto_refund   boolean NOT NULL DEFAULT false,
  ADD COLUMN refund_txn_id text,
  ADD COLUMN refunded_at   timestamptz;
CREATE INDEX payments_auto_refund_idx ON payments (id) WHERE auto_refund AND needs_refund;
