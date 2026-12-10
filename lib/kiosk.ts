import 'server-only'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { adminDb } from '@/lib/firebase/admin'
import { KIOSK_FORM_MAX_MS } from '@/lib/kioskTimes'

/**
 * The signing iPad — ported from the med spa records kiosk.
 *
 * The store's iPad is handed to customers, so it must NEVER hold a staff
 * sign-in: a customer holding a signed-in device could open any order, mark
 * things paid, or read other customers' details. Instead the iPad is PAIRED
 * as a kiosk that can do exactly one thing — show the order staff send to it:
 *
 *  - Settings → Signing iPad → "Pair an iPad" mints a 6-digit code (10
 *    minutes). The iPad opens /kiosk and types it; the server hands the iPad
 *    a long random secret (kept in its localStorage) and stores only the
 *    secret's hash. Pairing again replaces it; "Unpair" deletes it.
 *  - Staff "📲 Send to the iPad" on an order puts that order on `current`.
 *    The iPad polls, opens /order/<id>?kiosk=1, the customer reviews, takes
 *    the license photo and signs, sees "please hand the iPad back", and it
 *    returns to waiting. The order page on the staff device updates live.
 *
 * One iPad: `kiosks/main` and `kiosk_pairing/main`, written only here through
 * the Admin SDK. (Firestore rules let signed-in staff read every collection,
 * so staff could read the hashes — harmless, since staff can pair anyway; the
 * iPad itself is never signed in.)
 *
 * An order left on the iPad closes itself: untouched 10 minutes → "Are you
 * still there?" → closed a minute later; and an order sent over an hour ago
 * is cleared here whatever the iPad did. Staff see "timed out — send again".
 */

export const KIOSK_ID = 'main'
const PAIR_MINUTES = 10
const PAIR_TRIES = 8

export type KioskCurrent = { orderId: string; label: string; sentAt: string; sentBy: string }
export type KioskTimeout = { orderId: string; label: string; at: string; why: 'idle' | 'stale' }
export type KioskDoc = {
  secretHash?: string
  pairedAt?: string
  current?: KioskCurrent | null
  lastTimeout?: KioskTimeout | null
}

/** The current order, unless it was sent more than an hour ago. */
export function liveCurrent(k: KioskDoc | undefined, now = Date.now()): KioskCurrent | null {
  const c = k?.current
  if (!c?.orderId) return null
  const sent = new Date(c.sentAt ?? 0).getTime()
  return Number.isFinite(sent) && now - sent <= KIOSK_FORM_MAX_MS ? c : null
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const kioskRef = () => adminDb.doc(`kiosks/${KIOSK_ID}`)
const pairRef = () => adminDb.doc(`kiosk_pairing/${KIOSK_ID}`)

/** Staff: a fresh pairing code. Any earlier, unused code dies. */
export async function newPairingCode(uid: string): Promise<{ code: string; expiresAt: string }> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const expiresAt = new Date(Date.now() + PAIR_MINUTES * 60_000).toISOString()
  await pairRef().set({ codeHash: sha(code), expiresAt, tries: 0, createdBy: uid, createdAt: new Date().toISOString() })
  return { code, expiresAt }
}

/** The iPad: trade a code for its secret. Replaces any earlier pairing. */
export async function pairWithCode(code: string): Promise<string | null> {
  if (!/^\d{6}$/.test(code)) return null
  // Read-check-count in ONE transaction (med spa security review, M3): every
  // guess counts, the 8th wrong one kills the code, and a right code is
  // consumed in the same transaction that pairs, so it can only pair once.
  const secret = randomBytes(32).toString('hex')
  const paired = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(pairRef())
    const p = snap.data() as { codeHash?: string; expiresAt?: string; tries?: number } | undefined
    if (!p?.codeHash || new Date(p.expiresAt ?? 0).getTime() < Date.now()) return false
    const tries = (p.tries ?? 0) + 1
    if (tries > PAIR_TRIES) {
      tx.delete(pairRef())
      return false
    }
    const a = Buffer.from(sha(code), 'hex')
    const b = Buffer.from(p.codeHash, 'hex')
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      if (tries >= PAIR_TRIES) tx.delete(pairRef())
      else tx.update(pairRef(), { tries })
      return false
    }
    tx.set(kioskRef(), { secretHash: sha(secret), pairedAt: new Date().toISOString(), current: null })
    tx.delete(pairRef())
    return true
  })
  return paired ? secret : null
}

