const ils = new Intl.NumberFormat("en-IL", {
  style: "currency",
  currency: "ILS",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const num = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export const money = (agorot) => ils.format((agorot || 0) / 100);
export const count = (n) => num.format(n || 0);
export const compactCount = (n) => (Math.abs(n) >= 10000 ? compact.format(n) : num.format(n));

export const date = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const dateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

export const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");
