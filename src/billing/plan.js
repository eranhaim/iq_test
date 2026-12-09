import { useEffect, useState } from "react";
import { api } from "../api";

/** Money from the API's minor units (agorot), e.g. 6000 -> "₪60.00". */
export function formatMoney(minor, currency, lang) {
  return new Intl.NumberFormat(lang, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).format(minor / 100);
}

/** A calendar date in Israel time, where billing happens. */
export function formatDate(value, lang) {
  if (!value) return "";
  return new Intl.DateTimeFormat(lang, {
    dateStyle: "long",
    timeZone: "Asia/Jerusalem",
  }).format(new Date(value));
}

/**
 * The plan as the server sells it (prices, trial length, the real first
 * renewal date). Prices are never hard-coded in the site.
 */
export function usePlan() {
  const [state, setState] = useState({ plan: null, error: false });
  useEffect(() => {
    let live = true;
    api("/billing/plan")
      .then((plan) => live && setState({ plan, error: false }))
      .catch(() => live && setState({ plan: null, error: true }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}
