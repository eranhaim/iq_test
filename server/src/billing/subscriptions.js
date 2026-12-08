/**
 * Subscription lifecycle. Every state change happens here, inside a
 * transaction that holds the subscription (or checkout) row lock, so
 * renewals, cancellations and payment notifications can't interleave.
 *
 *   checkout pending --(verified 3 ILS)--> trialing (7 days of premium)
 *   trialing/active --(renewal paid)--> active (+1 month)
 *   trialing/active --(renewal declined)--> past_due (retries) --> expired
 *   trialing/active --(cancel)--> same status + cancel_at_period_end
 *                     --(period ends)--> canceled
 *
 * Access rules (see docs/billing.md):
 *  - Premium access: trialing/active until current_period_end (also while
 *    cancellation is pending); canceled until current_period_end; nothing
 *    for pending, past_due or expired.
 *  - A purchased IQ result (quiz_attempts.unlocked_at) is owned for good and
 *    does not depend on premium access.
 */
import { clock } from "../clock.js";
import { sql } from "../db.js";
import { queueEmail } from "../mailer.js";
import { providerByName } from "../payments/index.js";
import { PLAN, addMonths, introEnd } from "./plan.js";

export function hasPremiumAccess(sub, now = clock.now()) {
  if (!sub) return false;
  const end = sub.current_period_end;
  if (sub.status === "trialing" || sub.status === "active") return !end || end > now;
  if (sub.status === "canceled") return !!end && end > now;
  return false;
}

/** What the member sees: trialing, active, canceling, past_due, canceled, expired. */
export function subscriptionState(sub, now = clock.now()) {
  if (!sub) return "none";
  const ended = sub.current_period_end && sub.current_period_end <= now;
  if (sub.status === "trialing" || sub.status === "active") {
    if (sub.cancel_at_period_end) return ended ? "canceled" : "canceling";
    if (ended && !sub.next_charge_at) return "expired";
    return sub.status;
  }
  return sub.status;
}

export function publicSubscription(sub, now = clock.now()) {
  if (!sub) return null;
  return {
    state: subscriptionState(sub, now),
    status: sub.status,
    provider: sub.provider,
    startedAt: sub.started_at,
    currentPeriodEnd: sub.current_period_end,
    nextChargeAt: sub.next_charge_at,
    nextChargeMinor: sub.next_charge_at ? sub.renewal_amount_minor : null,
    currency: sub.currency,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    canceledAt: sub.canceled_at,
    endedAt: sub.ended_at,
  };
}

async function systemEvent(tx, { visitorId = "system", userId, name, props = {} }) {
  await tx`
    INSERT INTO events (visitor_id, user_id, name, props, created_at)
    VALUES (${visitorId}, ${userId}, ${name}, ${tx.json(props)}, ${clock.now()})`;
}

/**
 * Applies a verified provider notification about a checkout payment.
 * Safe to call with the same notification any number of times, in any order,
 * late, or concurrently. Returns { result } for logging and tests.
 */
