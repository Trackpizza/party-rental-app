import { doc, getDoc, setDoc } from 'firebase/firestore'
import { db } from './firebase/client'

export interface StaffMember {
  name: string
  email: string
  phone: string // optional; enables the Text/QR (Phone Link) action for crew
}

export interface BusinessSettings {
  businessName: string      // printed at the top of the rental agreement
  businessPhone: string     // agreement header + email footers
  businessAddress: string   // agreement header
  zelleNumber: string       // shown to the customer when paying by Zelle
  calendarId: string        // Google Calendar to write delivery/pickup events to
  calendarSync: boolean     // master switch for Google Calendar syncing
  calendarTimeZone: string  // IANA zone the event times are written in
  googleReviewUrl: string
  taxRate: number // percent, e.g. 9.5
  staff: StaffMember[]
  requireDl: boolean // require a DL photo before the customer can sign
  squareAutoLinks: boolean // auto-generate Square deposit/balance links (off = manual paste only)
  producerEmails: string[] // where "send content to producer" emails go (one or more)
  videoReleaseText: string // media release the customer agrees to before recording
  mediaConsentText: string // social-media consent checkbox shown in the signing flow
}

export const DEFAULT_VIDEO_RELEASE =
  'I give permission to use this video and photos from my event for advertising and social media.\n' +
  'Doy permiso para usar este video y las fotos de mi evento para publicidad y redes sociales.'

export const DEFAULT_MEDIA_CONSENT =
  'We can take setup photos and a short walkthrough video of your event before guests arrive to use on social media and advertising — and we’ll send you the photos and video afterward.\n' +
  'Podemos tomar fotos del montaje y un video corto de su evento antes de que lleguen los invitados para usarlos en redes sociales y publicidad, y le enviaremos las fotos y el video después.'

// Resolve the producer recipient list from raw settings data. Prefers the
// `producerEmails` array; falls back to the legacy single `producerEmail`
// field so docs saved before multi-producer support still work. Safe to call
// from both client and admin SDK (operates on a plain data object).
export function producerRecipients(d: any): string[] {
  const list = Array.isArray(d?.producerEmails)
    ? d.producerEmails
    : d?.producerEmail
      ? [d.producerEmail]
      : []
  return list
    .map((e: any) => (typeof e === 'string' ? e.trim() : ''))
    .filter(Boolean)
}

function str(v: any): string {
  return typeof v === 'string' ? v.trim() : ''
}

// Business identity shown on the agreement, the signing page and emails.
// Saved settings win; the NEXT_PUBLIC_* values stay as the fallback so an
// install that has not saved Settings yet keeps working exactly as before.
// Takes a plain data object, so server components reading the doc through the
// admin SDK can use it too.
export function businessInfo(d: any) {
  return {
    businessName:
      str(d?.businessName) || process.env.NEXT_PUBLIC_BUSINESS_NAME || 'Party Rentals',
    businessPhone: str(d?.businessPhone) || process.env.NEXT_PUBLIC_BUSINESS_PHONE || '',
    businessAddress:
      str(d?.businessAddress) || process.env.NEXT_PUBLIC_BUSINESS_ADDRESS || '',
    zelleNumber: str(d?.zelleNumber) || process.env.NEXT_PUBLIC_ZELLE_NUMBER || '',
  }
}

// Every accepted way to pay, as one line. Printed or sent on everything the
// customer or crew sees (agreement, signing page, job ticket, emails) so a
// customer can switch methods without asking, and every surface reads the same.
// One definition on purpose — hand-copied versions drift. Square is left off
// while it is not in use.
export const ACCEPTED_PAYMENTS_TITLE = 'We accept · Aceptamos:'

export function acceptedPayments(zelleNumber: string): string[] {
  return [
    zelleNumber ? `Zelle ${zelleNumber}` : '',
    'Credit/Debit card · Tarjeta',
    'Cash · Efectivo',
  ].filter(Boolean)
}

/** HTML for emails: escaped, since the Zelle number comes from Settings. */
export function acceptedPaymentsHtml(zelleNumber: string): string {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<p style="margin:4px 0 12px;font-size:13px;color:#374151;"><strong>${esc(
    ACCEPTED_PAYMENTS_TITLE,
  )}</strong> ${acceptedPayments(zelleNumber).map(esc).join(' &nbsp;|&nbsp; ')}</p>`
}

export async function getBusinessSettings(): Promise<BusinessSettings> {
  const snap = await getDoc(doc(db, 'settings', 'business'))
  const d = snap.exists() ? (snap.data() as any) : {}
  return {
    ...businessInfo(d),
    calendarId: str(d.calendarId),
    calendarSync: typeof d.calendarSync === 'boolean' ? d.calendarSync : false,
    calendarTimeZone: str(d.calendarTimeZone) || 'America/Los_Angeles',
    googleReviewUrl: d.googleReviewUrl || '',
    taxRate: typeof d.taxRate === 'number' ? d.taxRate : 0,
    staff: Array.isArray(d.staff)
      ? d.staff.map((s: any) => ({ name: s.name || '', email: s.email || '', phone: s.phone || '' }))
      : [],
    requireDl: typeof d.requireDl === 'boolean' ? d.requireDl : true,
    squareAutoLinks: typeof d.squareAutoLinks === 'boolean' ? d.squareAutoLinks : false,
    producerEmails: producerRecipients(d),
    videoReleaseText: d.videoReleaseText || DEFAULT_VIDEO_RELEASE,
    mediaConsentText: d.mediaConsentText || DEFAULT_MEDIA_CONSENT,
  }
}

export async function saveBusinessSettings(s: BusinessSettings): Promise<void> {
  await setDoc(doc(db, 'settings', 'business'), s, { merge: true })
}
