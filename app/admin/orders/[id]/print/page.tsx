'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { getOrder, updateOrder, money, formatTime, securityDepositOf, dueUpFront, formatDate, formatDateTime, paymentStatus } from '@/lib/orders'
import { getWaiver } from '@/lib/waiver'
import { auth } from '@/lib/firebase/client'
import { Order, customerName, itemName, paymentMethodLabel } from '@/lib/types'
import Markdown from '@/components/Markdown'
import { getBusinessSettings, acceptedPayments, ACCEPTED_PAYMENTS_TITLE } from '@/lib/settings'

// The agreement prints at full size, never shrunk. If the order and the terms
// fit on one page together, it is one page. If not — a long order — it splits
// cleanly: the order on page 1, and the terms with the signature together on
// page 2, so the signature is never stranded alone and the terms are never cut.
//
// How long it runs depends on the order (item count, deposit lines) as much as
// on the waiver, so this is decided per order by measuring at true print width.
// US Letter with 0.4in margins leaves 7.7in × 10.2in; the height target sits a
// hair under that so rounding can never push a blank page.
const PAGE_W_IN = 7.7
const PAGE_H_PX = 10.1 * 96
// The gap between the order and the terms when they share a page (mt-4).
const GAP_PX = 16

export default function PrintContractPage() {
  const { id } = useParams<{ id: string }>()
  const [order, setOrder] = useState<Order | null>(null)
  const [waiver, setWaiver] = useState('')
  const [dlUrls, setDlUrls] = useState<string[]>([])
  // Header + Zelle come from Settings so the owner can change them without a deploy.
  const [biz, setBiz] = useState({
    businessName: '',
    businessPhone: '',
    businessAddress: '',
    zelleNumber: '',
  })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    ;(async () => {
      const o = await getOrder(id)
      if (!o) {
        setLoading(false)
        return
      }
      setOrder(o)
      getBusinessSettings()
        .then((b) =>
          setBiz({
            businessName: b.businessName,
            businessPhone: b.businessPhone,
            businessAddress: b.businessAddress,
            zelleNumber: b.zelleNumber,
          }),
        )
        .catch(() => {})
      setWaiver(o.signature?.waiverTextSnapshot || (await getWaiver()).text)

      const token = await auth.currentUser?.getIdToken()
      if (token && o.dlPhotos?.length) {
        const urls: string[] = []
        for (const p of o.dlPhotos) {
          try {
            const r = await fetch(
              `/api/orders/${id}/dl/view?path=${encodeURIComponent(p.storagePath)}`,
              { headers: { Authorization: `Bearer ${token}` } },
            )
            const j = await r.json()
            if (r.ok && j.url) urls.push(j.url)
          } catch {
            /* skip */
          }
        }
        setDlUrls(urls)
      }
      setLoading(false)
    })()
  }, [id])

  // Both blocks are always rendered at the same print width, whichever page
  // they land on, so their heights do not depend on the decision — measuring
  // cannot flip-flop between one page and two.
  const orderRef = useRef<HTMLDivElement>(null)
  const termsRef = useRef<HTMLDivElement>(null)
  const [split, setSplit] = useState(false)
  const [measured, setMeasured] = useState(false)

  useLayoutEffect(() => {
    const a = orderRef.current
    const b = termsRef.current
    if (!a || !b) return
    const total = a.getBoundingClientRect().height + GAP_PX + b.getBoundingClientRect().height
    setSplit(total > PAGE_H_PX)
    setMeasured(true)
  }, [order, waiver, biz, loading])

  if (loading) return <p className="p-6 text-gray-400">Loading…</p>
  if (!order) return <p className="p-6">Order not found.</p>

  const items = order.items.filter(
    (i) => i.qty || i.amount || (i.options && i.options.length) || i.description || i.note,
  )
  const t = order.totals
  const payStatus = paymentStatus(order)

  // Terms + signature: one block, so wherever it goes the signature follows the
  // terms it agrees to.
  const termsBlock = (
    <div ref={termsRef}>
      <div className="border-t border-ink pt-2">
        <p className="text-xs font-semibold">TERMS · TÉRMINOS</p>
        <Markdown text={waiver} className="text-[10px] leading-snug text-gray-700" />
      </div>

      {/* signature — never split across a page break */}
      <div className="mt-4 flex break-inside-avoid items-end justify-between">
        <div>
          {order.signature ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={order.signature.signatureDataUrl} alt="signature" className="h-16 border-b border-ink" />
              <p className="text-[10px] text-gray-500">
                Signed · Firmado {formatDateTime(order.signature.signedAt)} · IP {order.signature.ipAddress}
              </p>
            </>
          ) : (
            <div className="w-64 border-b border-ink pb-8" />
          )}
          <p className="text-xs">Customer Signature · Firma del cliente</p>
        </div>
      </div>
    </div>
  )

  return (
    <div className="overflow-x-auto p-2 text-ink print:overflow-visible print:p-0">
      <style>{'@page { size: letter; margin: 0.4in; }'}</style>

      {/* toolbar (screen only) */}
      <div className="no-print mx-auto mb-4 flex w-[8.5in] max-w-full flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-green-700">
          {!measured
            ? ''
            : split
              ? '✓ Long order — prints on 2 pages: the order on page 1, the terms and signature together on page 2'
              : '✓ Fits on one page'}
        </p>
        <button
          onClick={() => {
            // Record that this order's paper copy was printed, so the orders
            // list stops flagging it as "Not printed". Fire-and-forget.
            updateOrder(id, { printedAt: new Date().toISOString() }).catch(() => {})
            window.print()
          }}
          className="rounded-lg bg-brand px-5 py-2 font-semibold text-white hover:opacity-90"
        >
          🖨️ Print / Save PDF
        </button>
      </div>

      {/* On screen: a Letter sheet with its margins, so what you see is the page
          that prints. In print the frame disappears and the page's own margins
          take over. */}
      <div className="mx-auto min-h-[11in] w-[8.5in] bg-white p-[0.4in] shadow-md ring-1 ring-gray-200 print:min-h-0 print:w-auto print:p-0 print:shadow-none print:ring-0">
      <div style={{ width: `${PAGE_W_IN}in` }}>
      <div ref={orderRef}>

      {/* header */}
      <div className="border-b-2 border-ink pb-3 text-center">
        <h1 className="text-2xl font-bold">{biz.businessName}</h1>
        <p className="text-sm text-gray-600">
          {[biz.businessPhone, biz.businessAddress].filter(Boolean).join(' · ')}
        </p>
        {/* Every accepted way to pay, on every printout — so a customer who picked
            one method can switch without having to ask. The method they chose is
            still printed with the totals below. */}
        <p className="mt-1 text-sm text-gray-800">
          <b>{ACCEPTED_PAYMENTS_TITLE}</b> {acceptedPayments(biz.zelleNumber).join('  |  ')}
        </p>
        <p className="mt-1 text-sm font-semibold">RENTAL ORDER &amp; AGREEMENT · ORDEN Y CONTRATO DE ALQUILER</p>
      </div>

      {/* meta */}
      <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <div><b>Order · Orden:</b> {order.id}</div>
        <div><b>Date · Fecha:</b> {formatDate(order.todaysDate) || '—'}</div>
        <div><b>Event start · Inicio:</b> {formatDate(order.event.eventDate) || '—'} {formatTime(order.event.deliveryTime)}</div>
        <div><b>Pickup · Recoger:</b> {formatDate(order.event.pickupDate || order.event.eventDate) || '—'} {formatTime(order.event.pickupTime)}</div>
        {order.event.dateNotes?.trim() && (
          <div className="col-span-2 whitespace-pre-wrap">
            <b>Date notes · Notas de fecha:</b> {order.event.dateNotes.trim()}
          </div>
        )}
      </div>

      {/* customer */}
      <div className="mt-3 rounded border border-gray-300 p-3 text-sm">
        {order.event.eventName && (
          <p className="mb-1"><b>Event · Evento:</b> {order.event.eventName}</p>
        )}
        <p><b>{customerName(order.customer)}</b> &nbsp; {order.customer.phone}</p>
        <p className="text-gray-700">
          {order.customer.address}{order.customer.address2 ? `, ${order.customer.address2}` : ''}{order.customer.city ? `, ${order.customer.city}` : ''}{order.customer.state ? `, ${order.customer.state}` : ''} {order.customer.zip}
        </p>
        <p className="text-gray-700">{order.customer.email}</p>
      </div>

      {/* items */}
      <table className="mt-3 w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-ink text-left">
            <th className="py-1">Item · Artículo</th>
            <th className="py-1">Qty · Cant.</th>
            <th className="py-1">Details · Detalles</th>
            <th className="py-1 text-right">Amount · Monto</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.key} className="border-b border-gray-200">
              <td className="py-1">{itemName(i)}</td>
              <td className="py-1">{i.qty ?? ''}</td>
              <td className="py-1 text-gray-600">
                {[i.options?.join(', '), i.note].filter(Boolean).join(' · ')}
              </td>
              <td className="py-1 text-right">{money(i.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* surfaces/notes + totals */}
      <div className="mt-3 flex justify-between gap-6 text-sm">
        <div className="flex-1">
          {(order.event.surfaces.length > 0 || order.event.stairs) && (
            <p><b>Surface · Superficie:</b> {order.event.surfaces.join(', ')}{order.event.stairs ? ' · Stairs · Escaleras' : ''}</p>
          )}
          {order.event.propertyType && (
            <p><b>Property · Propiedad:</b> {order.event.propertyType === 'public' ? 'Public · Pública' : 'Private · Privada'}</p>
          )}
          {order.totals.miles != null && <p><b>Miles · Millas:</b> {order.totals.miles}</p>}
          {order.event.notes && <p><b>Notes · Notas:</b> {order.event.notes}</p>}
          {/* The chosen method only; every accepted method, with the Zelle
              number, is listed in the header. */}
          {order.paymentMethod && (
            <p className="mt-1">
              <b>Payment chosen · Pago elegido:</b> {paymentMethodLabel(order.paymentMethod)}
            </p>
          )}
        </div>
        {/* Bilingual throughout: this is the copy handed to the customer. */}
        <div className="w-72 text-sm">
          <Row l="Delivery · Entrega" v={money(t.deliveryFee)} />
          <Row l="Subtotal" v={money(t.subtotal)} />
          <Row l="Tax · Impuesto" v={money(t.tax)} />
          <Row l="Total" v={money(t.total)} bold />
          <Row l="Down payment · Anticipo" v={money(t.deposit)} />
          <Row l="Balance · Saldo" v={money(t.balance)} />
          {securityDepositOf(order) > 0 && (
            <div className="mt-2 border-t border-gray-300 pt-1">
              <Row l="Security deposit · Depósito" v={money(securityDepositOf(order))} />
              <p className="text-[10px] leading-tight text-gray-500">
                Refundable — returned after pickup · Reembolsable — se regresa después de recoger el equipo
              </p>
              <Row l="Due at signing · Al firmar" v={money(dueUpFront(order))} bold />
            </div>
          )}
          {/* Where the money stands right now, so the customer's copy says what
              is already paid and what is still owed. */}
          {payStatus.owedTotal > 0 && (
            <div className="mt-2 border-t-2 border-ink pt-1">
              <Row l="Paid · Pagado" v={money(payStatus.paid)} />
              <Row l="Pending · Pendiente" v={money(payStatus.pending)} bold />
            </div>
          )}
        </div>
      </div>

      </div>

      {!split && <div className="h-4" />}
      {!split && termsBlock}

      </div>
      </div>

      {/* Page 2 for long orders: the terms and the signature, together. */}
      {split && (
        <div className="mx-auto min-h-[11in] w-[8.5in] bg-white p-[0.4in] shadow-md ring-1 ring-gray-200 print:min-h-0 print:w-auto print:p-0 print:shadow-none print:ring-0 mt-6 print:mt-0 print:break-before-page">
          <div style={{ width: `${PAGE_W_IN}in` }}>
            <p className="mb-2 border-b border-gray-300 pb-1 text-xs text-gray-500">
              {biz.businessName} · Order · Orden {order.id} · {customerName(order.customer)} · Page 2 · Página 2
            </p>
            {termsBlock}
          </div>
        </div>
      )}

      {/* Driver's license — always its own page after the agreement, so the
          photos never crowd the terms or signature. */}
      {dlUrls.length > 0 && (
        <div className="mx-auto mt-6 w-[8.5in] bg-white p-[0.4in] shadow-md ring-1 ring-gray-200 print:mt-0 print:w-auto print:break-before-page print:p-0 print:shadow-none print:ring-0">
          <p className="text-xs font-semibold">DRIVER&apos;S LICENSE ON FILE · LICENCIA DE CONDUCIR</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {dlUrls.map((u, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={u} alt="license" className="h-40 rounded border border-gray-300" />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Row({ l, v, bold }: { l: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? 'border-t border-gray-300 font-bold' : ''}`}>
      <span>{l}</span>
      <span>{v}</span>
    </div>
  )
}