export async function handlePaymentEvent(providerName, event) {
  const now = clock.now();
  return sql.begin(async (tx) => {
    const [checkout] = await tx`SELECT * FROM checkouts WHERE ref = ${event.ref} FOR UPDATE`;

    let status = event.type === "payment_succeeded" ? "paid" : "failed";
    let reason = event.type === "payment_failed" ? event.failureReason || "declined" : null;
    let needsRefund = false;
    if (!checkout) {
      status = event.type === "payment_succeeded" ? "rejected" : "failed";
      reason = "unknown_checkout";
    } else if (checkout.provider !== providerName) {
      status = "rejected";
      reason = "provider_mismatch";
    } else if (status === "paid" && event.currency !== checkout.currency) {
      status = "rejected";
      reason = "currency_mismatch";
    } else if (status === "paid" && event.amountMinor !== checkout.amount_minor) {
      status = "rejected";
      reason = "amount_mismatch";
    } else if (status === "paid" && checkout.status === "paid") {
      // A second, different payment for a checkout that is already paid.
      reason = "duplicate_payment";
      needsRefund = true;
    }

    // The unique (provider, provider_txn_id) index makes a repeated
    // notification a no-op, even when two copies arrive at the same time.
    const [payment] = await tx`
      INSERT INTO payments (user_id, provider, provider_txn_id, amount_agorot, currency, status,
                            kind, checkout_id, failure_reason, needs_refund, raw, created_at, updated_at)
      VALUES (${checkout?.user_id ?? null}, ${providerName}, ${event.providerTxnId},
              ${event.amountMinor}, ${event.currency}, ${status}, 'initial', ${checkout?.id ?? null},
              ${reason}, ${needsRefund}, ${tx.json(event)}, ${now}, ${now})
      ON CONFLICT (provider, provider_txn_id) WHERE provider_txn_id IS NOT NULL DO NOTHING
      RETURNING id`;
    if (!payment) return { result: "duplicate_notification" };
    if (!checkout || status === "rejected") return { result: status, reason };

    if (status === "failed") {
      if (checkout.status === "pending") {
        await tx`UPDATE checkouts SET status = 'failed' WHERE id = ${checkout.id}`;
      }
      return { result: "failed" };
    }
    if (needsRefund) {
      await systemEvent(tx, {
        visitorId: checkout.visitor_id,
        userId: checkout.user_id,
        name: "payment_needs_refund",
        props: { ref: checkout.ref, paymentId: payment.id, reason },
      });
      return { result: "paid", reason };
    }

    // Verified first payment: the buyer's account is the checkout email.
    const [user] = await tx`
      INSERT INTO users (email, lang, first_visitor_id, created_at)
      VALUES (${checkout.email}, ${checkout.lang}, ${checkout.visitor_id}, ${now})
      ON CONFLICT (lower(email)) DO UPDATE SET email = users.email
      RETURNING id, email, lang`;

    await tx`
      UPDATE checkouts SET status = 'paid', paid_at = ${now}, user_id = ${user.id}
      WHERE id = ${checkout.id}`;
    // The purchased result now belongs to the buyer, permanently.
    await tx`
      UPDATE quiz_attempts
      SET user_id = ${user.id}, unlocked_at = coalesce(unlocked_at, ${now}),
          unlocked_by_checkout = coalesce(unlocked_by_checkout, ${checkout.id})
      WHERE id = ${checkout.attempt_id} AND (user_id IS NULL OR user_id = ${user.id})`;

    const [existing] = await tx`SELECT * FROM subscriptions WHERE user_id = ${user.id} FOR UPDATE`;
    let subscription = existing;
    const trialEnd = introEnd(now);
    if (hasPremiumAccess(existing, now)) {
      // Already premium: the result is unlocked, but we don't start a second
      // subscription. Flag the 3 ILS for a refund decision.
      await tx`UPDATE payments SET needs_refund = true, failure_reason = 'already_member',
               user_id = ${user.id} WHERE id = ${payment.id}`;
    } else {
      [subscription] = await tx`
        INSERT INTO subscriptions (user_id, status, plan, provider, provider_ref, currency,
          renewal_amount_minor, current_period_end, anchor_at, next_charge_at, renewal_count,
          failed_attempts, cancel_at_period_end, canceled_at, ended_at, reminder_sent_for,
          checkout_id, started_at, updated_at)
        VALUES (${user.id}, 'trialing', ${PLAN.id}, ${providerName}, ${event.paymentMethodToken},
          ${checkout.currency}, ${checkout.renewal_amount_minor}, ${trialEnd}, ${trialEnd},
          ${event.paymentMethodToken ? trialEnd : null}, 0, 0, false, null, null, null,
          ${checkout.id}, ${now}, ${now})
        ON CONFLICT (user_id) DO UPDATE SET
          status = 'trialing', plan = EXCLUDED.plan, provider = EXCLUDED.provider,
          provider_ref = EXCLUDED.provider_ref, currency = EXCLUDED.currency,
          renewal_amount_minor = EXCLUDED.renewal_amount_minor,
          current_period_end = EXCLUDED.current_period_end, anchor_at = EXCLUDED.anchor_at,
          next_charge_at = EXCLUDED.next_charge_at, renewal_count = 0, failed_attempts = 0,
          cancel_at_period_end = false, canceled_at = null, ended_at = null,
          reminder_sent_for = null, checkout_id = EXCLUDED.checkout_id,
          started_at = EXCLUDED.started_at, updated_at = EXCLUDED.updated_at
        RETURNING *`;
      await tx`UPDATE payments SET user_id = ${user.id}, subscription_id = ${subscription.id},
               period_end = ${trialEnd} WHERE id = ${payment.id}`;
    }

    await systemEvent(tx, {
      visitorId: checkout.visitor_id,
      userId: user.id,
      name: "payment_success",
      props: { ref: checkout.ref, kind: "initial", amountMinor: event.amountMinor },
    });
    await queueEmail(tx, {
      to: user.email,
      userId: user.id,
      template: "payment_confirmation",
      lang: checkout.lang || user.lang,
      dedupeKey: `payment_confirmation:${checkout.id}`,
      data: {
        amount: { minor: checkout.amount_minor, currency: checkout.currency },
        renewal: { minor: checkout.renewal_amount_minor, currency: checkout.currency },
        renewsOn: subscription?.current_period_end ?? trialEnd,
      },
    });
    return { result: "paid", subscriptionId: subscription?.id ?? null };
  });
}

