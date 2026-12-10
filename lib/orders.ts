import {
  collection,
  addDoc,
  doc,
  updateDoc,
  getDoc,
} from 'firebase/firestore'
import { db } from './firebase/client'
import {
  Order,
  LineItem,
  Totals,
  CustomerInfo,
  ITEM_CATALOG,
} from './types'

// A draft order while it's being filled out (no id/timestamps yet).
export type OrderDraft = Omit<Order, 'id' | 'createdAt' | 'updatedAt'>

function todayISO(): string {
  // Local calendar date (not UTC) — avoids rolling to "tomorrow" in the evening.
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 10)
}

// "14:30" -> "2:30 PM" for friendly display.
// Fingerprint of only the fields the calendar events are built from. Comparing
// this against the value stored at sync time is what makes "needs re-sync"
// trustworthy: marking an order delivered or paid bumps updatedAt without
// touching anything on the calendar, so a plain timestamp comparison would cry
// wolf on every unrelated save.
export function calendarKey(o: Order | OrderDraft): string {
  const c = o.customer
  return [
    o.event.eventDate,
    o.event.deliveryTime,
    o.event.pickupDate,
    o.event.pickupTime,
    o.event.dateNotes || '',
    [c.firstName, c.lastName].filter(Boolean).join(' ').trim(),
    [c.address, c.address2, c.city, c.state, c.zip].filter(Boolean).join(', '),
    o.items
      .filter((i) => i.qty || i.amount)
      .map((i) => `${i.key}:${i.qty ?? ''}`)
      .join(','),
  ].join('|')
}

// The business is in Los Angeles. Timestamps are shown in its zone so a page
// rendered on the server (UTC) and one rendered on a phone agree on the date.
export const BUSINESS_TIME_ZONE = 'America/Los_Angeles'

// U.S. date for display: MM/DD/YYYY, on every screen, printout and email.
// Accepts a plain "YYYY-MM-DD" — formatted from its parts, never through Date,
// which would read it as midnight UTC and show the previous day in California —
// or a full ISO timestamp. Fixed to en-US rather than the device language, so a
// Spanish-language phone does not print 27/11/2026.
export function formatDate(v: string | null | undefined): string {
  if (!v) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (m) return `${m[2]}/${m[3]}/${m[1]}`
  const d = new Date(v)
  if (isNaN(d.getTime())) return v
  return d.toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    timeZone: BUSINESS_TIME_ZONE,
  })
}

// MM/DD/YYYY h:mm AM/PM for a timestamp (signed at, last synced, last sent…).
export function formatDateTime(v: string | null | undefined): string {
  if (!v) return ''
  const d = new Date(v)
  if (isNaN(d.getTime())) return v
  const time = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: BUSINESS_TIME_ZONE,
  })
  return `${formatDate(v)} ${time}`
}

export function formatTime(hhmm: string | null | undefined): string {
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map(Number)
  if (isNaN(h) || isNaN(m)) return hhmm
  const ampm = h < 12 ? 'AM' : 'PM'
  const hr = h % 12 || 12
  return `${hr}:${String(m).padStart(2, '0')} ${ampm}`
}

let otherCounter = 0
export function newOtherItem(): LineItem {
  otherCounter += 1
  return {
    key: `other-${Date.now()}-${otherCounter}`,
    label: 'Other',
    qty: null,
    options: [],
    amount: null,
    description: '',
  }
}

export function isOtherItem(i: LineItem): boolean {
  return i.key.startsWith('other')
}

