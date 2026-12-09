/**
 * Subscription lifecycle. Every state change happens here, inside a short
 * transaction that holds the subscription (or checkout) row lock, so
 * renewals, cancellations and payment notifications can't interleave.
 *
 * No payment provider is ever called while a transaction is open. A renewal
 * is claimed (lock, record a pending payment, commit), charged (no lock),
 * then settled (lock again, re-check the row, commit). If the member
 * cancelled while the charge was in flight, the charge is refunded.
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
 *  - A purchased result (quiz_attempts.unlocked_at) is owned for good and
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
export async function handlePaymentEvent(provider, event) {
  const providerName = provider.name;
  const managed = !!provider.capabilities?.managedSubscriptions;
  const renewalRef = managed ? event.providerSubscriptionId : event.paymentMethodToken;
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
          checkout_id, started_at, updated_at, billing_mode, provider_subscription_id,
          provider_cancel_pending, charging_payment_id)
        VALUES (${user.id}, 'trialing', ${PLAN.id}, ${providerName},
          ${managed ? null : event.paymentMethodToken},
          ${checkout.currency}, ${checkout.renewal_amount_minor}, ${trialEnd}, ${trialEnd},
          ${renewalRef ? trialEnd : null}, 0, 0, false, null, null, null,
          ${checkout.id}, ${now}, ${now}, ${managed ? "provider" : "merchant"},
          ${managed ? event.providerSubscriptionId : null}, false, null)
        ON CONFLICT (user_id) DO UPDATE SET
          status = 'trialing', plan = EXCLUDED.plan, provider = EXCLUDED.provider,
          provider_ref = EXCLUDED.provider_ref, currency = EXCLUDED.currency,
          renewal_amount_minor = EXCLUDED.renewal_amount_minor,
          current_period_end = EXCLUDED.current_period_end, anchor_at = EXCLUDED.anchor_at,
          next_charge_at = EXCLUDED.next_charge_at, renewal_count = 0, failed_attempts = 0,
          cancel_at_period_end = false, canceled_at = null, ended_at = null,
          reminder_sent_for = null, checkout_id = EXCLUDED.checkout_id,
          started_at = EXCLUDED.started_at, updated_at = EXCLUDED.updated_at,
          billing_mode = EXCLUDED.billing_mode,
          provider_subscription_id = EXCLUDED.provider_subscription_id,
          provider_cancel_pending = false, charging_payment_id = null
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


/** True once the member has cancelled (whether or not the period is over). */
const cancelled = (sub) =>
  sub.cancel_at_period_end || sub.status === "canceled" || sub.status === "expired";

async function userOf(tx, userId) {
  const [user] = await tx`SELECT email, lang FROM users WHERE id = ${userId}`;
  return user;
}

/** Marks a payment taken after a confirmed cancellation for an automatic refund. */
async function flagForRefund(tx, paymentId, reason, now) {
  await tx`
    UPDATE payments SET needs_refund = true, auto_refund = true, failure_reason = ${reason},
      updated_at = ${now}
    WHERE id = ${paymentId}`;
}

/**
 * Applies a verified notification from a provider that runs the subscription
 * itself (provider billing mode): a renewal paid, a renewal declined, or the
 * subscription ended. Idempotent per provider transaction; safe late or
 * out of order.
 */
