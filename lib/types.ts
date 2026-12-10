// ============================================================
// Domain model for party-rental-app
// Mirrors the paper order card + the digital order lifecycle.
// ============================================================

// ---- Order lifecycle ----
export type OrderStatus =
  | 'draft'        // staff created, not shared yet
  | 'sent'         // link shared with customer
  | 'signed'       // customer agreed to waiver + signed
  | 'deposit_paid' // owner marked deposit received
  | 'confirmed'    // signed AND deposit paid (auto)
  | 'delivered'    // items dropped at venue
  | 'picked_up'    // items returned
  | 'balance_paid' // final payment received
  | 'completed'    // final receipt sent, done

export const STATUS_LABELS: Record<OrderStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  signed: 'Signed',
  deposit_paid: 'Down Payment Paid',
  confirmed: 'Down Payment Paid',
  delivered: 'Delivered',
  picked_up: 'Picked Up',
  balance_paid: 'Balance Paid',
  completed: 'Completed',
}

// ---- Line items (the rental table on the card) ----
// Each row may carry sub-type checkboxes (e.g. tables: round/square/folding).
export interface LineItem {
  key: string          // unique row id, e.g. "tables", "tables-<id>" (extra row), "other-<id>"
  catalogKey?: string  // which catalog entry this row is (lets a type repeat, e.g. two "Tables" rows)
  label: string        // "TABLES"
  qty: number | null
  options?: string[]   // selected sub-types, e.g. ["round","folding"]
  amount: number | null
  description?: string // free-text name, used for custom "Other" rows
  note?: string        // per-item details/notes (any item)
}

// Display name for a line item (the custom text for "Other" rows, else label).
export function itemName(i: { key: string; label: string; description?: string }): string {
  if (i.key.startsWith('other')) return (i.description || '').trim() || 'Other'
  return i.label
}

// Canonical catalog used to render a fresh order form.
export const ITEM_CATALOG: { key: string; label: string; options?: string[] }[] = [
  { key: 'tables', label: 'Tables', options: ['Round', 'Square', 'Folding', 'Kids'] },
  { key: 'chairs', label: 'Chairs', options: ['Wood', 'White', 'Kids'] },
  { key: 'jumpers', label: 'Jumpers', options: ['Regular', 'Big Slide', 'Dbl Slide', 'Obstacles', 'Slide'] },
  { key: 'bathrooms', label: 'Bathrooms', options: ['Single', 'Hand Wash Inside', 'Hand Wash Outside'] },
  { key: 'helium', label: 'Helium' },
  { key: 'tablecloths', label: 'Tablecloths', options: ['Round', 'Rectangle'] },
  { key: 'seat_covers', label: 'Seat Covers' },
  { key: 'balloons', label: 'Balloons' },
  { key: 'tents', label: 'Tents', options: ['10x20', '10x30', '16x20', '16x30', '20x20', '20x30', '20x40', '30x30', '30x40', 'Other'] },
  { key: 'heaters', label: 'Heaters' },
]

export type SurfaceType = 'grass' | 'cement' | 'dirt' | 'house' | 'park'
export const SURFACE_TYPES: SurfaceType[] = ['grass', 'cement', 'dirt', 'house', 'park']

// Where the setup happens. Public property (e.g. a park) needs no media consent,
// so the social-media consent clause is omitted from the contract for public jobs.
export type PropertyType = 'private' | 'public'

// 'card' is a label only: the customer pays by credit/debit card through the
// business directly (phone or in person). No card number, expiry or CVV is ever
// entered into or stored by this app — it just records which method they chose.
// 'pending' = the customer hasn't decided how they'll pay yet. Unlike leaving the
// method blank (which prints nothing and looks like an omission), it prints as
// "Pending · Pago pendiente" on the customer's copy.
export type PaymentMethod = 'zelle' | 'square' | 'cash' | 'card' | 'pending'

// Bilingual, because these print on the copy handed to the customer.
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  zelle: 'Zelle',
  square: 'Square',
  cash: 'Cash · Efectivo',
  card: 'Credit/Debit card · Tarjeta',
  pending: 'Pending · Pago pendiente',
}

export function paymentMethodLabel(m: string | null | undefined): string {
  return (m && PAYMENT_METHOD_LABELS[m as PaymentMethod]) || ''
}

// ---- Driver's license photo ----
export interface DLPhoto {
  storagePath: string   // path in Firebase Storage (owner-read only)
  uploadedAt: string    // ISO
  source: 'staff' | 'customer'
}

// ---- Setup photo (review funnel; marketing asset, not purged) ----
export interface SetupPhoto {
  storagePath: string
  uploadedAt: string
  selected: boolean          // included in the customer gallery/email
  producerSelected?: boolean // included in the producer (content creator) send
}

// ---- Video clip (walkthrough or testimonial; auto-purged after 20 days) ----
export interface VideoClip {
  storagePath: string
  type: 'walkthrough' | 'testimonial'
  uploadedAt: string
  purgeAfter: string    // uploadedAt + 20 days
  selected?: boolean          // included in the customer gallery (walkthrough)
  producerSelected?: boolean  // included in the producer (content creator) send
  releaseAgreedAt?: string     // testimonials: when the release was accepted
  releaseTextSnapshot?: string // exact release text agreed to
}

// ---- Signature record (frozen at signing time) ----
export interface SignatureRecord {
  signatureDataUrl: string   // base64 PNG of the drawn signature
  signedAt: string           // ISO, server timestamp
  ipAddress: string          // captured server-side
  waiverScrolled: boolean
  waiverAgreed: boolean
  waiverVersion: string      // version of waiver text agreed to
  waiverTextSnapshot: string // exact waiver text at signing
  orderSnapshot: string      // JSON snapshot of the order at signing
}

