'use client'

// "📲 Send to the iPad" — puts this order on the store's paired signing iPad
// (lib/kiosk.ts). The iPad never holds a staff sign-in; the signature shows up
// on the order page here the usual way (it updates live). "Take it back"
// clears the iPad if the customer isn't signing after all.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { kioskCancel, kioskSend, kioskStatus } from '@/lib/kioskClient'

export default function KioskSendButton({ orderId, label }: { orderId: string; label: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'not_paired' | 'error'>('idle')
  /** The iPad closed it unfinished: left untouched, or sent over an hour ago. */
  const [timedOut, setTimedOut] = useState<'idle' | 'stale' | null>(null)

  // On load, notice if this order is already on the iPad.
  useEffect(() => {
    let live = true
    kioskStatus()
      .then((r) => {
        if (live && r.ok && r.data.current?.orderId === orderId) setState('sent')
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [orderId])

  // While it is on the iPad, check every 10 s whether it timed out there.
  useEffect(() => {
    if (state !== 'sent') return
    const iv = setInterval(async () => {
      const r = await kioskStatus().catch(() => null)
      if (!r?.ok) return
      const t = r.data.lastTimeout
      if (r.data.current?.orderId === orderId) return
      if (t?.orderId === orderId) setTimedOut(t.why)
      setState('idle')
    }, 10_000)
    return () => clearInterval(iv)
  }, [state, orderId])

  const send = async () => {
    setState('busy')
    setTimedOut(null)
    try {
      const r = await kioskSend(orderId, label)
      if (r.ok) setState('sent')
      else setState(r.data.error === 'not_paired' ? 'not_paired' : 'error')
    } catch {
      setState('error')
    }
  }

  if (state === 'sent') {
    return (
      <div className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-sm text-purple-900">
        <p>
          📲 <strong>On the iPad</strong> — hand it to the customer. Their signature shows on this page when they
          finish.
        </p>
        <div className="mt-1 flex gap-3 text-xs">
          <button type="button" onClick={send} className="font-medium underline">
            Send again
          </button>
          <button
            type="button"
            onClick={async () => {
              await kioskCancel(orderId).catch(() => undefined)
              setState('idle')
            }}
            className="font-medium underline"
          >
            Take it back
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        onClick={send}
        disabled={state === 'busy'}
        className="rounded-lg bg-brand px-5 py-2.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
      >
        {state === 'busy' ? 'Sending…' : timedOut ? '📲 Send to the iPad again' : '📲 Send to the iPad'}
      </button>
      {timedOut && (
        <p className="mt-1 text-xs text-amber-800">
          ⏱ The iPad closed this order —{' '}
          {timedOut === 'idle' ? 'no one touched it for 11 minutes' : 'it was sent over an hour ago'}. Send it again
          when the customer is ready.
        </p>
      )}
      {state === 'not_paired' && (
        <p className="mt-1 text-xs text-amber-800">
          No iPad is paired. Pair it in{' '}
          <Link href="/admin/settings?tab=ipad" className="underline">
            Settings → Signing iPad
          </Link>
          .
        </p>
      )}
      {state === 'error' && (
        <p className="mt-1 text-xs text-red-600">Couldn&apos;t send it. Check the connection and try again.</p>
      )}
    </div>
  )
}
