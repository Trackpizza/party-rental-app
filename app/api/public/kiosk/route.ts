import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase/admin'
import { businessInfo } from '@/lib/settings'
import { clearKiosk, kioskFromRequest, kioskNow, pairWithCode, timeoutKiosk } from '@/lib/kiosk'

export const dynamic = 'force-dynamic'

// The signing iPad itself (lib/kiosk.ts) — no staff sign-in, ever.
//  - pair {code}       → { secret }  (each code allows 8 guesses, then dies)
//  - poll (x-kiosk)    → { paired, orderId | null, business }
//  - done (x-kiosk)    → clears the order it just finished
//  - timeout (x-kiosk) → the order was left untouched; cleared, staff told
export async function POST(req: NextRequest) {
  const headers = { 'Cache-Control': 'no-store' }
  try {
    const body = (await req.json().catch(() => ({}))) as { action?: string; code?: string; orderId?: string }

    if (body.action === 'pair') {
      const secret = await pairWithCode(String(body.code ?? '').trim())
      if (!secret) return NextResponse.json({ error: 'bad_code' }, { status: 400, headers })
      return NextResponse.json({ secret }, { headers })
    }

    const k = await kioskFromRequest(req)
    if (!k) return NextResponse.json({ paired: false }, { headers })

    if (body.action === 'done') {
      await clearKiosk(typeof body.orderId === 'string' ? body.orderId : undefined)
      return NextResponse.json({ ok: true }, { headers })
    }
    if (body.action === 'timeout') {
      if (typeof body.orderId === 'string' && body.orderId) await timeoutKiosk(body.orderId, 'idle')
      return NextResponse.json({ ok: true }, { headers })
    }

    // The waiting screen shows the business name; the iPad is not signed in,
    // so it cannot read Settings itself.
    const biz = await adminDb.collection('settings').doc('business').get()
    return NextResponse.json(
      { paired: true, orderId: await kioskNow(k), business: businessInfo(biz.data()).businessName },
      { headers },
    )
  } catch (e: any) {
    console.error('kiosk (iPad)', e)
    return NextResponse.json({ error: 'server' }, { status: 500, headers })
  }
}
