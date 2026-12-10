// How long an order may sit on the signing iPad — shared by the iPad and the
// server (lib/kiosk.ts explains why). Same numbers as the med spa kiosk.

/** Untouched this long → "Are you still there?" over the order. */
export const KIOSK_IDLE_WARN_MS = 10 * 60_000
/** …then this long to answer before it closes. */
export const KIOSK_IDLE_GRACE_MS = 60_000
/** An order sent longer ago than this is gone from the iPad, whatever it did. */
export const KIOSK_FORM_MAX_MS = 60 * 60_000