export async function handleSubscriptionEvent(provider, event) {
  const now = clock.now();
  return sql.begin(async (tx) => {
    const [sub] = await tx`
      SELECT * FROM subscriptions
      WHERE provider = ${provider.name} AND provider_subscription_id = ${event.providerSubscriptionId}
      FOR UPDATE`;

    if (event.type === "subscription_ended") {
      if (!sub) return { result: "unknown_subscription" };
      if (sub.status === "canceled" || sub.status === "expired") {
        if (sub.provider_cancel_pending) {
          await tx`UPDATE subscriptions SET provider_cancel_pending = false WHERE id = ${sub.id}`;
        }
        return { result: "already_ended" };
      }
      const endAt = sub.current_period_end && sub.current_period_end > now ? sub.current_period_end : now;
      await tx`
        UPDATE subscriptions SET
          status = ${sub.cancel_at_period_end ? "canceled" : "expired"},
          ended_at = ${endAt}, current_period_end = ${endAt}, next_charge_at = NULL,
          provider_cancel_pending = false, updated_at = ${now}
        WHERE id = ${sub.id}`;
      await systemEvent(tx, { userId: sub.user_id, name: "subscription_expired", props: { by: "provider" } });
      return { result: "ended" };
    }

    const paid = event.type === "subscription_renewed";
    let status = paid ? "paid" : "failed";
    let reason = paid ? null : event.failureReason || "declined";
    if (!sub) {
      status = paid ? "rejected" : "failed";
      reason = "unknown_subscription";
    } else if (paid && event.currency !== sub.currency) {
      status = "rejected";
      reason = "currency_mismatch";
    } else if (paid && event.amountMinor !== sub.renewal_amount_minor) {
      status = "rejected";
      reason = "amount_mismatch";
    }

    const [payment] = await tx`
      INSERT INTO payments (user_id, subscription_id, provider, provider_txn_id, amount_agorot,
                            currency, status, kind, failure_reason, raw, created_at, updated_at)
      VALUES (${sub?.user_id ?? null}, ${sub?.id ?? null}, ${provider.name}, ${event.providerTxnId},
              ${event.amountMinor}, ${event.currency}, ${status}, 'renewal', ${reason},
              ${tx.json(event)}, ${now}, ${now})
      ON CONFLICT (provider, provider_txn_id) WHERE provider_txn_id IS NOT NULL DO NOTHING
      RETURNING id`;
    if (!payment) return { result: "duplicate_notification" };
    if (!sub || status === "rejected") return { result: status, reason };

    const user = await userOf(tx, sub.user_id);
    const amount = { minor: sub.renewal_amount_minor, currency: sub.currency };

    if (cancelled(sub)) {
      // The member cancelled before this renewal: they keep their cancellation
      // and get the money back.
      if (paid) await flagForRefund(tx, payment.id, "charged_after_cancel", now);
      return { result: paid ? "refund_due" : "ignored_after_cancel" };
    }

    if (paid) {
      const period = sub.renewal_count + 1;
      const periodEnd = addMonths(sub.anchor_at, period);
      await tx`UPDATE payments SET period_end = ${periodEnd} WHERE id = ${payment.id}`;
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
      return { result: "renewed" };
    }

    // The provider retries on its own schedule; no premium until it succeeds.
    await tx`
      UPDATE subscriptions SET status = 'past_due', failed_attempts = failed_attempts + 1,
        next_charge_at = NULL, updated_at = ${now}
      WHERE id = ${sub.id}`;
    await systemEvent(tx, { userId: sub.user_id, name: "renewal_failed", props: { by: "provider" } });
    await queueEmail(tx, {
      to: user.email,
      userId: sub.user_id,
      template: "payment_failed",
      lang: user.lang,
      dedupeKey: `payment_failed:${payment.id}`,
      data: { amount, retryOn: null },
    });
    return { result: "failed" };
  });
}

/**
 * Self-service cancellation. Stops all future charges immediately; premium
 * access continues until the end of the period already paid for.
 *
 * Merchant mode: committing this is the whole cancellation, because only this
 * server starts charges. Provider mode: the provider must also stop the
 * subscription; that call happens after the commit (never inside the lock)
 * and is retried by the billing job until the provider confirms.
 */
