'use client'

import { useState, useRef, useEffect } from 'react'
import SignaturePad from './SignaturePad'
import PhotoCapture from './PhotoCapture'
import Markdown from './Markdown'
import { formatTime, formatDate } from '@/lib/orders'
import { paymentMethodLabel } from '@/lib/types'
import { acceptedPayments, ACCEPTED_PAYMENTS_TITLE } from '@/lib/settings'
import { readKioskSecret } from '@/lib/kioskClient'
import { KIOSK_IDLE_GRACE_MS, KIOSK_IDLE_WARN_MS } from '@/lib/kioskTimes'

export interface SignFlowData {
  orderId: string
  business: string
  requireDl: boolean
  customerName: string
  items: {
    name: string
    qty: number | null
    options: string[]
    amount: number | null
    note?: string
  }[]
  totals: {
    total: number | null
    deposit: number | null // down payment
    balance: number | null
    securityDeposit?: number | null // refundable, paid with the down payment
    paid?: number // received so far (rental + deposit)
    pending?: number // still owed
  }
  event: {
    eventDate: string
    deliveryTime: string
    pickupDate: string
    pickupTime: string
    dateNotes?: string
    propertyType?: 'private' | 'public'
  }
  payment: { method: string | null; zelle: string; squareLink: string | null }
  waiverText: string
  waiverVersion: string
  mediaConsentText: string
}

function money(n: number | null) {
  return n == null ? '—' : `$${n.toFixed(2)}`
}