/**
 * Self-service cancellation. Stops all future charges immediately; premium
 * access continues until the end of the period already paid for.
 */
export async function cancelSubscription(userId) {
  const now = clock.now();
  return sql.begin(async (tx) => {
    const [sub] = await tx`SELECT * FROM subscriptions WHERE user_id = ${userId} FOR UPDATE`;
    if (!sub) return { error: "no_subscription" };
    if (sub.cancel_at_period_end || sub.status === "canceled" || sub.status === "expired") {
      return { subscription: sub, alreadyCanceled: true };
    }
    if (sub.status === "pending") return { error: "no_subscription" };

    const endsNow = sub.status === "past_due";
    const [updated] = await tx`
      UPDATE subscriptions SET
        cancel_at_period_end = ${!endsNow},
        status = ${endsNow ? "canceled" : sub.status},
        canceled_at = ${now},
        ended_at = ${endsNow ? now : null},
        next_charge_at = NULL,
        updated_at = ${now}
      WHERE id = ${sub.id}
      RETURNING *`;
    const [user] = await tx`SELECT email, lang FROM users WHERE id = ${userId}`;
    await systemEvent(tx, { userId, name: "subscription_canceled", props: { status: sub.status } });
    await queueEmail(tx, {
      to: user.email,
      userId,
      template: "cancellation_confirmation",
      lang: user.lang,
      dedupeKey: `cancellation:${sub.id}:${now.toISOString()}`,
      data: { accessUntil: hasPremiumAccess(updated, now) ? updated.current_period_end : null },
    });
    return { subscription: updated };
  });
}

/** Charges one due subscription. Runs inside the transaction holding its lock. */
async function chargeDue(tx, sub, now) {
  const provider = providerByName(sub.provider);
  const [user] = await tx`SELECT email, lang FROM users WHERE id = ${sub.user_id}`;
  const period = sub.renewal_count + 1;
  const idempotencyKey = `renewal:${sub.id}:${period}:${sub.failed_attempts}`;
  const amount = { minor: sub.renewal_amount_minor, currency: sub.currency };

  if (!provider || !sub.provider_ref) {
    await tx`UPDATE subscriptions SET status = 'expired', next_charge_at = NULL, ended_at = ${now},
             updated_at = ${now} WHERE id = ${sub.id}`;
    return "expired_no_method";
  }

  // Record the attempt before calling the provider. If this exact attempt was
  // started before (crash, timeout), reuse it: the provider dedupes by key.
  let [payment] = await tx`
    INSERT INTO payments (user_id, subscription_id, provider, amount_agorot, currency, status,
                          kind, idempotency_key, created_at, updated_at)
    VALUES (${sub.user_id}, ${sub.id}, ${sub.provider}, ${sub.renewal_amount_minor}, ${sub.currency},
            'pending', 'renewal', ${idempotencyKey}, ${now}, ${now})
    ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
    RETURNING id, status`;
  if (!payment) {
    [payment] = await tx`SELECT id, status FROM payments WHERE idempotency_key = ${idempotencyKey}`;
    if (payment.status !== "pending") return "already_processed";
  }

  let result;
  try {
    result = await provider.chargeSavedPaymentMethod({
      token: sub.provider_ref,
      amountMinor: sub.renewal_amount_minor,
      currency: sub.currency,
      idempotencyKey,
      description: `IQSona membership, period ${period}`,
    });
  } catch {
    // Outcome unknown. Keep the payment pending and retry with the same key.
    await tx`UPDATE subscriptions SET next_charge_at = ${new Date(now.getTime() + PLAN.uncertainRetryMs)},
             updated_at = ${now} WHERE id = ${sub.id}`;
    return "uncertain";
  }

  if (result.ok) {
    const periodEnd = addMonths(sub.anchor_at, period);
    await tx`
      UPDATE payments SET status = 'paid', provider_txn_id = ${result.providerTxnId},
        period_end = ${periodEnd}, updated_at = ${now}
      WHERE id = ${payment.id}`;
    await tx`
      UPDATE subscriptions SET status = 'active', renewal_count = ${period}, failed_attempts = 0,
        current_period_end = ${periodEnd}, next_charge_at = ${periodEnd}, updated_at = ${now}
      WHERE id = ${sub.id}`;
    await systemEvent(tx, { userId: sub.user_id, name: "subscription_renewed", props: { period } });
    await queueEmail(tx, {
      to: user.email,
      userId: sub.user_id,
      template: "renewal_receipt",
      lang: user.lang,
      dedupeKey: `renewal_receipt:${payment.id}`,
      data: { amount, periodEnd },
    });
    return "renewed";
  }

  const failures = sub.failed_attempts + 1;
  const retryDelay = PLAN.retryDelaysMs[failures - 1];
  const retryAt = retryDelay ? new Date(now.getTime() + retryDelay) : null;
  await tx`
    UPDATE payments SET status = 'failed', provider_txn_id = ${result.providerTxnId ?? null},
      failure_reason = ${result.failureReason || "declined"}, updated_at = ${now}
    WHERE id = ${payment.id}`;
  await tx`
    UPDATE subscriptions SET
      status = ${retryAt ? "past_due" : "expired"},
      failed_attempts = ${failures},
      next_charge_at = ${retryAt},
      ended_at = ${retryAt ? null : now},
      updated_at = ${now}
    WHERE id = ${sub.id}`;
  await systemEvent(tx, {
    userId: sub.user_id,
    name: retryAt ? "renewal_failed" : "subscription_expired",
    props: { period, failures },
  });
  await queueEmail(tx, {
    to: user.email,
    userId: sub.user_id,
    template: "payment_failed",
    lang: user.lang,
    dedupeKey: `payment_failed:${payment.id}`,
    data: { amount, retryOn: retryAt },
  });
  return retryAt ? "failed_will_retry" : "failed_expired";
}