// Fresh blank order with one empty LineItem per catalog entry + one custom "Other".
export function buildEmptyOrder(): OrderDraft {
  const items: LineItem[] = ITEM_CATALOG.map((c) => ({
    key: c.key,
    catalogKey: c.key,
    label: c.label,
    qty: null,
    options: [],
    amount: null,
  }))
  items.push(newOtherItem())

  return {
    status: 'draft',
    todaysDate: todayISO(),
    customer: { firstName: '', lastName: '', phone: '', email: '', address: '', address2: '', city: '', state: 'CA', zip: '' },
    event: {
      eventName: '',
      eventDate: '',
      deliveryTime: '',
      pickupDate: '',
      pickupTime: '',
      surfaces: [],
      stairs: false,
      propertyType: 'private',
      notes: '',
      dateNotes: '',
    },
    items,
    totals: {
      subtotal: null,
      deliveryFee: null,
      tax: null,
      total: null,
      deposit: null,
      balance: null,
      miles: null,
    },
    securityDeposit: null,
    securityDepositReturnedAt: null,
    referralSource: '',
    referralOtherDetail: '',
    referralComment: '',
    paymentMethod: null,
    paymentNote: '',
    squareLink: null,
    squareDepositLink: null,
    squareDepositOrderId: null,
    squareDepositAmount: null,
    squareBalanceLink: null,
    squareBalanceOrderId: null,
    squareBalanceAmount: null,
    squareBalanceLinkManual: null,
    depositPaid: false,
    depositPaidAt: null,
    depositPaidVia: null,
    balancePaid: false,
    balancePaidAt: null,
    balancePaidVia: null,
    sentAt: null,
    deliveredAt: null,
    pickedUpAt: null,
    completedAt: null,
    signature: null,
    dlPhotos: [],
    dlPurgeAfter: null,
    setupPhotos: [],
    photosSentAt: null,
    videos: [],
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100

// Recompute derived totals. Tax auto-calculates from taxRate (% of the items
// subtotal) unless taxManual; deposit defaults to 50% unless depositManual.
export function recalcTotals(
  items: LineItem[],
  t: Totals,
  opts: { taxRate?: number; taxManual?: boolean; depositManual?: boolean } = {},
): Totals {
  const itemsSum = items.reduce((sum, i) => sum + (i.amount || 0), 0)
  const subtotal = itemsSum + (t.deliveryFee || 0)
  const tax = opts.taxManual
    ? t.tax || 0
    : r2(itemsSum * ((opts.taxRate || 0) / 100))
  const total = subtotal + tax
  const deposit =
    opts.depositManual && t.deposit != null ? t.deposit : r2(total / 2)
  const balance = r2(total - deposit)
  return {
    ...t,
    subtotal: r2(subtotal),
    tax: r2(tax),
    total: r2(total),
    deposit,
    balance,
  }
}

// Fixed retention windows (hardcoded — not owner-configurable). The clocks run
// off the event/upload date, never off "completed", so media always expires
// even if an order is never marked complete.
export const DL_RETENTION_DAYS = 30 // driver's-license photos: after the event

// N days after the event date (for DL photo auto-purge).
export function purgeDateFromEvent(eventDate: string, days = DL_RETENTION_DAYS): string | null {
  if (!eventDate) return null
  const d = new Date(eventDate)
  if (isNaN(d.getTime())) return null
  d.setDate(d.getDate() + days)
  return d.toISOString()
}

// Create a new order document; returns the new id.
export async function createOrder(draft: OrderDraft, purgeDays = DL_RETENTION_DAYS): Promise<string> {
  const now = new Date().toISOString()
  const payload = {
    ...draft,
    dlPurgeAfter: purgeDateFromEvent(draft.event.eventDate, purgeDays),
    createdAt: now,
    updatedAt: now,
  }
  const ref = await addDoc(collection(db, 'orders'), payload)
  return ref.id
}

export async function updateOrder(
  id: string,
  patch: Partial<Order>,
): Promise<void> {
  await updateDoc(doc(db, 'orders', id), {
    ...patch,
    updatedAt: new Date().toISOString(),
  })
}

export async function getOrder(id: string): Promise<Order | null> {
  const snap = await getDoc(doc(db, 'orders', id))
  if (!snap.exists()) return null
  return { id: snap.id, ...(snap.data() as Omit<Order, 'id'>) }
}

export function money(n: number | null | undefined): string {
  if (n == null) return '—'
  return `$${n.toFixed(2)}`
}

// One-line delivery address from the customer fields (skips blanks).
export function fullAddress(c: Partial<CustomerInfo>): string {
  const street = [c.address, c.address2].filter((x) => x && x.trim()).join(', ')
  const region = [c.city, c.state].filter((x) => x && x.trim()).join(', ')
  const cityZip = [region, c.zip].filter((x) => x && x.trim()).join(' ')
  return [street, cityZip].filter(Boolean).join(', ')
}

// Google Maps link for the delivery address (opens directions/search on mobile).
export function mapsHref(c: Partial<CustomerInfo>): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress(c))}`
}

// Derive the furthest-along lifecycle status purely from flags/timestamps.
// signed + deposit auto-advances to "confirmed"; everything else is linear.
// What the customer still owes right now: the full total if nothing's been paid
// (they're paying everything on delivery), otherwise the remaining balance.
export function amountOwed(o: Order): number {
  const total = o.totals.total || 0
  const deposit = o.totals.deposit || 0
  const balance = o.totals.balance != null ? o.totals.balance : Math.max(0, total - deposit)
  const paid = (o.depositPaid ? deposit : 0) + (o.balancePaid ? balance : 0)
  return Math.max(0, Math.round((total - paid) * 100) / 100)
}

// The refundable security deposit, or 0. Kept separate from amountOwed on
// purpose: amountOwed is rental money (it sizes Square links), whereas this is
// held and handed back.
export function securityDepositOf(o: { securityDeposit?: number | null }): number {
  return o.securityDeposit && o.securityDeposit > 0 ? o.securityDeposit : 0
}

// Security deposit still to be collected. It's taken up front with the down
// payment, so it counts as collected once the down payment — or the whole
// rental — is marked paid.
export function securityDepositDue(o: Order): number {
  if (o.depositPaid || o.balancePaid) return 0
  return securityDepositOf(o)
}

// What the customer has paid so far and what is still pending, counting the
// refundable security deposit (collected with the down payment). Marking the
// balance paid means the order is settled in full — the same reading the
// timeline and the crew ticket use, since cash jobs are often paid all at once.
export function paymentStatus(o: Order): { paid: number; pending: number; owedTotal: number } {
  const owedTotal = r2((o.totals.total || 0) + securityDepositOf(o))
  const paid = o.balancePaid
    ? owedTotal
    : o.depositPaid
      ? r2((o.totals.deposit || 0) + securityDepositOf(o))
      : 0
  return { paid, pending: r2(Math.max(0, owedTotal - paid)), owedTotal }
}

// What the customer pays at signing: down payment plus the refundable deposit.
export function dueUpFront(o: { totals: Totals; securityDeposit?: number | null }): number {
  return r2((o.totals.deposit || 0) + securityDepositOf(o))
}

export function deriveStatus(o: Order): Order['status'] {
  if (o.completedAt) return 'completed'
  if (o.balancePaid) return 'balance_paid'
  if (o.pickedUpAt) return 'picked_up'
  if (o.deliveredAt) return 'delivered'
  if (o.signature && o.depositPaid) return 'confirmed'
  if (o.depositPaid) return 'deposit_paid'
  if (o.signature) return 'signed'
  if (o.sentAt) return 'sent'
  return 'draft'
}

// Apply a patch, recompute status from the merged result, and persist.
export async function applyOrderAction(
  order: Order,
  patch: Partial<Order>,
): Promise<void> {
  const merged = { ...order, ...patch }
  await updateOrder(order.id, { ...patch, status: deriveStatus(merged) })
}

export function customerLink(orderId: string): string {
  // Prefer the actual origin the owner is on (client-side) so links always
  // match wherever the app is hosted; fall back to env for any server use.
  const base =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  return `${base.replace(/\/$/, '')}/order/${orderId}`
}