export default function SignFlow({ data }: { data: SignFlowData }) {
  const [scrolled, setScrolled] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [mediaConsent, setMediaConsent] = useState(false)
  const [signature, setSignature] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const waiverRef = useRef<HTMLDivElement>(null)

  // If the waiver is short enough to fit without scrolling, unlock immediately.
  useEffect(() => {
    const el = waiverRef.current
    if (!el) return
    if (el.scrollHeight <= el.clientHeight + 4) setScrolled(true)
  }, [])

  // ── Kiosk mode: the store's paired signing iPad (lib/kiosk.ts) ──────────
  // Opened as /order/<id>?kiosk=1 on a paired iPad. Read after mount so the
  // server render and the first browser render match.
  const [kioskSecret, setKioskSecret] = useState('')
  useEffect(() => {
    if (/[?&]kiosk=1\b/.test(window.location.search)) setKioskSecret(readKioskSecret())
  }, [])
  const kiosk = !!kioskSecret
  // While the signature is being saved the server already clears the iPad,
  // so the poll below must not mistake that for staff taking it back.
  const submittingRef = useRef(false)

  const kioskCall = (action: string) =>
    fetch('/api/public/kiosk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-kiosk': kioskSecret },
      body: JSON.stringify({ action, orderId: data.orderId }),
    })

  // Staff pressed "Take it back", sent a different order, or unpaired →
  // straight back to the waiting screen.
  useEffect(() => {
    if (!kioskSecret || done) return
    const iv = setInterval(async () => {
      if (submittingRef.current) return
      const out = await kioskCall('poll')
        .then((r) => r.json())
        .catch(() => null)
      if (!out || !('paired' in out) || submittingRef.current) return
      if (out.paired === false || out.orderId !== data.orderId) window.location.replace('/kiosk')
    }, 5000)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kioskSecret, done, data.orderId])

  // Signed: show "please hand the iPad back", then return to waiting.
  useEffect(() => {
    if (!kioskSecret || !done) return
    const t = setTimeout(() => {
      void kioskCall('done').finally(() => window.location.replace('/kiosk'))
    }, 8000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kioskSecret, done, data.orderId])

  // Left untouched: 10 minutes → an opaque "Are you still there?" over the
  // order (it shows the customer's name, address and phone), then 60 seconds →
  // closed and back to waiting. Measured from the clock so an iPad that slept
  // through it closes the moment it wakes. Once the warning is up only the
  // button continues — the tap that wakes a sleeping screen must not dismiss
  // it (found on the med spa kiosk).
  const [idleLeft, setIdleLeft] = useState<number | null>(null)
  const lastActivity = useRef(0)
  const stillHere = () => {
    lastActivity.current = Date.now()
    setIdleLeft(null)
  }
  useEffect(() => {
    if (!kioskSecret || done) return
    lastActivity.current = Date.now()
    let closing = false
    const bump = () => {
      if (Date.now() - lastActivity.current >= KIOSK_IDLE_WARN_MS) return
      lastActivity.current = Date.now()
    }
    const events = ['pointerdown', 'touchstart', 'keydown', 'input', 'scroll', 'wheel'] as const
    for (const e of events) window.addEventListener(e, bump, { capture: true, passive: true })
    const iv = setInterval(() => {
      const idle = Date.now() - lastActivity.current
      if (idle >= KIOSK_IDLE_WARN_MS + KIOSK_IDLE_GRACE_MS) {
        if (closing) return
        closing = true
        void kioskCall('timeout')
          .catch(() => undefined)
          .finally(() => window.location.replace('/kiosk'))
      } else if (idle >= KIOSK_IDLE_WARN_MS) {
        setIdleLeft(Math.ceil((KIOSK_IDLE_WARN_MS + KIOSK_IDLE_GRACE_MS - idle) / 1000))
      } else {
        setIdleLeft(null)
      }
    }, 1000)
    return () => {
      clearInterval(iv)
      for (const e of events) window.removeEventListener(e, bump, { capture: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kioskSecret, done, data.orderId])

  // Driver's license capture
  const [dlThumb, setDlThumb] = useState<string | null>(null)
  const [dlUploading, setDlUploading] = useState(false)
  const [dlError, setDlError] = useState('')

  async function uploadDl(dataUrl: string) {
    setDlUploading(true)
    setDlError('')
    try {
      const res = await fetch(`/api/orders/${data.orderId}/dl`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: dataUrl, source: 'customer' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Upload failed')
      setDlThumb(dataUrl)
    } catch (e: any) {
      setDlError(e.message || 'Could not upload photo.')
    } finally {
      setDlUploading(false)
    }
  }

  function onWaiverScroll() {
    const el = waiverRef.current
    if (!el) return
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) setScrolled(true)
  }

  async function submit() {
    if (!agreed || !signature) return
    setSubmitting(true)
    submittingRef.current = true
    setError('')
    try {
      const res = await fetch(`/api/orders/${data.orderId}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureDataUrl: signature,
          waiverScrolled: scrolled,
          waiverAgreed: agreed,
          waiverVersion: data.waiverVersion,
          mediaConsent,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Submit failed')
      setDone(true)
    } catch (e: any) {
      setError(e.message || 'Something went wrong. Please try again.')
      setSubmitting(false)
      submittingRef.current = false
    }
  }

  // Which payment instruction the confirmation screen can actually give. If none
  // of them apply (method not set yet, or a Square deposit link not generated
  // before the link went out) we still owe the customer an answer about the
  // deposit rather than silence.
  const dep = data.totals.deposit
  const sec = data.totals.securityDeposit && data.totals.securityDeposit > 0 ? data.totals.securityDeposit : 0
  // Paid at signing: the down payment plus the refundable security deposit.
  const payNow = Math.round(((dep || 0) + sec) * 100) / 100
  const breakdown = sec
    ? `Down payment ${money(dep)} + refundable security deposit ${money(sec)}`
    : ''
  const showZelle = data.payment.method === 'zelle' && !!data.payment.zelle && dep != null
  const showSquare = data.payment.method === 'square' && !!data.payment.squareLink && dep != null
  const showCash = data.payment.method === 'cash' && dep != null
  const showCard = data.payment.method === 'card' && dep != null
  const showDepositFallback = !showZelle && !showSquare && !showCash && !showCard && payNow > 0

  if (done) {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-6">
        {kiosk && (
          <div className="rounded-2xl bg-brand p-6 text-center text-white shadow-sm">
            <p className="text-xl font-bold">Please hand the iPad back</p>
            <p className="text-lg">Por favor regrese el iPad al personal</p>
          </div>
        )}
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
          <div className="text-5xl">✅</div>
          <h1 className="mt-4 text-xl font-bold text-green-700">You&apos;re all set!</h1>
          <p className="mt-2 text-gray-600">Your rental agreement is signed and on file.</p>
        </div>

        <div className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="mb-3 font-semibold text-gray-800">What happens next</h2>
          <div className="space-y-3 text-sm text-gray-600">
            {data.payment.method === 'zelle' && data.payment.zelle && data.totals.deposit != null && (
              <div className="rounded-xl bg-amber-50 p-4">
                <p className="font-semibold text-amber-800">
                  Pay at signing · {money(payNow)}
                </p>
                {breakdown && <p className="mt-0.5 text-xs text-amber-700">{breakdown}</p>}
                <p className="mt-1 text-amber-700">
                  Send via Zelle to <strong>{data.payment.zelle}</strong>
                </p>
              </div>
            )}
            {!kiosk && data.payment.method === 'square' && data.payment.squareLink && data.totals.deposit != null && (
              <a
                href={data.payment.squareLink}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl bg-brand py-3 text-center font-semibold text-white hover:opacity-90"
              >
                Pay Down Payment ({money(data.totals.deposit)}) →
              </a>
            )}
            {data.payment.method === 'cash' && data.totals.deposit != null && (
              <div className="rounded-xl bg-gray-50 p-4">
                <p className="font-semibold text-gray-700">Due when we arrive</p>
                <p className="mt-1 text-gray-600">
                  Cash payment of <strong>{money(payNow)}</strong> is due when we arrive.
                </p>
                {breakdown && <p className="mt-0.5 text-xs text-gray-500">{breakdown}</p>}
              </div>
            )}
            {showCard && (
              <div className="rounded-xl bg-gray-50 p-4">
                <p className="font-semibold text-gray-700">
                  Paying by credit/debit card · {money(payNow)}
                </p>
                {breakdown && <p className="mt-0.5 text-xs text-gray-500">{breakdown}</p>}
                <p className="mt-1 text-gray-600">
                  {data.business} will take your card payment directly. Card details are never
                  entered on this page.
                </p>
              </div>
            )}
            {showDepositFallback && (
              <div className="rounded-xl bg-amber-50 p-4">
                <p className="font-semibold text-amber-800">
                  Due at signing · {money(payNow)}
                </p>
                {breakdown && <p className="mt-0.5 text-xs text-amber-700">{breakdown}</p>}
                <p className="mt-1 text-amber-700">
                  {data.payment.zelle ? (
                    <>
                      Pay by Zelle to <strong>{data.payment.zelle}</strong>, or in cash when we
                      deliver.
                    </>
                  ) : (
                    <>{data.business} will contact you shortly with payment details.</>
                  )}
                </p>
              </div>
            )}
            <p>📦 We&apos;ll confirm your delivery time closer to your event date.</p>
            <p>💬 Questions? Contact <strong>{data.business}</strong> directly.</p>
          </div>
        </div>
      </div>
    )
  }

  const activeItems = data.items

  return (
    <div className="mx-auto max-w-lg space-y-4 p-4 pb-28">
      <header className="text-center">
        <h1 className="text-lg font-bold text-brand">{data.business}</h1>
        <p className="text-sm text-gray-500">Review &amp; sign your rental order</p>
        <p className="mt-2 text-xs text-gray-600">
          <strong>{ACCEPTED_PAYMENTS_TITLE}</strong>{' '}
          {acceptedPayments(data.payment.zelle).join('  |  ')}
        </p>
      </header>

      {/* Order summary */}
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <p className="font-semibold">{data.customerName}</p>
        <p className="text-sm text-gray-500">
          Event {formatDate(data.event.eventDate) || '—'} {formatTime(data.event.deliveryTime)} → Pickup{' '}
          {formatDate(data.event.pickupDate || data.event.eventDate) || '—'} {formatTime(data.event.pickupTime)}
        </p>
        {data.event.dateNotes && (
          <p className="mt-1 whitespace-pre-wrap text-sm text-gray-600">
            <b>Date notes · Notas de fecha:</b> {data.event.dateNotes}
          </p>
        )}
        <table className="mt-3 w-full text-sm">
          <tbody>
            {activeItems.map((i, idx) => (
              <tr key={idx} className="border-b border-gray-100">
                <td className="py-1.5">
                  {i.name}
                  {i.options.length > 0 && (
                    <span className="text-gray-400"> ({i.options.join(', ')})</span>
                  )}
                  {i.note && (
                    <span className="block text-xs text-gray-400">{i.note}</span>
                  )}
                </td>
                <td className="py-1.5 text-center text-gray-500">{i.qty ?? ''}</td>
                <td className="py-1.5 text-right">{money(i.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 space-y-1 text-sm">
          <div className="flex justify-between font-bold">
            <span>Total</span>
            <span>{money(data.totals.total)}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Down payment · Anticipo</span>
            <span>{money(data.totals.deposit)}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Balance · Saldo</span>
            <span>{money(data.totals.balance)}</span>
          </div>
          {sec > 0 && (
            <>
              <div className="flex justify-between border-t border-gray-100 pt-1 text-gray-600">
                <span>
                  Security deposit · Depósito{' '}
                  <span className="text-xs text-gray-400">(refundable · reembolsable)</span>
                </span>
                <span>{money(sec)}</span>
              </div>
              <p className="text-xs text-gray-400">
                Returned after we pick up the equipment · Se regresa después de recoger el equipo.
              </p>
              <div className="flex justify-between font-semibold">
                <span>Due at signing · Al firmar</span>
                <span>{money(payNow)}</span>
              </div>
            </>
          )}
          {data.totals.pending != null && (data.totals.paid || 0) + data.totals.pending > 0 && (
            <div className="mt-1 border-t border-gray-200 pt-1">
              <div className="flex justify-between text-gray-600">
                <span>Paid · Pagado</span>
                <span>{money(data.totals.paid ?? 0)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Pending · Pendiente</span>
                <span>{money(data.totals.pending)}</span>
              </div>
            </div>
          )}
        </div>
        {paymentMethodLabel(data.payment.method) && (
          <p className="mt-3 text-sm text-gray-600">
            Payment method · Método de pago:{' '}
            <strong>{paymentMethodLabel(data.payment.method)}</strong>
          </p>
        )}
        {data.payment.method === 'zelle' && data.payment.zelle && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Pay by Zelle · Pague por Zelle: <strong>{data.payment.zelle}</strong> ({money(payNow)})
          </p>
        )}
        {!kiosk && data.payment.method === 'square' && data.payment.squareLink && (
          <a
            href={data.payment.squareLink}
            target="_blank"
            rel="noreferrer"
            className="mt-3 block rounded-lg bg-brand py-2.5 text-center font-semibold text-white"
          >
            Pay Down Payment ({money(data.totals.deposit)})
          </a>
        )}
      </section>

      {/* Driver's license */}
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-1 font-semibold text-gray-800">
          Driver&apos;s license{data.requireDl && <span className="text-red-500"> *</span>}
        </h2>
        <p className="mb-3 text-sm text-gray-500">
          {data.requireDl ? 'Required to sign. ' : ''}
          A photo of your license is kept on file for the rental record and automatically deleted 30 days after your event.
        </p>
        <ul className="mb-3 space-y-1 text-xs text-gray-400">
          <li>📄 Front side only — all 4 corners visible</li>
          <li>💡 Good lighting, no glare or flash reflections</li>
          <li>📐 Lay it flat — hold the phone directly above it</li>
        </ul>
        {dlThumb ? (
          <div className="flex flex-wrap items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dlThumb} alt="license" className="h-16 rounded-lg border border-gray-200" />
            <span className="text-sm font-medium text-green-600">
              {dlUploading ? 'Uploading…' : '✓ Photo added'}
            </span>
            <PhotoCapture onConfirm={uploadDl} label="Replace" />
          </div>
        ) : (
          <PhotoCapture onConfirm={uploadDl} label="Take license photo" />
        )}
        {dlUploading && !dlThumb && <p className="mt-2 text-sm text-gray-500">Uploading…</p>}
        {dlError && <p className="mt-2 text-sm text-red-600">{dlError}</p>}
      </section>

      {/* Waiver */}
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-2 font-semibold text-gray-800">Rental agreement</h2>
        <div
          ref={waiverRef}
          onScroll={onWaiverScroll}
          className="h-56 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs leading-relaxed text-gray-700"
        >
          <Markdown text={data.waiverText} />
        </div>
        {!scrolled && (
          <p className="mt-2 text-center text-xs text-gray-400">
            ↓ Scroll to the end to continue
          </p>
        )}
        <label
          className={`mt-3 flex items-start gap-2 text-sm ${
            scrolled ? 'text-gray-700' : 'text-gray-300'
          }`}
        >
          <input
            type="checkbox"
            disabled={!scrolled}
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-0.5"
          />
          I have read and agree to the rental agreement above.
        </label>
      </section>

      {/* Social-media consent (optional) — omitted for public-property jobs */}
      {data.event.propertyType !== 'public' && (
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-2 font-semibold text-gray-800">
          Photos &amp; video <span className="font-normal text-gray-400">(optional)</span>
        </h2>
        <div className="max-h-56 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs leading-relaxed text-gray-700">
          <Markdown text={data.mediaConsentText} />
        </div>
        <label className="mt-3 flex items-start gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={mediaConsent}
            onChange={(e) => setMediaConsent(e.target.checked)}
            className="mt-0.5"
          />
          I agree to the photo &amp; video release above.
        </label>
      </section>
      )}

      {/* Signature */}
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-2 font-semibold text-gray-800">Signature</h2>
        <SignaturePad onChange={setSignature} disabled={!agreed} />
      </section>

      {error && <p className="text-center text-sm text-red-600">{error}</p>}

      {/* Submit bar */}
      <div className="fixed bottom-0 left-0 right-0 border-t border-gray-200 bg-white p-3">
        <div className="mx-auto max-w-lg">
          {dlUploading ? (
            <p className="mb-1 text-center text-xs text-amber-600">
              Uploading license photo… please wait
            </p>
          ) : data.requireDl && !dlThumb ? (
            <p className="mb-1 text-center text-xs text-amber-600">
              Add your driver&apos;s license photo above to continue
            </p>
          ) : null}
          <button
            onClick={submit}
            disabled={
              !agreed ||
              !signature ||
              submitting ||
              dlUploading ||
              (data.requireDl && !dlThumb)
            }
            className="w-full rounded-lg bg-brand py-3 font-semibold text-white hover:opacity-90 disabled:opacity-40"
          >
            {submitting ? 'Submitting…' : 'Sign & Submit'}
          </button>
        </div>
      </div>

      {idleLeft !== null && (
        // Opaque and over everything: whoever walks up sees no one's details.
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="kiosk-idle-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-white px-6"
        >
          <div className="w-full max-w-sm text-center">
            <h2 id="kiosk-idle-title" className="text-2xl font-semibold text-gray-900">
              Are you still there?
            </h2>
            <p className="text-xl text-gray-700">¿Sigue ahí?</p>
            <p className="mt-3 text-base text-gray-600">
              For your privacy this order closes in{' '}
              <strong className="tabular-nums">{idleLeft}</strong> seconds.
              <br />
              Por su privacidad, esta orden se cierra en{' '}
              <strong className="tabular-nums">{idleLeft}</strong> segundos.
            </p>
            <button
              type="button"
              onClick={stillHere}
              className="mt-6 w-full rounded-xl bg-brand py-4 text-lg font-semibold text-white hover:opacity-90"
            >
              I&apos;m still here · Sigo aquí
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
