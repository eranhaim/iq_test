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
        html: toHtml(row.body, row.lang),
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
      // A permanent error (bad address, unverified domain, invalid key) won't
      // succeed on retry: stop now instead of retrying five times.
      if (err?.permanent || row.attempts >= MAX_ATTEMPTS) {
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

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

/** Plain text to simple, escaped HTML; right-to-left for Hebrew. */
export function toHtml(text, lang) {
  const dir = lang === "he" ? "rtl" : "ltr";
  const paragraphs = escapeHtml(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<div dir="${dir}" lang="${lang}" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111827">${paragraphs}<p style="color:#6b7280;font-size:13px">IQSona</p></div>`;
}

/** Thrown by a transport when retrying the same message can't help. */
export class PermanentEmailError extends Error {
  permanent = true;
}

/**
 * Resend (https://resend.com/docs/api-reference/emails/send-email):
 * POST https://api.resend.com/emails, Authorization: Bearer <key>, and the
 * Idempotency-Key header (kept 24 hours by Resend), so a retried or
 * reclaimed message is never sent twice. 400/401/403/404/422 and 409
 * invalid_idempotent_request are permanent; 429, 5xx, 409
 * concurrent_idempotent_requests and network errors are retried.
 * A success means Resend accepted the message, nothing more.
 */
export function resendTransport({ apiKey, from, fetchImpl = fetch, timeoutMs = 20_000 }) {
  if (!apiKey || !from) throw new Error("Resend transport needs RESEND_API_KEY and EMAIL_FROM");
  return {
    async send({ to, subject, text, html, idempotencyKey }) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.id) return { id: body.id };
      // Never log the address or message, only the provider's error type.
      const reason = `resend ${res.status} ${String(body.name || "").slice(0, 60)}`;
      const permanent =
        [400, 401, 403, 404, 405, 422].includes(res.status) ||
        (res.status === 409 && body.name === "invalid_idempotent_request");
      throw permanent ? new PermanentEmailError(reason) : new Error(reason);
    },
  };
}