/** The iPad's request: its secret (header `x-kiosk`) checked. */
export async function kioskFromRequest(request: Request): Promise<KioskDoc | null> {
  const secret = request.headers.get('x-kiosk') ?? ''
  if (!/^[0-9a-f]{64}$/.test(secret)) return null
  const k = (await kioskRef().get()).data() as KioskDoc | undefined
  if (!k?.secretHash) return null
  const a = Buffer.from(sha(secret), 'hex')
  const b = Buffer.from(k.secretHash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b) ? k : null
}

export async function kioskStatus(): Promise<{
  paired: boolean
  pairedAt?: string
  current: KioskCurrent | null
  lastTimeout: KioskTimeout | null
}> {
  let k = (await kioskRef().get()).data() as KioskDoc | undefined
  if (k?.current && !liveCurrent(k)) {
    await timeoutKiosk(k.current.orderId, 'stale')
    k = (await kioskRef().get()).data() as KioskDoc | undefined
  }
  return { paired: !!k?.secretHash, pairedAt: k?.pairedAt, current: k?.current ?? null, lastTimeout: k?.lastTimeout ?? null }
}

/** The order closed unfinished — left untouched ("idle") or sent over an hour
 *  ago ("stale"). Only if it is still the one showing. */
export async function timeoutKiosk(orderId: string, why: KioskTimeout['why']): Promise<void> {
  const k = (await kioskRef().get()).data() as KioskDoc | undefined
  if (!k?.current || k.current.orderId !== orderId) return
  await kioskRef().set(
    { current: null, lastTimeout: { orderId, label: k.current.label ?? '', at: new Date().toISOString(), why } },
    { merge: true },
  )
}

export async function unpairKiosk(): Promise<void> {
  await kioskRef().delete().catch(() => undefined)
  await pairRef().delete().catch(() => undefined)
}

/** Staff: put an order on the iPad (replacing whatever was there). */
export async function sendToKiosk(
  orderId: string,
  label: string,
  uid: string,
): Promise<'ok' | 'not_paired' | 'bad_order' | 'already_signed'> {
  const k = (await kioskRef().get()).data() as KioskDoc | undefined
  if (!k?.secretHash) return 'not_paired'
  const o = await adminDb.doc(`orders/${orderId}`).get()
  if (!o.exists) return 'bad_order'
  if (o.data()?.signature) return 'already_signed'
  await kioskRef().set(
    {
      current: { orderId, label: label.slice(0, 200), sentAt: new Date().toISOString(), sentBy: uid },
      // A fresh send of the same order is not "timed out" any more.
      ...(k.lastTimeout?.orderId === orderId ? { lastTimeout: null } : {}),
    },
    { merge: true },
  )
  return 'ok'
}

export async function clearKiosk(orderId?: string): Promise<void> {
  const k = (await kioskRef().get()).data() as KioskDoc | undefined
  if (!k?.current) return
  if (orderId && k.current.orderId !== orderId) return
  await kioskRef().set({ current: null }, { merge: true })
}

/** What the iPad should show now — a signed or deleted order is cleared first. */
export async function kioskNow(k: KioskDoc): Promise<string | null> {
  const id = k.current?.orderId
  if (!id) return null
  if (!liveCurrent(k)) {
    await timeoutKiosk(id, 'stale')
    return null
  }
  const o = await adminDb.doc(`orders/${id}`).get()
  if (!o.exists || o.data()?.signature) {
    await clearKiosk(id)
    return null
  }
  return id
}