// ---- Customer contact + event details ----
export interface CustomerInfo {
  firstName: string
  lastName: string
  phone: string
  email: string
  address: string
  address2: string
  city: string
  state: string
  zip: string
}

// Full display name from first/last; falls back to a legacy `name` field
// so orders created before the split still render correctly.
export function customerName(c: {
  firstName?: string
  lastName?: string
  name?: string
}): string {
  const full = [c.firstName, c.lastName].filter(Boolean).join(' ').trim()
  return full || c.name || ''
}

export interface EventInfo {
  eventName?: string     // optional label for the event (e.g. "Maria's Quinceañera")
  eventDate: string      // ISO date — event start date
  deliveryTime: string
  pickupDate: string     // ISO date — pickup date
  pickupTime: string
  surfaces: SurfaceType[]
  stairs: boolean
  propertyType?: PropertyType // defaults to 'private' (consent clause shown); legacy orders lack it
  notes: string          // setup notes (stairs, surface, access) — "Surface & notes"
  // Scheduling notes that belong with the dates: "deliver the night before",
  // "call 30 min before arriving". Separate from the setup notes above.
  dateNotes?: string
}

export interface Totals {
  subtotal: number | null
  deliveryFee: number | null
  tax: number | null
  total: number | null
  // Down payment toward the rental total (auto 50%). Shown to people as "Down
  // payment"; the field keeps its original name because Square links, the
  // webhook and order statuses all key off it.
  deposit: number | null
  balance: number | null
  miles: number | null
}

// ---- The order document (Firestore: orders/{id}) ----
export interface Order {
  id: string
  status: OrderStatus
  createdAt: string
  updatedAt: string
  todaysDate: string
  customer: CustomerInfo
  event: EventInfo
  items: LineItem[]
  totals: Totals

  // Refundable security (damage) deposit. Deliberately NOT a line item and NOT
  // part of totals: it isn't rental income, must never be taxed, and comes back
  // to the customer. It's collected up front together with the down payment, so
  // marking the down payment paid counts it as collected.
  securityDeposit?: number | null
  securityDepositReturnedAt?: string | null

  // marketing / lead source — "how did they hear about us?"
  referralSource: string       // one of REFERRAL_SOURCES, or '' if unset
  referralOtherDetail: string  // free text when referralSource === 'Other'
  referralComment: string      // optional notes (e.g. "referred by Jane Smith")

  // payments
  paymentMethod: PaymentMethod | null
  // Optional free-text note the owner can add. Shown to staff and appended to the
  // Square checkout title so the customer sees the specifics.
  paymentNote: string
  squareLink: string | null
  // Auto-generated Square deposit payment link (Phase 1). squareDepositOrderId
  // is the Square order id we match incoming webhooks against; squareDepositAmount
  // is the deposit (in dollars) the link was created for, to flag a stale link if
  // the order total later changes.
  squareDepositLink: string | null
  squareDepositOrderId: string | null
  squareDepositAmount: number | null
  // Square link for the amount currently owed (Phase 2). Full total if nothing's
  // been paid (customer pays everything on delivery), else the remaining balance.
  squareBalanceLink: string | null
  squareBalanceOrderId: string | null
  squareBalanceAmount: number | null
  // Manually-pasted balance link (manual mode): owner makes the link in Square and
  // pastes it here. Shown to the customer (Text/Share) and on the crew job ticket.
  squareBalanceLinkManual: string | null
  depositPaid: boolean
  depositPaidAt: string | null
  // Set when the deposit was marked paid automatically by the Square webhook
  // (vs. Oscar marking it by hand).
  depositPaidVia: 'square' | 'manual' | null
  balancePaid: boolean
  balancePaidAt: string | null
  balancePaidVia: 'square' | 'manual' | null

  // fulfillment
  sentAt: string | null
  deliveredAt: string | null
  pickedUpAt: string | null
  completedAt: string | null

  // signing
  signature: SignatureRecord | null

  // driver's license photos (owner-read only; auto-purged 30d after event)
  dlPhotos: DLPhoto[]
  dlPurgeAfter: string | null   // ISO; set to eventDate + 30 days
  // Google Calendar event ids for this order, so a reschedule moves the existing
  // events instead of leaving duplicates, and a delete can clean them up.
  gcalDeliveryEventId?: string | null
  gcalPickupEventId?: string | null
  gcalSyncedAt?: string | null
  // calendarKey() as of the last successful sync — see that function.
  gcalSyncedKey?: string | null

  // setup photos + review funnel (kept; not purged)
  setupPhotos: SetupPhoto[]
  photosSentAt: string | null

  // when true, the customer gallery page also shows a "leave a video review"
  // button (links to the testimonial recorder). Owner opts in per customer.
  requestTestimonial?: boolean

  // videos (walkthrough / testimonial) — 20-day auto-purge
  videos?: VideoClip[]

  receiptSentAt?: string | null

  // set when the owner prints/saves the paper contract from the print page, so
  // the orders list can flag orders that haven't been printed before delivery.
  printedAt?: string | null

  // social-media consent captured at signing (optional; doesn't block signing)
  mediaConsent?: boolean
  mediaConsentAt?: string | null
  mediaConsentText?: string | null // snapshot of the exact text agreed to

  // archive (hides from the default dashboard list; record is kept)
  archived?: boolean
  archivedAt?: string | null
}
