/**
 * Sends queued emails from email_outbox through a transport.
 *
 *   queued --claim--> sending --accepted by transport--> accepted
 *                        \--error--> failed --(backoff)--> sending ...
 *                                      \--after MAX_ATTEMPTS--> abandoned
 *
 * Rows are claimed in one short statement (SKIP LOCKED) and the transport is
 * called outside any transaction, so no lock is held during a remote call.
 * A row stuck in "sending" (the worker died mid-send) is reclaimed after
 * STALE_MS; the transport receives the stable idempotency key
 * `outbox-<id>` so a real provider can drop the duplicate.
 *
 * "accepted" only means the transport took the message. Nothing here
 * records or claims delivery to the inbox.
 */
import { clock } from "../clock.js";

export const MAX_ATTEMPTS = 5;
export const STALE_MS = 15 * 60 * 1000;
/** Wait before attempt n+1 after n failed attempts: 1, 5, 30, 120 minutes. */
export const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000, 120 * 60_000];

export async function deliverDue(sql, transport, { limit = 20 } = {}) {
  const now = clock.now();
  const stale = new Date(now.getTime() - STALE_MS);
  const rows = await sql`
    UPDATE email_outbox SET status = 'sending', attempts = attempts + 1, claimed_at = ${now}
    WHERE id IN (
      SELECT id FROM email_outbox
      WHERE (status IN ('queued', 'failed') AND next_attempt_at <= ${now})
         OR (status = 'sending' AND claimed_at < ${stale})
      ORDER BY id
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED)
    RETURNING id, to_email, subject, body, lang, template, attempts`;

  const results = { accepted: 0, failed: 0, abandoned: 0 };
  for (const row of rows) {
    try {
      const { id } = await transport.send({
        to: row.to_email,
        subject: row.subject,
        text: row.body,
        lang: row.lang,
        idempotencyKey: `outbox-${row.id}`,
      });
      await sql`
        UPDATE email_outbox
        SET status = 'accepted', sent_at = ${clock.now()}, provider_message_id = ${id ?? null}, last_error = NULL
        WHERE id = ${row.id} AND status = 'sending'`;
      results.accepted++;
    } catch (err) {
      const message = String(err?.message || err).slice(0, 500);
      if (row.attempts >= MAX_ATTEMPTS) {
        await sql`
          UPDATE email_outbox SET status = 'abandoned', last_error = ${message}, next_attempt_at = NULL
          WHERE id = ${row.id}`;
        results.abandoned++;
      } else {
        const wait = BACKOFF_MS[Math.min(row.attempts - 1, BACKOFF_MS.length - 1)];
        await sql`
          UPDATE email_outbox
          SET status = 'failed', last_error = ${message}, next_attempt_at = ${new Date(clock.now().getTime() + wait)}
          WHERE id = ${row.id}`;
        results.failed++;
      }
    }
  }
  return results;
}

/**
 * Development and test transport: keeps messages in memory and never sends
 * anything. `failNext(n)` makes the next n sends throw.
 */
export function mockTransport() {
  const sent = [];
  let failures = 0;
  return {
    sent,
    failNext(n = 1) {
      failures = n;
    },
    async send(message) {
      if (failures > 0) {
        failures--;
        throw new Error("mock transport: simulated failure");
      }
      sent.push(message);
      return { id: `mock-${sent.length}` };
    },
  };
}
