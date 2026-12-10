'use client'

// The signing iPad's home — see lib/kiosk.ts.
//
// NO staff sign-in lives on this device: if one is found it is signed out at
// once. Not paired: type the 6-digit code from Settings → Signing iPad.
// Paired: a calm waiting screen that checks every 3 seconds for an order staff
// sent, and opens it (/order/<id>?kiosk=1). Unpaired from Settings: it says so.
import { useEffect, useState } from 'react'
import { signOut } from 'firebase/auth'
import { auth } from '@/lib/firebase/client'
import { KIOSK_SECRET_KEY, readKioskSecret } from '@/lib/kioskClient'

export default function KioskPage() {
  const [secret, setSecret] = useState('')
  const [ready, setReady] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lost, setLost] = useState(false)
  const [business, setBusiness] = useState(process.env.NEXT_PUBLIC_BUSINESS_NAME || '')

  // Never a staff session on the signing iPad.
  useEffect(() => {
    void auth
      .authStateReady()
      .then(() => (auth.currentUser ? signOut(auth) : undefined))
      .catch(() => undefined)
    // After mount: localStorage belongs to the browser, not the server render.
    setSecret(readKioskSecret())
    setReady(true)
  }, [])

  useEffect(() => {
    if (!secret) return
    let stop = false
    const tick = async () => {
      const out = await fetch('/api/public/kiosk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-kiosk': secret },
        body: JSON.stringify({ action: 'poll' }),
      })
        .then((r) => r.json())
        .catch(() => null)
      if (stop || !out) return
      if (out.paired === false) {
        try {
          localStorage.removeItem(KIOSK_SECRET_KEY)
        } catch {}
        setLost(true)
        setSecret('')
        return
      }
      if (out.business) setBusiness(out.business)
      if (out.orderId) window.location.assign(`/order/${out.orderId}?kiosk=1`)
    }
    void tick()
    const iv = setInterval(tick, 3000)
    return () => {
      stop = true
      clearInterval(iv)
    }
  }, [secret])

  const pair = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/public/kiosk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'pair', code: code.trim() }),
      })
      const out = (await res.json().catch(() => ({}))) as { secret?: string }
      if (!res.ok || !out.secret) {
        setError("That code didn't work. Make a new one in Settings → Signing iPad.")
        return
      }
      try {
        localStorage.setItem(KIOSK_SECRET_KEY, out.secret)
      } catch {
        setError("This browser won't keep the pairing (private browsing?). Use Safari normally.")
        return
      }
      setLost(false)
      setSecret(out.secret)
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-6">
      <div className="w-full max-w-md text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand">{business}</p>
        {!ready ? null : secret ? (
          <>
            <h1 className="mt-6 text-3xl font-semibold text-gray-900">Welcome · Bienvenido</h1>
            <p className="mt-3 text-lg text-gray-600">Your rental order will appear here in a moment.</p>
            <p className="text-lg text-gray-600">Su orden de renta aparecerá aquí en un momento.</p>
            <div className="mx-auto mt-8 h-2 w-24 animate-pulse rounded-full bg-gray-200" aria-hidden="true" />
          </>
        ) : (
          <>
            <h1 className="mt-6 text-2xl font-semibold text-gray-900">
              {lost ? 'This iPad was unpaired' : 'Pair this iPad'}
            </h1>
            <p className="mt-2 text-sm text-gray-600">
              On a staff computer: <strong>Settings → Signing iPad → Pair an iPad</strong>, then type the 6-digit
              code here.
            </p>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="mx-auto mt-6 block w-48 rounded-xl border border-gray-300 px-4 py-3 text-center text-2xl tracking-[0.4em] text-gray-900 focus:border-brand focus:outline-none"
              placeholder="••••••"
              aria-label="Pairing code"
            />
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            <button
              onClick={pair}
              disabled={busy || code.length !== 6}
              className="mt-4 w-48 rounded-xl bg-brand py-3 text-base font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              {busy ? 'Pairing…' : 'Pair'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
