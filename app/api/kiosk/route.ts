import { NextRequest, NextResponse } from 'next/server'
import { adminAuth } from '@/lib/firebase/admin'
import { clearKiosk, kioskStatus, newPairingCode, sendToKiosk, unpairKiosk } from '@/lib/kiosk'

export const dynamic = 'force-dynamic'

// The signing iPad, staff side (lib/kiosk.ts): status, a pairing code, unpair,
// send an order to it, take it back. Signed-in staff only.
export async function POST(req: NextRequest) {
  const authz = req.headers.get('authorization') || ''
  const token = authz.startsWith('Bearer ') ? authz.slice(7) : ''
  if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  let uid = ''
  try {
    uid = (await adminAuth.verifyIdToken(token)).uid
  } catch {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const body = (await req.json().catch(() => ({}))) as { action?: string; orderId?: string; label?: string }
  try {
    switch (body.action) {
      case 'status':
        return NextResponse.json(await kioskStatus())
      case 'pair-code':
        return NextResponse.json(await newPairingCode(uid))
      case 'unpair':
        await unpairKiosk()
        return NextResponse.json({ ok: true })
      case 'send': {
        const orderId = String(body.orderId ?? '')
        if (!orderId || orderId.includes('/')) return NextResponse.json({ error: 'bad_order' }, { status: 400 })
        const r = await sendToKiosk(orderId, String(body.label ?? ''), uid)
        if (r !== 'ok') return NextResponse.json({ error: r }, { status: r === 'not_paired' ? 409 : 400 })
        return NextResponse.json({ ok: true })
      }
      case 'cancel':
        await clearKiosk(typeof body.orderId === 'string' ? body.orderId : undefined)
        return NextResponse.json({ ok: true })
      default:
        return NextResponse.json({ error: 'action' }, { status: 400 })
    }
  } catch (e: any) {
    console.error('kiosk (staff)', e)
    return NextResponse.json({ error: 'server' }, { status: 500 })
  }
}
