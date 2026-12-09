-- Delivery tracking for queued emails. "accepted" means the sending service
-- took the message; nothing here claims it reached the inbox.
ALTER TABLE email_outbox
  ADD COLUMN status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'accepted', 'failed', 'abandoned')),
  ADD COLUMN attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN next_attempt_at timestamptz DEFAULT now(),
  ADD COLUMN claimed_at timestamptz,
  ADD COLUMN last_error text,
  ADD COLUMN provider_message_id text;

-- Rows written before this migration were never sent by any worker.
UPDATE email_outbox SET status = 'queued' WHERE sent_at IS NULL;
UPDATE email_outbox SET status = 'accepted' WHERE sent_at IS NOT NULL;

CREATE INDEX email_outbox_due ON email_outbox (next_attempt_at) WHERE status IN ('queued', 'failed');
