'use client'

// Settings → Signing iPad (ported from the med spa records kiosk) — see
// lib/kiosk.ts. Pair: a 6-digit code (10 minutes) to type on the iPad at
// /kiosk. Pairing again replaces the old pairing, so a lost or reset iPad is
// fixed the same way. Unpair: it stops at once. Also shows what is on the
// iPad now, with "Clear the iPad".
import { useCallback, useEffect, useState } from 'react'
import { kioskCancel, kioskPairCode, kioskStatus, kioskUnpair, type KioskStatus } from '@/lib/kioskClient'
import { formatDateTime } from '@/lib/orders'

function SetupSteps({ kioskUrl }: { kioskUrl: string }) {
  return (
    <details className="rounded-lg border border-gray-200 px-3 py-2">
      <summary className="cursor-pointer text-sm font-semibold text-gray-800">How to set up the iPad</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-gray-700">
        <li>
          On the iPad, open Safari and go to <strong className="break-all">{kioskUrl}</strong>.
        </li>
        <li>
          Tap Share → <strong>Add to Home Screen</strong>. A <strong>Sign</strong> icon appears.
        </li>
        <li>
          Open the iPad from the new <strong>Sign</strong> icon — not from Safari.
        </li>
        <li>
          Here, press <strong>Pair an iPad</strong>, and type the code <strong>in the Sign app</strong>.
        </li>
      </ol>
      <p className="mt-2 text-xs text-gray-600">
        The Sign app keeps its own pairing; one done in Safari doesn&apos;t carry over. The Sign app never stays
        signed in as staff — if a staff sign-in is found there, it is signed out — and that does not affect
        Safari, so the same iPad can still be used for the admin from Safari.
      </p>
      <p className="mt-2 text-xs text-gray-600">
        Tips: keep it charging at the counter with Auto-Lock at 5 minutes or longer (an order left untouched closes
        itself after 11 minutes). <strong>Guided Access</strong> (Settings → Accessibility) keeps a customer inside
        the Sign app. Pairing again replaces the old pairing — one signing iPad at a time.
      </p>
    </details>
  )
}

export default function SigningIpadCard() {
  const [status, setStatus] = useState<KioskStatus | null>(null)
  const [code, setCode] = useState<{ code: string; madeAt: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    const r = await kioskStatus().catch(() => null)
    if (!r?.ok) return
    setStatus(r.data)
    // The code was used: paired AFTER it was made.
    const at = r.data.pairedAt ? new Date(r.data.pairedAt).getTime() : 0
    setCode((c) => (c && r.data.paired && at >= c.madeAt ? null : c))
  }, [])

  useEffect(() => {
    void refresh()
    // While a code is showing, watch for the iPad to use it.
    const iv = code ? setInterval(refresh, 3000) : undefined
    return () => {
      if (iv) clearInterval(iv)
    }
  }, [refresh, code])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch {
      setError("That didn't work. Check the connection and try again.")
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  const pair = () =>
    run(async () => {
      const r = await kioskPairCode()
      if (!r.ok || !r.data.code) throw new Error(String(r.status))
      setCode({ code: r.data.code, madeAt: Date.now() - 5000 })
    })

  const kioskUrl = typeof window !== 'undefined' ? `${window.location.origin}/kiosk` : '/kiosk'

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-800">Signing iPad</h2>
        {status?.paired && (
          <span className="rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
            Paired
          </span>
        )}
      </div>
      <div className="space-y-3 text-sm text-gray-700">
        <p className="text-sm text-gray-500">
          The iPad at the counter is a <strong>signing device</strong>: it is never signed in to the admin, and it
          can only show the order you send it (&ldquo;📲 Send to the iPad&rdquo; on an order). The customer reviews
          it, takes the license photo and signs; then it says &ldquo;please hand the iPad back&rdquo; and waits for
          the next one. An order left untouched for 10 minutes asks &ldquo;Are you still there?&rdquo; and closes a
          minute later; one sent over an hour ago is cleared.
        </p>
        <SetupSteps kioskUrl={kioskUrl} />

        {code ? (
          <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
            <p className="text-sm text-purple-900">
              On the iPad, open the <strong>Sign</strong> app (or <strong className="break-all">{kioskUrl}</strong>) and
              type:
            </p>
            <p className="mt-2 font-mono text-4xl font-semibold tracking-[0.3em] text-purple-900">{code.code}</p>
            <p className="mt-1 text-xs text-purple-800">Good for 10 minutes. This page updates when the iPad is paired.</p>
            <button onClick={() => setCode(null)} className="mt-2 text-xs text-purple-700 underline">
              Cancel
            </button>
          </div>
        ) : status?.paired ? (
          <>
            <p>
              ✓ Paired {formatDateTime(status.pairedAt)}.{' '}
              {status.current ? (
                <>
                  On the iPad now: <strong>{status.current.label || 'an order'}</strong> (sent{' '}
                  {formatDateTime(status.current.sentAt)}).
                </>
              ) : (
                <>Waiting for an order.</>
              )}
            </p>
            {status.lastTimeout && !status.current && (
              <p className="text-xs text-amber-800">
                ⏱ Last closed unfinished: <strong>{status.lastTimeout.label || 'an order'}</strong> (
                {status.lastTimeout.why === 'idle' ? 'left untouched' : 'sent over an hour before'},{' '}
                {formatDateTime(status.lastTimeout.at)}).
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {status.current && (
                <button
                  disabled={busy}
                  onClick={() => run(() => kioskCancel())}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-brand disabled:opacity-40"
                >
                  Clear the iPad
                </button>
              )}
              <button
                disabled={busy}
                onClick={pair}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-brand disabled:opacity-40"
              >
                Pair again (new code)
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Unpair the signing iPad? It stops showing orders at once, until it is paired again.'))
                    void run(() => kioskUnpair())
                }}
                className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
              >
                Unpair
              </button>
            </div>
          </>
        ) : (
          <>
            <p>{status ? 'No iPad is paired yet.' : 'Checking…'}</p>
            <button
              disabled={busy || !status}
              onClick={pair}
              className="rounded-lg bg-brand px-5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Making a code…' : 'Pair an iPad'}
            </button>
          </>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </section>
  )
}
