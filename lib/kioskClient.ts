'use client'

// The signing iPad, browser side (lib/kiosk.ts has the server): where the iPad
// keeps its secret, and the staff calls used by "Send to the iPad" and
// Settings → Signing iPad.
import { auth } from './firebase/client'

export const KIOSK_SECRET_KEY = 'party_kiosk_secret'

export type KioskStatus = {
  paired: boolean
  pairedAt?: string
  current: { orderId: string; label: string; sentAt: string } | null
  lastTimeout?: { orderId: string; label: string; at: string; why: 'idle' | 'stale' } | null
}

async function call<T>(body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: T }> {
  const token = await auth.currentUser?.getIdToken()
  const res = await fetch('/api/kiosk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as T }
}

export const kioskStatus = () => call<KioskStatus>({ action: 'status' })
export const kioskPairCode = () => call<{ code?: string; expiresAt?: string }>({ action: 'pair-code' })
export const kioskUnpair = () => call<{ ok?: boolean }>({ action: 'unpair' })
export const kioskSend = (orderId: string, label: string) =>
  call<{ ok?: boolean; error?: string }>({ action: 'send', orderId, label })
export const kioskCancel = (orderId?: string) => call<{ ok?: boolean }>({ action: 'cancel', orderId })

/** The iPad's own secret, if this browser is a paired iPad. */
export function readKioskSecret(): string {
  try {
    return localStorage.getItem(KIOSK_SECRET_KEY) ?? ''
  } catch {
    return ''
  }
}