/**
 * The billing job: reminders, period ends and due renewals. Safe to run
 * concurrently with itself, with cancellations and with notifications.
 */
export async function runBilling(now = clock.now()) {
  const summary = { reminders: 0, ended: 0, renewed: 0, failed: 0, expired: 0, uncertain: 0 };

  // 1. Reminder before the first 60 ILS charge.
  const remindBy = new Date(now.getTime() + PLAN.reminderBeforeMs);
  const toRemind = await sql`
    SELECT s.id, s.user_id, s.next_charge_at, s.renewal_amount_minor, s.currency, u.email, u.lang
    FROM subscriptions s JOIN users u ON u.id = s.user_id
    WHERE s.status = 'trialing' AND NOT s.cancel_at_period_end
      AND s.next_charge_at > ${now} AND s.next_charge_at <= ${remindBy}
      AND s.reminder_sent_for IS DISTINCT FROM s.next_charge_at`;
  for (const s of toRemind) {
    await sql.begin(async (tx) => {
      const [locked] = await tx`
        SELECT id FROM subscriptions
        WHERE id = ${s.id} AND NOT cancel_at_period_end AND next_charge_at = ${s.next_charge_at}
        FOR UPDATE`;
      if (!locked) return;
      await queueEmail(tx, {
        to: s.email,
        userId: s.user_id,
        template: "renewal_reminder",
        lang: s.lang,
        dedupeKey: `renewal_reminder:${s.id}:${s.next_charge_at.toISOString()}`,
        data: { renewal: { minor: s.renewal_amount_minor, currency: s.currency }, renewsOn: s.next_charge_at },
      });
      await tx`UPDATE subscriptions SET reminder_sent_for = next_charge_at WHERE id = ${s.id}`;
      summary.reminders += 1;
    });
  }

  // 2. Canceled memberships whose paid period is over; manual grants that ran out.
  const ended = await sql`
    UPDATE subscriptions SET
      status = CASE WHEN cancel_at_period_end THEN 'canceled' ELSE 'expired' END,
      ended_at = current_period_end, next_charge_at = NULL, updated_at = ${now}
    WHERE status IN ('trialing', 'active') AND current_period_end <= ${now}
      AND (cancel_at_period_end OR next_charge_at IS NULL)
    RETURNING id`;
  summary.ended = ended.length;

  // 3. Due renewals, one subscription per transaction.
  for (let i = 0; i < 10_000; i += 1) {
    const outcome = await sql.begin(async (tx) => {
      const [sub] = await tx`
        SELECT * FROM subscriptions
        WHERE status IN ('trialing', 'active', 'past_due') AND NOT cancel_at_period_end
          AND next_charge_at IS NOT NULL AND next_charge_at <= ${now}
        ORDER BY next_charge_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED`;
      return sub ? chargeDue(tx, sub, now) : null;
    });
    if (!outcome) break;
    if (outcome === "renewed") summary.renewed += 1;
    else if (outcome === "failed_will_retry") summary.failed += 1;
    else if (outcome.startsWith("failed_expired") || outcome === "expired_no_method") summary.expired += 1;
    else if (outcome === "uncertain") summary.uncertain += 1;
  }
  return summary;
}
