import { adminDb } from '@/lib/firebase/admin'
import { DEFAULT_WAIVER } from '@/lib/waiver'
import { DEFAULT_MEDIA_CONSENT, businessInfo } from '@/lib/settings'
import SignFlow, { SignFlowData } from '@/components/SignFlow'
import CustomerDLRetake from '@/components/CustomerDLRetake'
import { customerName, itemName, type Order } from '@/lib/types'
import { formatDate, paymentStatus } from '@/lib/orders'

export const dynamic = 'force-dynamic'


interface WaiverSettingsLike2 {
  text: string
  version: string
}

async function loadOrder(id: string): Promise<Order | null> {
  const snap = await adminDb.collection('orders').doc(id).get()
  if (!snap.exists) return null
  return { id: snap.id, ...(snap.data() as Omit<Order, 'id'>) }
}

async function loadWaiver(): Promise<WaiverSettingsLike2> {
  const snap = await adminDb.collection('settings').doc('waiver').get()
  if (snap.exists) {
    const d = snap.data() as any
    return { text: d.text, version: d.version }
  }
  return { text: DEFAULT_WAIVER, version: 'v1' }
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
        {children}
      </div>
    </main>
  )
}

export default async function OrderSignPage({
  params,
}: {
  params: { id: string }
}) {
  const order = await loadOrder(params.id)

  // Read once up front: the not-found branch below needs the business name too.
  const bizSnap = await adminDb.collection('settings').doc('business').get()
  const bizData = bizSnap.exists ? (bizSnap.data() as any) : {}
  // Settings first, env as fallback — same resolution the agreement uses.
  const { businessName: business, zelleNumber: zelle } = businessInfo(bizData)

  if (!order) {
    return (
      <Centered>
        <h1 className="text-lg font-bold text-gray-700">Order not found</h1>
        <p className="mt-2 text-sm text-gray-500">
          This link may be incorrect or expired. Please contact {business}.
        </p>
      </Centered>
    )
  }

  if (order.signature) {
    return (
      <Centered>
        <div className="text-4xl">✅</div>
        <h1 className="mt-3 text-lg font-bold text-green-700">Already signed</h1>
        <p className="mt-2 text-sm text-gray-500">
          This order was signed on{' '}
          {formatDate(order.signature.signedAt)}. Thank you!
        </p>
        {(order.dlPhotos?.length || 0) > 0 && <CustomerDLRetake orderId={order.id} />}
      </Centered>
    )
  }

  const waiver = await loadWaiver()
  const requireDl = bizData.requireDl !== false
  const mediaConsentText = bizData.mediaConsentText || DEFAULT_MEDIA_CONSENT

  const data: SignFlowData = {
    orderId: order.id,
    business,
    requireDl,
    customerName: customerName(order.customer),
    items: order.items
      .filter((i) => i.qty || i.amount || (i.options && i.options.length) || i.description || i.note)
      .map((i) => ({
        name: itemName(i),
        qty: i.qty,
        options: i.options || [],
        amount: i.amount,
        note: i.note || '',
      })),
    totals: {
      total: order.totals.total,
      deposit: order.totals.deposit,
      balance: order.totals.balance,
      securityDeposit: order.securityDeposit && order.securityDeposit > 0 ? order.securityDeposit : null,
      paid: paymentStatus(order).paid,
      pending: paymentStatus(order).pending,
    },
    event: {
      eventDate: order.event.eventDate,
      deliveryTime: order.event.deliveryTime,
      pickupDate: order.event.pickupDate || '',
      pickupTime: order.event.pickupTime,
      dateNotes: order.event.dateNotes?.trim() || '',
      propertyType: order.event.propertyType ?? 'private',
    },
    payment: {
      method: order.paymentMethod,
      zelle,
      squareLink: order.squareLink,
    },
    waiverText: waiver.text,
    waiverVersion: waiver.version,
    mediaConsentText,
  }

  return (
    <main className="min-h-screen bg-gray-50">
      <SignFlow data={data} />
    </main>
  )
}
