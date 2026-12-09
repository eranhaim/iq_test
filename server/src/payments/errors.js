/** Thrown by parseNotification when a notification can't be verified. */
export class InvalidNotification extends Error {}

/** A provider call whose result is unknown (timeout, unreadable answer): it may or may not have charged. */
export class PaymentOutcomeUnknown extends Error {}