export async function cancelSubscription(userId) {
  const now = clock.now();
  const result = await sql.begin(async (tx) => {
    const [sub] = await tx`SELECT * FROM subscriptions WHERE user_id = ${userId} FOR UPDATE`;
    if (!sub) return { error: "no_subscription" };
    if (cancelled(sub)) return { subscription: sub, alreadyCanceled: true };
    if (sub.status === "pending") return { error: "no_subscription" };

    const endsNow = sub.status === "past_due";
    const atProvider = sub.billing_mode === "provider" && !!sub.provider_subscription_id;
    const [updated] = await tx`
      UPDATE subscriptions SET
        cancel_at_period_end = ${!endsNow},
        status = ${endsNow ? "canceled" : sub.status},
        canceled_at = ${now},
        ended_at = ${endsNow ? now : null},
        next_charge_at = NULL,
        provider_cancel_pending = ${atProvider},
        updated_at = ${now}
      WHERE id = ${sub.id}
      RETURNING *`;
    const user = await userOf(tx, userId);
    await systemEvent(tx, { userId, name: "subscription_canceled", props: { status: sub.status } });
    await queueEmail(tx, {
      to: user.email,
      userId,
      template: "cancellation_confirmation",
      lang: user.lang,
      dedupeKey: `cancellation:${sub.id}:${now.toISOString()}`,
      data: { accessUntil: hasPremiumAccess(updated, now) ? updated.current_period_end : null },
    });
    // A renewal already in flight is settled later; if it went through it is refunded.
    return { subscription: updated, chargeInProgress: !!sub.charging_payment_id };
  });
  if (result.subscription?.provider_cancel_pending) {
    await cancelAtProvider(result.subscription.id);
  }
  return result;
}

/**
 * Asks the provider to stop a provider-managed subscription. Outside any
 * transaction; on failure the flag stays set and the billing job retries.
 */
export async function cancelAtProvider(subscriptionId) {
  const [sub] = await sql`
    SELECT id, provider, provider_subscription_id FROM subscriptions
    WHERE id = ${subscriptionId} AND provider_cancel_pending`;
  if (!sub) return "nothing_to_do";
  const provider = providerByName(sub.provider);
  if (!provider?.cancelSubscription) return "no_provider";
  try {
    await provider.cancelSubscription({
      providerSubscriptionId: sub.provider_subscription_id,
      idempotencyKey: `cancel:${sub.id}`,
    });
  } catch {
    return "will_retry";
  }
  await sql`UPDATE subscriptions SET provider_cancel_pending = false WHERE id = ${sub.id}`;
  return "canceled";
}

// ---------------------------------------------------------------------------
// Merchant-initiated renewals: claim -> charge (no lock) -> settle.

/**
 * Step 1, in a short transaction: take one due subscription, record the
 * pending payment, and lease it (next_charge_at moves one retry interval
 * ahead) so no other worker charges it meanwhile. Returns what step 2 needs.
 */
async function claimDueRenewal(now) {
  return sql.begin(async (tx) => {
    const [sub] = await tx`
      SELECT * FROM subscriptions
      WHERE billing_mode = 'merchant'
        AND status IN ('trialing', 'active', 'past_due') AND NOT cancel_at_period_end
        AND next_charge_at IS NOT NULL AND next_charge_at <= ${now}
      ORDER BY next_charge_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED`;
    if (!sub) return null;

    const provider = providerByName(sub.provider);
    if (!provider?.chargeSavedPaymentMethod || !sub.provider_ref) {
      await tx`UPDATE subscriptions SET status = 'expired', next_charge_at = NULL, ended_at = ${now},
               updated_at = ${now} WHERE id = ${sub.id}`;
      return { outcome: "expired_no_method" };
    }

    const period = sub.renewal_count + 1;
    const idempotencyKey = `renewal:${sub.id}:${period}:${sub.failed_attempts}`;
    // If this exact attempt was started before (crash, timeout), reuse it:
    // the provider dedupes by key, so charging again can't double-charge.
    let [payment] = await tx`
      INSERT INTO payments (user_id, subscription_id, provider, amount_agorot, currency, status,
                            kind, idempotency_key, created_at, updated_at)
      VALUES (${sub.user_id}, ${sub.id}, ${sub.provider}, ${sub.renewal_amount_minor}, ${sub.currency},
              'pending', 'renewal', ${idempotencyKey}, ${now}, ${now})
      ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
      RETURNING id, status, created_at`;
    const retry = !payment;
    if (!payment) {
      [payment] = await tx`SELECT id, status, created_at FROM payments WHERE idempotency_key = ${idempotencyKey}`;
    }
    await tx`
      UPDATE subscriptions SET charging_payment_id = ${payment.status === "pending" ? payment.id : null},
        next_charge_at = ${new Date(now.getTime() + PLAN.uncertainRetryMs)}, updated_at = ${now}
      WHERE id = ${sub.id}`;
    if (payment.status !== "pending") return { outcome: "already_processed" };
    return {
      // Without provider idempotency an attempt with an unknown outcome is
      // never sent again: step 2 only asks the provider what happened.
      lookupOnly: retry && provider.idempotentCharges === false,
      startedAt: payment.created_at,
      userId: sub.user_id,
      subscriptionId: sub.id,
      paymentId: payment.id,
      provider,
      period,
      charge: {
        token: sub.provider_ref,
        amountMinor: sub.renewal_amount_minor,
        currency: sub.currency,
        idempotencyKey,
        description: `IQSona membership, period ${period}`,
      },
    };
  });
}

