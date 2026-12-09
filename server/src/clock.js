/**
 * The app's clock. Billing decisions (trial end, renewals, access) read the
 * time from here, so tests and local development can move time forward
 * without waiting seven days. Production cannot adjust it.
 */
let offsetMs = 0;

function assertAdjustable() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The clock cannot be adjusted in production");
  }
}

export const clock = {
  now: () => new Date(Date.now() + offsetMs),
  advance(ms) {
    assertAdjustable();
    offsetMs += ms;
    return this.now();
  },
  reset() {
    offsetMs = 0;
  },
  offsetMs: () => offsetMs,
};

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
