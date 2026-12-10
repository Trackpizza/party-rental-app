'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { doc, onSnapshot } from 'firebase/firestore'
import { db } from '@/lib/firebase/client'
import { Order, STATUS_LABELS, customerName, itemName, paymentMethodLabel } from '@/lib/types'
import { money, applyOrderAction, updateOrder, customerLink, formatTime, fullAddress, mapsHref, amountOwed, buildEmptyOrder, calendarKey, securityDepositOf, dueUpFront, formatDate, formatDateTime } from '@/lib/orders'
import type { OrderDraft } from '@/lib/orders'
import OwnerDLPhotos from '@/components/OwnerDLPhotos'
import OwnerCrewPhotos from '@/components/OwnerCrewPhotos'
import OwnerCustomerPhotos from '@/components/OwnerCustomerPhotos'
import OwnerTestimonial from '@/components/OwnerTestimonial'
import OwnerContentCreation from '@/components/OwnerContentCreation'
import Collapsible from '@/components/Collapsible'
import ShareButton from '@/components/ShareButton'
import OwnerSendJob from '@/components/OwnerSendJob'
import TextCustomer from '@/components/TextCustomer'
import KioskSendButton from '@/components/KioskSendButton'
import ManualBalanceLink from '@/components/ManualBalanceLink'
import { CLONE_KEY } from '@/components/OrderForm'
import { syncOrderCalendar } from '@/lib/calendarClient'
import { getBusinessSettings } from '@/lib/settings'
import { useToast } from '@/components/Toast'