/** Step 3, in a short transaction: apply the provider's answer to the row as it is now. */
async function settleRenewal(claim, result, now) {
  return sql.begin(async (tx) => {
    const [sub] = await tx`SELECT * FROM subscriptions WHERE id = ${claim.subscriptionId} FOR UPDATE`;
    const [payment] = await tx`SELECT id, status FROM payments WHERE id = ${claim.paymentId} FOR UPDATE`;
    if (!sub || payment.status !== "pending") return "already_processed";
    await tx`UPDATE subscriptions SET charging_payment_id = NULL WHERE id = ${sub.id}`;

    if (result === null) {
      // Outcome unknown: the payment stays pending. If the member is still
      // subscribed, the lease set in step 1 is the retry time (same key).
      // Otherwise reconcilePendingRenewals finds out what happened.
      return "uncertain";
    }

    const user = await userOf(tx, sub.user_id);
    const amount = { minor: sub.renewal_amount_minor, currency: sub.currency };

    if (result.ok) {
      const periodEnd = addMonths(sub.anchor_at, claim.period);
      await tx`
        UPDATE payments SET status = 'paid', provider_txn_id = ${result.providerTxnId},
          period_end = ${periodEnd}, updated_at = ${now}
        WHERE id = ${payment.id}`;
      if (cancelled(sub)) {
        // Cancelled while the charge was in flight: no new period, money back.
        await flagForRefund(tx, payment.id, "canceled_during_charge", now);
        return "refund_due";
      }
      await tx`
        UPDATE subscriptions SET status = 'active', renewal_count = ${claim.period}, failed_attempts = 0,
          current_period_end = ${periodEnd}, next_charge_at = ${periodEnd}, updated_at = ${now}
        WHERE id = ${sub.id}`;
      await systemEvent(tx, { userId: sub.user_id, name: "subscription_renewed", props: { period: claim.period } });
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

    await tx`
      UPDATE payments SET status = 'failed', provider_txn_id = ${result.providerTxnId ?? null},
        failure_reason = ${result.failureReason || "declined"}, updated_at = ${now}
      WHERE id = ${payment.id}`;
    if (cancelled(sub)) return "failed_after_cancel";

    const failures = sub.failed_attempts + 1;
    const retryDelay = PLAN.retryDelaysMs[failures - 1];
    const retryAt = retryDelay ? new Date(now.getTime() + retryDelay) : null;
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
      props: { period: claim.period, failures },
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
  });
}

/** One renewal, end to end. */
/** An unknown renewal the provider still can't confirm after this long goes to a person. */
const RECONCILE_AFTER_MS = 24 * 60 * 60 * 1000;

async function renewOne(now) {
  const claim = await claimDueRenewal(now);
  if (!claim) return null;
  if (claim.outcome) return claim.outcome;
  let result;
  try {
    // Step 2: no transaction is open while the provider works.
    result = claim.lookupOnly
      ? await claim.provider.lookupCharge({ idempotencyKey: claim.charge.idempotencyKey, token: claim.charge.token })
      : await claim.provider.chargeSavedPaymentMethod(claim.charge);
  } catch {
    result = null;
  }
  if (claim.lookupOnly && !result && now - claim.startedAt > RECONCILE_AFTER_MS) {
    await systemEvent(sql, {
      userId: claim.userId,
      name: "renewal_needs_reconciliation",
      props: { paymentId: claim.paymentId, idempotencyKey: claim.charge.idempotencyKey },
    });
    return "needs_reconciliation";
  }
  return settleRenewal(claim, result, now);
}

/**
 * Renewal attempts whose outcome stayed unknown after the member cancelled.
 * Asks the provider what happened, without charging: if the charge went
 * through it is refunded; if it never happened the attempt is closed.
 */
async function reconcilePendingRenewals(now) {
  const stale = await sql`
    SELECT p.id, p.idempotency_key, s.id AS subscription_id, s.provider, s.provider_ref
    FROM payments p JOIN subscriptions s ON s.id = p.subscription_id
    WHERE p.status = 'pending' AND p.kind = 'renewal'
      AND p.updated_at <= ${new Date(now.getTime() - PLAN.uncertainRetryMs)}
      AND (s.cancel_at_period_end OR s.status IN ('canceled', 'expired'))`;
  let settled = 0;
  for (const p of stale) {
    const provider = providerByName(p.provider);
    if (!provider?.lookupCharge) continue;
    let found;
    try {
      found = await provider.lookupCharge({ idempotencyKey: p.idempotency_key, token: p.provider_ref });
    } catch {
      continue;
    }
    await sql.begin(async (tx) => {
      const [row] = await tx`SELECT status FROM payments WHERE id = ${p.id} FOR UPDATE`;
      if (row.status !== "pending") return;
      // Also clears a charge marker left by a worker that crashed mid-charge.
      await tx`UPDATE subscriptions SET charging_payment_id = NULL
               WHERE id = ${p.subscription_id} AND charging_payment_id = ${p.id}`;
      if (found?.ok) {
        await tx`UPDATE payments SET status = 'paid', provider_txn_id = ${found.providerTxnId},
                 updated_at = ${now} WHERE id = ${p.id}`;
        await flagForRefund(tx, p.id, "canceled_during_charge", now);
      } else {
        await tx`UPDATE payments SET status = 'failed', failure_reason = ${found ? found.failureReason || "declined" : "not_completed"},
                 updated_at = ${now} WHERE id = ${p.id}`;
      }
      settled += 1;
    });
  }
  return settled;
}

/** Refunds payments taken after a confirmed cancellation. Provider calls are outside transactions. */
async function processAutoRefunds(now) {
  const due = await sql`
    SELECT p.id, p.provider, p.provider_txn_id, p.amount_agorot, p.currency, p.user_id
    FROM payments p WHERE p.auto_refund AND p.needs_refund AND p.status = 'paid'`;
  let refunded = 0;
  for (const p of due) {
    const provider = providerByName(p.provider);
    if (!provider?.refundPayment) continue;
    if (provider.idempotentRefunds === false) {
      // No idempotency at the provider: one attempt only, claimed before the call.
      const [claimed] = await sql`
        UPDATE payments SET refund_attempted_at = ${now}
        WHERE id = ${p.id} AND refund_attempted_at IS NULL AND status = 'paid' RETURNING id`;
      if (!claimed) continue;
    }
    let result;
    try {
      result = await provider.refundPayment({
        providerTxnId: p.provider_txn_id,
        amountMinor: p.amount_agorot,
        currency: p.currency,
        idempotencyKey: `refund:${p.id}`,
      });
    } catch (err) {
      if (provider.idempotentRefunds === false) {
        await systemEvent(sql, {
          userId: p.user_id,
          name: "refund_needs_reconciliation",
          props: { paymentId: p.id, error: String(err?.message || err).slice(0, 300) },
        });
      }
      continue; // idempotent providers: next run retries with the same key
    }
    if (!result?.ok) continue;
    await sql.begin(async (tx) => {
      const [row] = await tx`
        UPDATE payments SET status = 'refunded', needs_refund = false, refund_txn_id = ${result.refundTxnId},
          refunded_at = ${now}, updated_at = ${now}
        WHERE id = ${p.id} AND status = 'paid'
        RETURNING id`;
      if (!row) return;
      refunded += 1;
      const user = p.user_id ? await userOf(tx, p.user_id) : null;
      if (user) {
        await queueEmail(tx, {
          to: user.email,
          userId: p.user_id,
          template: "refund_issued",
          lang: user.lang,
          dedupeKey: `refund_issued:${p.id}`,
          data: { amount: { minor: p.amount_agorot, currency: p.currency } },
        });
      }
    });
  }
  return refunded;
}

/**
 * The billing job: reminders, period ends, due renewals, provider-side
 * cancellations, and refunds. Safe to run concurrently with itself, with
 * cancellations and with notifications.
 */
/**
 * Checkouts still pending a while after they were opened: asks the provider
 * whether the payment exists (the callback may have been lost). The answer
 * goes through the same verification as a callback.
 */
export async function reconcileCheckouts(now = clock.now()) {
  const open = await sql`
    SELECT ref, provider, status, amount_minor, currency, provider_session_ref, provider_customer_ref
    FROM checkouts
    WHERE status = 'pending'
      AND created_at <= ${new Date(now.getTime() - 10 * 60 * 1000)}
      AND created_at > ${new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)}`;
  let settled = 0;
  for (const checkout of open) {
    const provider = providerByName(checkout.provider);
    if (!provider?.findCheckoutPayment) continue;
    let event;
    try {
      event = await provider.findCheckoutPayment(checkout);
    } catch {
      continue; // provider unreachable: the next run asks again
    }
    if (!event || event.type === "ignored") continue;
    await handlePaymentEvent(provider, event);
    settled += 1;
  }
  return settled;
}

export async function runBilling(now = clock.now()) {
  const summary = {
    reminders: 0, ended: 0, renewed: 0, failed: 0, expired: 0, uncertain: 0,
    refunded: 0, providerCancels: 0, reconciled: 0, needsReconciliation: 0,
  };

  // 1. Reminder before the first renewal.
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
    RETURNING id, user_id, current_period_end`;
  summary.ended = ended.length;
  for (const s of ended) {
    const user = await userOf(sql, s.user_id);
    if (!user) continue;
    await queueEmail(sql, {
      to: user.email,
      userId: s.user_id,
      template: "subscription_expired",
      lang: user.lang,
      dedupeKey: `subscription_expired:${s.id}:${new Date(s.current_period_end).toISOString()}`,
      data: { endedOn: s.current_period_end },
    });
  }

  // 3. Due merchant-initiated renewals.
  for (let i = 0; i < 10_000; i += 1) {
    const outcome = await renewOne(now);
    if (!outcome) break;
    if (outcome === "renewed") summary.renewed += 1;
    else if (outcome === "failed_will_retry") summary.failed += 1;
    else if (outcome === "failed_expired" || outcome === "expired_no_method") summary.expired += 1;
    else if (outcome === "uncertain") summary.uncertain += 1;
    else if (outcome === "needs_reconciliation") summary.needsReconciliation += 1;
  }

  // 4. Provider-managed subscriptions cancelled here but not yet at the provider.
  const pendingCancels = await sql`SELECT id FROM subscriptions WHERE provider_cancel_pending`;
  for (const { id } of pendingCancels) {
    if ((await cancelAtProvider(id)) === "canceled") summary.providerCancels += 1;
  }

  // 5. Checkouts whose payment callback never arrived.
  summary.checkoutsReconciled = await reconcileCheckouts(now);

  // 6. Unknown outcomes after cancellation, then refunds.
  summary.reconciled = await reconcilePendingRenewals(now);
  summary.refunded = await processAutoRefunds(now);
  return summary;
}
