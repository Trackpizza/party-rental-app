'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { getOrder, updateOrder, money, formatTime, securityDepositOf, dueUpFront, formatDate, formatDateTime, paymentStatus } from '@/lib/orders'
import { getWaiver } from '@/lib/waiver'
import { auth } from '@/lib/firebase/client'
import { Order, customerName, itemName, paymentMethodLabel } from '@/lib/types'
import Markdown from '@/components/Markdown'
import { getBusinessSettings, acceptedPayments, ACCEPTED_PAYMENTS_TITLE } from '@/lib/settings'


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

  if (loading) return <p className="p-6 text-gray-400">Loading…</p>
  if (!order) return <p className="p-6">Order not found.</p>

  const items = order.items.filter(
    (i) => i.qty || i.amount || (i.options && i.options.length) || i.description || i.note,
  )
  const t = order.totals
  const payStatus = paymentStatus(order)

  return (
    <div className="mx-auto max-w-3xl bg-white p-2 text-ink print:p-0">
      {/* toolbar (screen only) */}
      <div className="no-print mb-4 flex justify-end">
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

      {/* terms */}
      <div className="mt-4 border-t border-ink pt-2">
        <p className="text-xs font-semibold">TERMS · TÉRMINOS</p>
        <Markdown text={waiver} className="text-[10px] leading-snug text-gray-700" />
      </div>

      {/* signature */}
      <div className="mt-4 flex items-end justify-between">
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

      {/* driver's license */}
      {dlUrls.length > 0 && (
        <div className="mt-4 break-inside-avoid border-t border-ink pt-2">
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