const business = process.env.NEXT_PUBLIC_BUSINESS_NAME || 'Party Rentals'

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [order, setOrder] = useState<Order | null>(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [note, setNote] = useState('')
  const [cc, setCc] = useState('')
  const [sendingLink, setSendingLink] = useState(false)
  const [dlNote, setDlNote] = useState('')
  const [dlCc, setDlCc] = useState('')
  const [sendingDl, setSendingDl] = useState(false)
  const [sqLoading, setSqLoading] = useState(false)
  const [sqBalLoading, setSqBalLoading] = useState(false)
  const [rcptTo, setRcptTo] = useState('')
  const [rcptCc, setRcptCc] = useState('')
  const [rcptBcc, setRcptBcc] = useState('')
  const [rcptNote, setRcptNote] = useState('')
  const [sendingRcpt, setSendingRcpt] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [squareAuto, setSquareAuto] = useState(false)
  const [requireDl, setRequireDl] = useState(true)
  const [zelle, setZelle] = useState('')
  const [calendarSync, setCalendarSync] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    getBusinessSettings()
      .then((b) => {
        setSquareAuto(b.squareAutoLinks)
        setRequireDl(b.requireDl)
        setZelle(b.zelleNumber)
        setCalendarSync(b.calendarSync && !!b.calendarId)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'orders', id),
      (snap) => {
        setOrder(snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Order, 'id'>) }) : null)
        setLoading(false)
      },
      () => setLoading(false),
    )
    return () => unsub()
  }, [id])

  // Prefill the receipt recipient with the customer's email once loaded.
  useEffect(() => {
    if (order?.customer.email && !rcptTo) setRcptTo(order.customer.email)
  }, [order, rcptTo])

  if (loading) return (
    <div className="space-y-4 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-3 w-16 rounded bg-gray-200" />
          <div className="h-6 w-52 rounded bg-gray-300" />
        </div>
        <div className="flex gap-2">
          {[1, 2, 3].map((n) => <div key={n} className="h-8 w-16 rounded-lg bg-gray-200" />)}
        </div>
      </div>
      <div className="h-16 rounded-2xl bg-white shadow-sm" />
      <div className="h-48 rounded-2xl bg-white shadow-sm" />
      <div className="h-32 rounded-2xl bg-white shadow-sm" />
    </div>
  )
  if (!order)
    return (
      <div className="text-center">
        <p className="text-gray-500">Order not found.</p>
        <button onClick={() => router.push('/admin')} className="mt-4 text-brand underline">
          Back to orders
        </button>
      </div>
    )

  const link = customerLink(order.id)
  const address = fullAddress(order.customer)

  async function sendSigningLink() {
    if (!order) return
    setSendingLink(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/send-signing-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note, cc }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed')
      toast(`Sent to ${json.to}${json.cc ? ` (cc ${json.cc})` : ''}`)
      setNote('')
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSendingLink(false)
    }
  }

  async function sendDlRetake() {
    if (!order) return
    setSendingDl(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/send-dl-retake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: dlNote, cc: dlCc }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed')
      toast(`Sent to ${json.to}${json.cc ? ` (cc ${json.cc})` : ''}`)
      setDlNote('')
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSendingDl(false)
    }
  }

  async function createSquareDepositLink() {
    if (!order) return
    setSqLoading(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/square-link`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed')
      toast(`Deposit link ready (${money(json.amount)})`)
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSqLoading(false)
    }
  }

  async function createSquareBalanceLink() {
    if (!order) return
    setSqBalLoading(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/square-balance-link`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed')
      toast(`Payment link ready (${money(json.amount)})`)
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSqBalLoading(false)
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(link)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const act = (patch: Partial<Order>) => order && applyOrderAction(order, patch)

  function cloneOrder() {
    if (!order) return
    const cloned: OrderDraft = {
      ...buildEmptyOrder(),
      customer: { ...order.customer },
      event: { ...order.event, eventDate: '', pickupDate: '', deliveryTime: '', pickupTime: '' },
      items: order.items.map((i) => ({ ...i })),
      totals: { ...order.totals },
      paymentMethod: order.paymentMethod,
      paymentNote: '',
      securityDeposit: order.securityDeposit ?? null,
      referralSource: order.referralSource || '',
      referralOtherDetail: order.referralOtherDetail || '',
      referralComment: order.referralComment || '',
    }
    try { localStorage.setItem(CLONE_KEY, JSON.stringify(cloned)) } catch {}
    router.push('/admin/orders/new')
  }

  async function syncCalendar() {
    if (!order) return
    setSyncing(true)
    const r = await syncOrderCalendar(order.id)
    setSyncing(false)
    if (r.ok) toast(r.skipped ? r.skipped : 'Calendar updated')
    else toast(r.error || 'Calendar sync failed', 'error')
  }

  async function toggleArchive() {
    if (!order) return
    await updateOrder(
      order.id,
      order.archived
        ? { archived: false, archivedAt: null }
        : { archived: true, archivedAt: new Date().toISOString() },
    )
  }

  async function deleteOrder() {
    if (!order) return
    if (!window.confirm('Permanently delete this order and any uploaded files? This cannot be undone.')) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/delete`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed')
      router.push('/admin')
    } catch (e: any) {
      toast(e.message, 'error')
      setDeleting(false)
    }
  }

  async function markCompleted() {
    if (!order) return
    setCompleting(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/complete`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed')
      toast('Marked completed')
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setCompleting(false)
    }
  }

  async function sendReceipt() {
    if (!order) return
    setSendingRcpt(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/send-receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: rcptTo, cc: rcptCc, bcc: rcptBcc, note: rcptNote }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Failed')
      toast(`Receipt sent to ${json.to}${json.cc ? ` (cc ${json.cc})` : ''}${json.bcc ? ` (bcc ${json.bcc})` : ''}`)
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setSendingRcpt(false)
    }
  }
  const activeItems = order.items.filter(
    (i) => i.qty || i.amount || (i.options && i.options.length) || i.description || i.note,
  )

  // On the calendar at all, and whether what was synced still matches the order.
  // The fingerprint — not updatedAt — decides staleness, so marking an order
  // delivered or paid does not falsely flag the calendar as out of date.
  const onCalendar = !!(order.gcalDeliveryEventId || order.gcalPickupEventId)
  const calStale =
    onCalendar && !!order.gcalSyncedKey && order.gcalSyncedKey !== calendarKey(order)

  // Status timeline steps — each step is "done" once the relevant milestone is reached.
  const timelineSteps = [
    { label: 'Contract Sent', done: !!(order.sentAt || order.signature) },
    { label: 'Signed', done: !!order.signature },
    // Paying the balance in full satisfies the deposit — cash jobs often skip
    // the deposit entirely and settle on delivery.
    { label: 'Down Payment', done: !!(order.depositPaid || order.balancePaid) },
    { label: 'Delivered', done: !!order.deliveredAt },
    { label: 'Picked Up', done: !!order.pickedUpAt },
    { label: 'Complete', done: !!order.completedAt },
  ]
  // Progress runs to the last *consecutively* completed step, not the highest one
  // that happens to be done. Milestones do complete out of order (delivered before
  // any payment lands), and taking the max would draw a filled bar straight through
  // a step still showing as incomplete.
  const firstIncomplete = timelineSteps.findIndex((s) => !s.done)
  const currentStep =
    firstIncomplete === -1 ? timelineSteps.length - 1 : firstIncomplete - 1

  return (
    <div className="space-y-5 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button onClick={() => router.push('/admin')} className="no-print text-sm text-gray-400 hover:text-gray-600">
            ← Orders
          </button>
          <h1 className="text-xl font-bold">{customerName(order.customer) || 'Unnamed customer'}</h1>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={() => router.push(`/admin/orders/${order.id}/edit`)} className="no-print rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:border-brand">
            Edit
          </button>
          <button onClick={cloneOrder} className="no-print rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:border-brand" title="Clone this order as a new draft">
            Clone
          </button>
          <button onClick={toggleArchive} className="no-print rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:border-brand">
            {order.archived ? 'Unarchive' : 'Archive'}
          </button>
          <button onClick={() => router.push(`/admin/orders/${order.id}/print`)} className="no-print rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:border-brand">
            Print / PDF
          </button>
        </div>
      </div>

      {/* Status timeline */}
      <div className="no-print rounded-2xl bg-white px-4 py-4 shadow-sm">
        <div className="relative flex items-start justify-between">
          {/* connecting line */}
          {/* Steps are evenly spaced flex cells, so node i sits at
              ((i + 0.5) / n) of the width. Both rails start and end on a node
              centre rather than the container edge. */}
          <div
            className="absolute top-3 h-0.5 bg-gray-200"
            style={{ left: `${50 / timelineSteps.length}%`, right: `${50 / timelineSteps.length}%` }}
            aria-hidden="true"
          />
          <div
            className="absolute top-3 h-0.5 bg-brand transition-all"
            style={{
              left: `${50 / timelineSteps.length}%`,
              width: currentStep < 0 ? '0%' : `${(currentStep / timelineSteps.length) * 100}%`,
            }}
            aria-hidden="true"
          />
          {timelineSteps.map((step, i) => (
            <div key={step.label} className="relative flex flex-1 flex-col items-center gap-1.5">
              <div className={`z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold ${
                step.done
                  ? 'border-brand bg-brand text-white'
                  : i === currentStep + 1
                    ? 'border-brand bg-white text-brand'
                    : 'border-gray-300 bg-white text-gray-300'
              }`}>
                {step.done ? '✓' : i + 1}
              </div>
              <p className={`text-center text-[10px] leading-tight ${
                step.done ? 'font-semibold text-brand' : i === currentStep + 1 ? 'text-gray-600' : 'text-gray-300'
              }`}>
                {step.label}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Customer & delivery */}
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold text-gray-800">Customer &amp; delivery</h2>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          {order.event.eventName && (
            <div className="sm:col-span-2">
              <p className="text-xs text-gray-400">Event</p>
              <p className="font-medium text-gray-700">{order.event.eventName}</p>
            </div>
          )}
          <div>
            <p className="text-xs text-gray-400">Name</p>
            <p className="font-medium text-gray-700">{customerName(order.customer) || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">Phone</p>
            {order.customer.phone ? (
              <a href={`tel:${order.customer.phone.replace(/[^\d+]/g, '')}`} className="font-medium text-brand underline">
                {order.customer.phone}
              </a>
            ) : (
              <p className="font-medium text-gray-700">—</p>
            )}
          </div>
          <div>
            <p className="text-xs text-gray-400">Email</p>
            {order.customer.email ? (
              <a href={`mailto:${order.customer.email}`} className="break-all font-medium text-brand underline">
                {order.customer.email}
              </a>
            ) : (
              <p className="font-medium text-gray-700">—</p>
            )}
          </div>
          <div>
            <p className="text-xs text-gray-400">Delivery address</p>
            {address ? (
              <>
                <p className="font-medium text-gray-700">{address}</p>
                <a href={mapsHref(order.customer)} target="_blank" rel="noreferrer" className="no-print text-sm text-brand underline">
                  📍 Open in Maps
                </a>
              </>
            ) : (
              <p className="font-medium text-gray-700">—</p>
            )}
          </div>
          {(order.referralSource || order.referralComment) && (
            <div>
              <p className="text-xs text-gray-400">How they heard about us</p>
              <p className="font-medium text-gray-700">
                {order.referralSource === 'Other' && order.referralOtherDetail
                  ? `Other — ${order.referralOtherDetail}`
                  : order.referralSource || '—'}
              </p>
              {order.referralComment && (
                <p className="text-sm text-gray-500">{order.referralComment}</p>
              )}
            </div>
          )}
        </div>
      </section>

      <SectionDivider />

      {/* Send signing link */}
      <Collapsible
        title="Send signing link to customer"
        // Open until it is signed: right after saving a new order, the iPad
        // button is the next thing Oscar needs at the counter.
        defaultOpen={!order.signature}
        subtitle={
          order.signature
            ? 'Signed'
            : `In the store: 📲 Send to the iPad · or send the link${order.customer.email ? ` to ${order.customer.email}` : ''}`
        }
        badge={
          order.signature ? (
            <StatusChip label="Signed" tone="good" />
          ) : order.sentAt ? (
            <StatusChip label="Sent — awaiting signature" tone="warn" />
          ) : (
            <StatusChip label="Not sent" tone="neutral" />
          )
        }
      >
        {/* In the store: the counter iPad (a paired kiosk, never signed in). */}
        {!order.signature && (
          <div className="mb-4 border-b border-gray-100 pb-4">
            <p className="mb-2 text-sm font-medium text-gray-700">Customer is here in the store?</p>
            <KioskSendButton
              orderId={order.id}
              label={[customerName(order.customer), order.event.eventName, formatDate(order.event.eventDate)]
                .filter(Boolean)
                .join(' — ')}
            />
            <p className="mt-3 text-sm font-medium text-gray-700">Or send them the link:</p>
          </div>
        )}
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a personal note (optional) — appears in a green box at the top of the email…"
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
        />
        <input
          type="email"
          value={cc}
          onChange={(e) => setCc(e.target.value)}
          placeholder="CC (optional) — e.g. spouse's email"
          className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
        />

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            onClick={sendSigningLink}
            disabled={!order.customer.email || sendingLink}
            className="rounded-lg bg-brand px-5 py-2.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {sendingLink ? 'Sending…' : '✉️ Send signing link'}
          </button>
          <button onClick={copyLink} className="rounded-lg border border-gray-300 px-4 py-2.5 hover:border-brand">
            {copied ? 'Copied!' : 'Copy link'}
          </button>
          <ShareButton
            url={link}
            title={`${business} — rental agreement`}
            text="Please review & sign your rental agreement:"
            className="rounded-lg border border-gray-300 px-4 py-2.5 hover:border-brand"
          />
          <TextCustomer
            phone={order.customer.phone}
            url={link}
            text="Please review & sign your rental agreement:"
            label="Text customer"
            className="rounded-lg border border-gray-300 px-4 py-2.5 hover:border-brand"
          />
          <a href={link} target="_blank" rel="noreferrer" className="text-sm text-gray-400 underline">
            Preview customer view
          </a>
        </div>
        <p className="mt-2 break-all text-xs text-gray-400">{link}</p>
      </Collapsible>

      <SectionDivider />

      {/* Order summary */}
      <Collapsible
        title="Order"
        printable
        subtitle={`${activeItems.length} item${activeItems.length === 1 ? '' : 's'} · ${money(order.totals.total)}${order.totals.balance ? ` · balance ${money(order.totals.balance)}` : ''}`}
        badge={
          <>
            {order.completedAt && <StatusChip label="Completed" tone="good" />}
            <StatusChip label={order.signature ? 'Has signature' : 'Need signature'} tone={order.signature ? 'good' : 'warn'} />
            {requireDl && (
              <StatusChip
                label={(order.dlPhotos?.length ?? 0) > 0 ? 'Has license' : 'Need license'}
                tone={(order.dlPhotos?.length ?? 0) > 0 ? 'good' : 'warn'}
              />
            )}
            {order.balancePaid ? (
              <StatusChip label="Paid in full" tone="good" />
            ) : order.depositPaid ? (
              <StatusChip label="Down payment paid" tone="good" />
            ) : (
              <StatusChip label="Unpaid" tone="warn" />
            )}
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Info label="Event start" value={formatDate(order.event.eventDate) || '—'} />
          <Info label="Delivery time" value={formatTime(order.event.deliveryTime) || '—'} />
          <Info label="Pickup date" value={formatDate(order.event.pickupDate) || '—'} />
          <Info label="Pickup time" value={formatTime(order.event.pickupTime) || '—'} />
          <Info label="Miles" value={order.totals.miles != null ? String(order.totals.miles) : '—'} />
        </div>
        {order.event.dateNotes?.trim() && (
          <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">
            <span className="text-gray-400">Date notes:</span> {order.event.dateNotes.trim()}
          </p>
        )}

        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-gray-400">
              <th className="py-1">Item</th>
              <th className="py-1">Qty</th>
              <th className="py-1">Details</th>
              <th className="py-1 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {activeItems.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-3 text-gray-400">
                  No items added.
                </td>
              </tr>
            ) : (
              activeItems.map((i) => (
                <tr key={i.key} className="border-b border-gray-100">
                  <td className="py-1.5 font-medium">
                    {itemName(i)}
                    {i.note && (
                      <span className="block text-xs font-normal text-gray-400">{i.note}</span>
                    )}
                  </td>
                  <td className="py-1.5">{i.qty ?? '—'}</td>
                  <td className="py-1.5 text-gray-500">{i.options?.join(', ') || '—'}</td>
                  <td className="py-1.5 text-right">{money(i.amount)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {(order.event.surfaces.length > 0 || order.event.stairs) && (
          <p className="mt-3 text-sm text-gray-500">
            Surface: {order.event.surfaces.join(', ') || '—'}
            {order.event.stairs && ' · Stairs (extra charge)'}
          </p>
        )}
        {order.event.notes && <p className="mt-2 text-sm text-gray-500">Notes: {order.event.notes}</p>}

        <div className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
          <Total label="Delivery" value={money(order.totals.deliveryFee)} />
          <Total label="Subtotal" value={money(order.totals.subtotal)} />
          <Total label="Tax" value={money(order.totals.tax)} />
          <Total label="Total" value={money(order.totals.total)} bold />
          <Total label="Down payment" value={money(order.totals.deposit)} />
          <Total label="Balance" value={money(order.totals.balance)} />
          {securityDepositOf(order) > 0 && (
            <>
              <div className="pt-1" />
              <Total label="Security deposit (refundable)" value={money(securityDepositOf(order))} />
              <Total label="Due at signing" value={money(dueUpFront(order))} bold />
            </>
          )}
        </div>
        <hr className="my-6 border-gray-200" />

      {/* Payment */}
      <div>
        <h2 className="mb-3 font-semibold text-gray-800">Payment</h2>
        <p className="text-sm text-gray-500">
          Method: <span className="font-medium text-gray-700">{paymentMethodLabel(order.paymentMethod) || '—'}</span>
          {order.paymentMethod === 'zelle' && zelle && <> · Zelle: <span className="font-medium text-gray-700">{zelle}</span></>}
        </p>
        {order.paymentNote && (
          <p className="mt-1 text-sm text-gray-600">
            📝 <span className="font-medium">Note:</span> {order.paymentNote}
          </p>
        )}
        {order.paymentMethod === 'square' && order.squareLink && !order.squareDepositLink && (
          <a href={order.squareLink} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-brand underline">
            Square payment link
          </a>
        )}

        {/* Square deposit link (auto-generated) — only when auto links are on */}
        {squareAuto && (
        <div className="no-print mt-4 rounded-xl border border-gray-100 bg-gray-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-gray-700">
              Square deposit link {order.depositPaid && <span className="text-green-600">· Paid</span>}
            </p>
            <button
              onClick={createSquareDepositLink}
              disabled={sqLoading || order.depositPaid}
              className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {sqLoading
                ? 'Creating…'
                : order.squareDepositLink
                  ? '↻ Regenerate'
                  : '＋ Create deposit link'}
            </button>
          </div>
          {order.squareDepositLink ? (
            <div className="mt-2 space-y-1">
              <a
                href={order.squareDepositLink}
                target="_blank"
                rel="noreferrer"
                className="block break-all text-sm text-brand underline"
              >
                {order.squareDepositLink}
              </a>
              {order.squareDepositAmount != null &&
                order.squareDepositAmount !== order.totals.deposit && (
                  <p className="text-xs text-amber-600">
                    ⚠️ Deposit is now {money(order.totals.deposit)} but this link is for{' '}
                    {money(order.squareDepositAmount)} — regenerate to update.
                  </p>
                )}
            </div>
          ) : (
            <p className="mt-1 text-xs text-gray-500">
              Generates a Square checkout link for the deposit ({money(order.totals.deposit)}). It
              marks the deposit paid automatically once the customer pays.
            </p>
          )}
        </div>
        )}

        {/* Square balance / amount-owed link — send to collect on/after delivery */}
        {squareAuto && !order.balancePaid && amountOwed(order) > 0 && (
          <div className="no-print mt-4 rounded-xl border border-gray-100 bg-gray-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-gray-700">
                Collect {money(amountOwed(order))}
                {!order.depositPaid && <span className="text-gray-400"> (full — no deposit paid)</span>}
              </p>
              <button
                onClick={createSquareBalanceLink}
                disabled={sqBalLoading}
                className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {sqBalLoading ? 'Creating…' : order.squareBalanceLink ? '↻ Regenerate' : '＋ Create payment link'}
              </button>
            </div>
            {order.squareBalanceLink ? (
              <div className="mt-2 space-y-2">
                <a
                  href={order.squareBalanceLink}
                  target="_blank"
                  rel="noreferrer"
                  className="block break-all text-sm text-brand underline"
                >
                  {order.squareBalanceLink}
                </a>
                {order.squareBalanceAmount != null &&
                  order.squareBalanceAmount !== amountOwed(order) && (
                    <p className="text-xs text-amber-600">
                      ⚠️ Owed is now {money(amountOwed(order))} but this link is for{' '}
                      {money(order.squareBalanceAmount)} — regenerate to update.
                    </p>
                  )}
                <div className="flex flex-wrap items-center gap-3">
                  <TextCustomer
                    phone={order.customer.phone}
                    url={order.squareBalanceLink}
                    text="Here's your payment link for the balance due:"
                    label="Text customer"
                    className="rounded-lg border border-gray-300 px-4 py-2.5 hover:border-brand"
                  />
                  <ShareButton
                    url={order.squareBalanceLink}
                    title={`${business} — payment due`}
                    text="Here's your payment link for the balance due:"
                    className="rounded-lg border border-gray-300 px-4 py-2.5 hover:border-brand"
                  />
                </div>
              </div>
            ) : (
              <p className="mt-1 text-xs text-gray-500">
                Generates a Square link for what&apos;s still owed. Staff can also create &amp; send
                it from the crew job ticket. It marks the order paid automatically once paid.
              </p>
            )}
          </div>
        )}

        {/* Manual mode: paste the balance link made in Square; sends to customer + shows on crew ticket */}
        {!squareAuto && !order.balancePaid && amountOwed(order) > 0 && (
          <ManualBalanceLink
            orderId={order.id}
            initialLink={order.squareBalanceLinkManual}
            owed={amountOwed(order)}
            phone={order.customer.phone || ''}
            business={business}
          />
        )}

        <div className="no-print mt-4 flex flex-wrap gap-3">
          <PaidToggle
            paid={order.depositPaid}
            label={
              securityDepositOf(order) > 0
                ? `Mark down payment + security deposit paid (${money(dueUpFront(order))})`
                : 'Mark down payment paid'
            }
            paidLabel={`${securityDepositOf(order) > 0 ? 'Down payment + security deposit' : 'Down payment'} paid (${money(
              securityDepositOf(order) > 0 ? dueUpFront(order) : order.totals.deposit,
            )})${order.depositPaidVia === 'square' ? ' · via Square' : ''}`}
            onMark={() => act({ depositPaid: true, depositPaidAt: new Date().toISOString(), depositPaidVia: 'manual' })}
            onUndo={() => act({ depositPaid: false, depositPaidAt: null, depositPaidVia: null })}
          />
          <PaidToggle
            paid={order.balancePaid}
            label="Mark balance paid"
            paidLabel={`Balance paid (${money(order.totals.balance)})${order.balancePaidVia === 'square' ? ' · via Square' : ''}`}
            onMark={() => act({ balancePaid: true, balancePaidAt: new Date().toISOString(), balancePaidVia: 'manual' })}
            onUndo={() => act({ balancePaid: false, balancePaidAt: null, balancePaidVia: null })}
          />
        </div>

        {/* Refund tracking for the security deposit — so it's clear who is still
            owed money back after pickup. */}
        {securityDepositOf(order) > 0 && (
          <div className="no-print mt-3 flex flex-wrap items-center gap-3">
            <PaidToggle
              paid={!!order.securityDepositReturnedAt}
              label={`Mark security deposit returned (${money(securityDepositOf(order))})`}
              paidLabel={`Security deposit returned${
                order.securityDepositReturnedAt
                  ? ` ${formatDate(order.securityDepositReturnedAt)}`
                  : ''
              } (${money(securityDepositOf(order))})`}
              onMark={() => act({ securityDepositReturnedAt: new Date().toISOString() })}
              onUndo={() => act({ securityDepositReturnedAt: null })}
            />
            {!order.securityDepositReturnedAt && order.pickedUpAt && (
              <span className="text-xs font-medium text-amber-700">
                ⚠ Picked up — deposit not returned yet
              </span>
            )}
          </div>
        )}
      </div>

        <hr className="my-6 border-gray-200" />

      {/* Signature */}
      <div>
        <h2 className="mb-3 font-semibold text-gray-800">Signature</h2>
        {order.signature ? (
          <div>
            <img src={order.signature.signatureDataUrl} alt="signature" className="h-24 border-b border-gray-300" />
            <p className="mt-2 text-xs text-gray-400">
              Signed {formatDateTime(order.signature.signedAt)} · IP {order.signature.ipAddress}
            </p>
          </div>
        ) : (
          <p className="text-sm text-gray-400">Not signed yet — share the link above to collect the signature.</p>
        )}
      </div>

        <hr className="my-6 border-gray-200" />

      {/* Driver's license */}
      <div>
        <h2 className="mb-3 font-semibold text-gray-800">Driver&apos;s license</h2>
        <OwnerDLPhotos orderId={order.id} photos={order.dlPhotos || []} />
        {order.dlPurgeAfter && (order.dlPhotos?.length || 0) > 0 && (
          <p className="mt-3 text-xs text-gray-400">
            Auto-deletes {formatDate(order.dlPurgeAfter)} (30 days after event).
          </p>
        )}
        {order.signature && (order.dlPhotos?.length || 0) > 0 && (
          <div className="mt-4 border-t border-gray-100 pt-4">
            <p className="mb-1 text-sm font-medium text-gray-700">
              License photo blurry?
            </p>
            <p className="mb-3 text-xs text-gray-500">
              {order.customer.email
                ? <>Emails <span className="font-medium text-gray-700">{order.customer.email}</span> a &quot;Retake license photo&quot; link. The new photo appears here — delete the blurry one above. Signature stays as is.</>
                : 'No email on file — add one to the order, or use Text / Share / Copy link below.'}
            </p>

            <textarea
              rows={2}
              value={dlNote}
              onChange={(e) => setDlNote(e.target.value)}
              placeholder="Add a personal note (optional) — appears in a green box at the top of the email…"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
            <input
              type="email"
              value={dlCc}
              onChange={(e) => setDlCc(e.target.value)}
              placeholder="CC (optional) — e.g. spouse's email"
              className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                onClick={sendDlRetake}
                disabled={!order.customer.email || sendingDl}
                className="rounded-lg bg-brand px-5 py-2.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {sendingDl ? 'Sending…' : '✉️ Send DL retake'}
              </button>
              <TextCustomer
                phone={order.customer.phone}
                url={link}
                text="Your driver's license photo came out blurry — please retake it here:"
                label="Text customer"
                className="rounded-lg border border-gray-300 px-4 py-2.5 hover:border-brand"
              />
              <ShareButton
                url={link}
                title={`${business} — retake license photo`}
                text="Your driver's license photo came out blurry — please retake it here:"
                className="rounded-lg border border-gray-300 px-4 py-2.5 hover:border-brand"
              />
            </div>
          </div>
        )}
      </div>
      </Collapsible>

      <SectionDivider />

      {/* Fulfillment — moved above Crew Job so delivery actions are easy to find */}
      <section className="no-print rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold text-gray-800">Fulfillment</h2>
        {calendarSync && (
          <div className="mb-3 flex flex-wrap items-center gap-3 border-b border-gray-100 pb-3">
            {calStale ? (
              <span className="rounded-lg bg-amber-50 px-4 py-2 text-sm font-medium text-amber-700">
                ⚠ Order changed since last sync
              </span>
            ) : onCalendar ? (
              <span className="rounded-lg bg-green-50 px-4 py-2 text-sm font-medium text-green-700">
                ✓ On Google Calendar
              </span>
            ) : null}
            <button
              onClick={syncCalendar}
              disabled={syncing}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:border-brand hover:text-brand disabled:opacity-50"
            >
              {syncing
                ? 'Syncing…'
                : onCalendar
                  ? '📅 Re-sync'
                  : '📅 Sync to Google Calendar'}
            </button>
            <span className="text-xs text-gray-400">
              {order.gcalSyncedAt
                ? `Last synced ${formatDateTime(order.gcalSyncedAt)}`
                : 'Not on the calendar yet'}
            </span>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <ActionButton done={!!order.deliveredAt} label="Mark delivered" doneLabel="Delivered" onClick={() => act({ deliveredAt: new Date().toISOString() })} />
          <ActionButton done={!!order.pickedUpAt} label="Mark picked up" doneLabel="Picked up" onClick={() => act({ pickedUpAt: new Date().toISOString() })} />
          {order.completedAt ? (
            <span className="rounded-lg bg-green-50 px-4 py-2 text-sm font-medium text-green-700">
              ✓ Completed
            </span>
          ) : (
            <button
              onClick={markCompleted}
              disabled={completing}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:border-brand hover:text-brand disabled:opacity-50"
            >
              {completing ? 'Completing…' : 'Mark completed'}
            </button>
          )}
        </div>
      </section>

      <SectionDivider />

      {/* Crew job ticket */}
      <Collapsible title="Crew Job" subtitle="Send crew directions, order & information">
        <OwnerSendJob orderId={order.id} />
      </Collapsible>

      {/* Final receipt — available once the balance is paid */}
      {order.balancePaid && (
        <>
          <SectionDivider />
          <section className="no-print rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-1 font-semibold text-gray-800">Send final receipt</h2>
            <p className="mb-3 text-sm text-gray-500">
              {order.receiptSentAt
                ? `Last sent ${formatDateTime(order.receiptSentAt)}.`
                : 'Email the itemized receipt to the customer.'}
            </p>
            <input
              type="email"
              value={rcptTo}
              onChange={(e) => setRcptTo(e.target.value)}
              placeholder="Send to email"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={rcptCc}
                onChange={(e) => setRcptCc(e.target.value)}
                placeholder="CC (optional)"
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
              />
              <input
                type="text"
                value={rcptBcc}
                onChange={(e) => setRcptBcc(e.target.value)}
                placeholder="BCC (optional)"
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
              />
            </div>
            <textarea
              rows={2}
              value={rcptNote}
              onChange={(e) => setRcptNote(e.target.value)}
              placeholder="Add a personal note (optional) — appears in a green box in the receipt…"
              className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
            <button
              onClick={sendReceipt}
              disabled={!rcptTo.trim() || sendingRcpt}
              className="mt-2 rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {sendingRcpt ? 'Sending…' : '✉️ Send final receipt'}
            </button>
          </section>
        </>
      )}

      {/* ===== MARKETING — clean break between the rental contract and content/social sections ===== */}
      <div className="no-print rounded-xl bg-purple-600 px-5 py-3 text-center shadow-sm">
        <h2 className="text-lg font-bold tracking-widest text-white">MARKETING</h2>
        <p className="text-xs text-purple-100">
          Photos &amp; content for social media — not part of the rental contract
        </p>
        {order.event.propertyType === 'public' ? (
          <p className="mt-1 text-xs font-semibold text-white">
            🏞 Public property — consent not required
          </p>
        ) : (
          order.signature && (
            <p className="mt-1 text-xs font-semibold text-white">
              {order.mediaConsent
                ? '✅ Customer approved social-media use'
                : '⚠️ No social-media consent — ask before posting'}
            </p>
          )
        )}
      </div>

      {/* Crew: capture before photos/videos */}
      <div className="space-y-3">
        <Collapsible
          title="Crew Setup Photos/Videos"
          subtitle="Send link to crew to capture before photos & videos"
        >
          <OwnerCrewPhotos
            orderId={order.id}
            photos={order.setupPhotos || []}
            videos={order.videos || []}
            customerName={customerName(order.customer)}
          />
        </Collapsible>

        <SectionDivider />

        {/* Customer: send photos/videos + review link */}
        <Collapsible
          title="Customer Photos/Videos"
          subtitle="Send link to customer with photos/videos + Google review link"
        >
          <OwnerCustomerPhotos
            orderId={order.id}
            photos={order.setupPhotos || []}
            videos={order.videos || []}
            customerEmail={order.customer.email}
            customerPhone={order.customer.phone}
            photosSentAt={order.photosSentAt || null}
            requestTestimonial={!!order.requestTestimonial}
          />
        </Collapsible>

        <SectionDivider />

        {/* Content Creation (producer) */}
        <Collapsible
          title="Content Creation"
          subtitle="Send content to your creator/editor (videos auto-delete after 20 days)"
        >
          <OwnerContentCreation orderId={order.id} photos={order.setupPhotos || []} videos={order.videos || []} />
        </Collapsible>

        <SectionDivider />

        {/* Video testimonial */}
        <Collapsible
          title="Video Testimonial"
          subtitle="Request a short video review from the customer"
        >
          <OwnerTestimonial orderId={order.id} customerPhone={order.customer.phone} />
        </Collapsible>
      </div>

      {/* Delete — unsigned orders only; signed orders are protected (archive them) */}
      {!order.signature && (
        <>
          <SectionDivider />
          <section className="no-print rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-1 font-semibold text-gray-800">Delete order</h2>
            <p className="mb-3 text-sm text-gray-500">
              Permanently delete this unsigned order and any uploaded files. This
              can&apos;t be undone. (Once an order is signed it can&apos;t be deleted —
              archive it instead.)
            </p>
            <button
              onClick={deleteOrder}
              disabled={deleting}
              className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : 'Delete this order'}
            </button>
          </section>
        </>
      )}
    </div>
  )
}

function SectionDivider() {
  return <hr className="no-print -my-1 border-t-4 border-purple-300" />
}

// Small pill used in collapsible banners to summarize status at a glance.
// tone: 'good' (green ✓), 'warn' (amber ⚠), or 'neutral' (gray).
function StatusChip({ label, tone }: { label: string; tone: 'good' | 'warn' | 'neutral' }) {
  const cls =
    tone === 'good'
      ? 'bg-green-50 text-green-700'
      : tone === 'warn'
        ? 'bg-amber-50 text-amber-700'
        : 'bg-gray-100 text-gray-600'
  const icon = tone === 'good' ? '✓ ' : tone === 'warn' ? '⚠ ' : ''
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      {icon}
      {label}
    </span>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-gray-400">{label}</p>
      <p className="font-medium text-gray-700">{value}</p>
    </div>
  )
}

function Total({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-gray-500">{label}</span>
      <span className={bold ? 'font-bold' : 'text-gray-700'}>{value}</span>
    </div>
  )
}

function ActionButton({
  done,
  label,
  doneLabel,
  onClick,
}: {
  done: boolean
  label: string
  doneLabel: string
  onClick: () => void
}) {
  if (done) {
    return (
      <span className="rounded-lg bg-green-50 px-4 py-2 text-sm font-medium text-green-700">
        ✓ {doneLabel}
      </span>
    )
  }
  return (
    <button onClick={onClick} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:border-brand hover:text-brand">
      {label}
    </button>
  )
}

function PaidToggle({
  paid,
  label,
  paidLabel,
  onMark,
  onUndo,
}: {
  paid: boolean
  label: string
  paidLabel: string
  onMark: () => void
  onUndo: () => void
}) {
  if (paid) {
    return (
      <button
        onClick={() => window.confirm('Undo this payment status?') && onUndo()}
        title="Click to undo"
        className="group rounded-lg bg-green-50 px-4 py-2 text-sm font-medium text-green-700 hover:bg-red-50 hover:text-red-600"
      >
        <span className="group-hover:hidden">✓ {paidLabel}</span>
        <span className="hidden group-hover:inline">✕ Undo {paidLabel}</span>
      </button>
    )
  }
  return (
    <button onClick={onMark} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:border-brand hover:text-brand">
      {label}
    </button>
  )
}
