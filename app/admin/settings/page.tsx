'use client'

import { useEffect, useState } from 'react'
import { updatePassword, reauthenticateWithCredential, EmailAuthProvider } from 'firebase/auth'
import { auth } from '@/lib/firebase/client'
import { getWaiver, saveWaiver, DEFAULT_WAIVER } from '@/lib/waiver'
import { getBusinessSettings, saveBusinessSettings, StaffMember } from '@/lib/settings'
import MarkdownField from '@/components/MarkdownField'
import SigningIpadCard from '@/components/SigningIpadCard'
import { useToast } from '@/components/Toast'

// Every settings card is read-only until someone presses Edit, so a stray tap
// or a phone left on this page can't quietly change the business name, Zelle
// number, tax rate or waiver. Only one card can be open at a time.
//
// Defined at module level on purpose: a component declared inside the page
// would be a new type on every render, remounting its inputs on each keystroke.
type SectionId =
  | 'business'
  | 'calendar'
  | 'tax'
  | 'dl'
  | 'review'
  | 'square'
  | 'staff'
  | 'producer'
  | 'videoRelease'
  | 'consent'
  | 'waiver'

function LockedSection({
  id,
  title,
  aside,
  editing,
  saving,
  onEdit,
  onSave,
  onCancel,
  saveLabel = 'Save',
  children,
}: {
  id: SectionId
  title: string
  aside?: React.ReactNode
  editing: SectionId | null
  saving: boolean
  onEdit: (id: SectionId) => void
  onSave: () => void
  onCancel: () => void
  saveLabel?: string
  children: React.ReactNode
}) {
  const open = editing === id
  const otherOpen = editing !== null && !open
  return (
    <section
      className={`rounded-2xl bg-white p-5 shadow-sm ${open ? 'ring-2 ring-brand/40' : ''}`}
    >
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-800">{title}</h2>
        <div className="flex items-center gap-3">
          {aside}
          {!open && (
            <button
              type="button"
              onClick={() => onEdit(id)}
              disabled={otherOpen}
              title={otherOpen ? 'Save or cancel the card you are editing first' : undefined}
              className="rounded-lg border border-gray-300 px-3 py-1 text-sm font-medium text-gray-700 hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-40"
            >
              ✎ Edit
            </button>
          )}
        </div>
      </div>
      {/* A disabled fieldset natively disables every input, textarea, select and
          button inside it — including "+ Add staff", ✕ and "Reset to default". */}
      <fieldset disabled={!open} className="settings-lock">
        {children}
      </fieldset>
      {open && (
        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="rounded-lg bg-brand px-5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving…' : saveLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg px-3 py-2 text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      )}
    </section>
  )
}

export default function SettingsPage() {
  const { toast } = useToast()
  const [text, setText] = useState('')
  const [version, setVersion] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [bizName, setBizName] = useState('')
  const [bizPhone, setBizPhone] = useState('')
  const [bizAddress, setBizAddress] = useState('')
  const [zelleNumber, setZelleNumber] = useState('')
  const [calendarId, setCalendarId] = useState('')
  const [calendarSync, setCalendarSync] = useState(false)
  const [calendarTimeZone, setCalendarTimeZone] = useState('America/Los_Angeles')
  const [calStatus, setCalStatus] = useState<any>(null)
  const [reviewUrl, setReviewUrl] = useState('')
  const [taxRate, setTaxRate] = useState('')
  const [requireDl, setRequireDl] = useState(true)
  const [squareAutoLinks, setSquareAutoLinks] = useState(false)
  const [producerEmails, setProducerEmails] = useState<string[]>([])
  const [videoRelease, setVideoRelease] = useState('')
  const [consentText, setConsentText] = useState('')
  const [staff, setStaff] = useState<StaffMember[]>([])
  const [bizSaving, setBizSaving] = useState(false)

  // Which card is unlocked for editing, if any.
  const [editing, setEditing] = useState<SectionId | null>(null)

  const [curPw, setCurPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwSaving, setPwSaving] = useState(false)

  const TABS = ['General', 'Payments', 'Staff & Crew', 'Signing iPad', 'Media & Consent', 'Waiver', 'Account'] as const
  type Tab = typeof TABS[number]
  const [activeTab, setActiveTab] = useState<Tab>('General')
  // ?tab=ipad opens the Signing iPad tab (the "no iPad paired" link on an order).
  useEffect(() => {
    if (/[?&]tab=ipad\b/.test(window.location.search)) setActiveTab('Signing iPad')
  }, [])

  // Service-account address + whether it can actually reach the saved calendar.
  useEffect(() => {
    ;(async () => {
      try {
        const token = await auth.currentUser?.getIdToken()
        if (!token) return
        const r = await fetch('/api/calendar/status', {
          headers: { Authorization: `Bearer ${token}` },
        })
        setCalStatus(await r.json())
      } catch {}
    })()
  }, [saving, bizSaving])

  // Pull the saved business settings into the form. Also how Cancel throws away
  // unsaved edits — it simply reloads what is stored.
  async function loadBiz() {
    const b = await getBusinessSettings()
    setBizName(b.businessName)
    setBizPhone(b.businessPhone)
    setBizAddress(b.businessAddress)
    setZelleNumber(b.zelleNumber)
    setCalendarId(b.calendarId)
    setCalendarSync(b.calendarSync)
    setCalendarTimeZone(b.calendarTimeZone)
    setReviewUrl(b.googleReviewUrl)
    setTaxRate(b.taxRate ? String(b.taxRate) : '')
    setRequireDl(b.requireDl)
    setSquareAutoLinks(b.squareAutoLinks)
    setProducerEmails(b.producerEmails)
    setVideoRelease(b.videoReleaseText)
    setConsentText(b.mediaConsentText)
    setStaff(b.staff)
  }

  async function loadWaiver() {
    const w = await getWaiver()
    setText(w.text)
    setVersion(w.version)
    setLoading(false)
  }

  useEffect(() => {
    loadWaiver()
    loadBiz()
  }, [])

  async function saveBiz() {
    setBizSaving(true)
    try {
      await saveBusinessSettings({
        businessName: bizName.trim(),
        businessPhone: bizPhone.trim(),
        businessAddress: bizAddress.trim(),
        zelleNumber: zelleNumber.trim(),
        calendarId: calendarId.trim(),
        calendarSync,
        calendarTimeZone: calendarTimeZone.trim() || 'America/Los_Angeles',
        googleReviewUrl: reviewUrl.trim(),
        taxRate: parseFloat(taxRate) || 0,
        requireDl,
        squareAutoLinks,
        producerEmails: producerEmails.map((e) => e.trim()).filter(Boolean),
        videoReleaseText: videoRelease,
        mediaConsentText: consentText,
        staff: staff
          .map((s) => ({ name: s.name.trim(), email: s.email.trim(), phone: (s.phone || '').trim() }))
          .filter((s) => s.name || s.email || s.phone),
      })
      setEditing(null) // lock again only once it is actually saved
      toast('Settings saved')
    } catch (e: any) {
      toast(e?.message || 'Could not save settings.', 'error') // stays open so nothing is lost
    } finally {
      setBizSaving(false)
    }
  }

  async function saveWaiverSection() {
    setSaving(true)
    try {
      await saveWaiver(text)
      const w = await getWaiver()
      setVersion(w.version)
      setEditing(null)
      toast('Waiver saved')
    } catch (e: any) {
      toast(e?.message || 'Could not save the waiver.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function cancelEdit() {
    const was = editing
    setEditing(null)
    if (was === 'waiver') await loadWaiver()
    else await loadBiz()
  }

  function switchTab(tab: Tab) {
    if (tab === activeTab) return
    // An open card on a hidden tab would block every other Edit button with no
    // visible reason, so leaving the tab ends the edit.
    if (editing) {
      if (!window.confirm('Discard the changes you have not saved?')) return
      cancelEdit()
    }
    setActiveTab(tab)
  }

  async function changePassword() {
    const user = auth.currentUser
    if (!user || !user.email) {
      toast('Not signed in.', 'error')
      return
    }
    if (newPw.length < 6) {
      toast('New password must be at least 6 characters.', 'error')
      return
    }
    if (newPw !== confirmPw) {
      toast('New passwords do not match.', 'error')
      return
    }
    setPwSaving(true)
    try {
      const cred = EmailAuthProvider.credential(user.email, curPw)
      await reauthenticateWithCredential(user, cred)
      await updatePassword(user, newPw)
      toast('Password changed')
      setCurPw('')
      setNewPw('')
      setConfirmPw('')
    } catch (e: any) {
      const code = e?.code || ''
      toast(
        code === 'auth/wrong-password' || code === 'auth/invalid-credential'
          ? 'Current password is incorrect.'
          : 'Could not change password. Try again.',
        'error',
      )
    } finally {
      setPwSaving(false)
    }
  }

  // Shared props for every business-settings card.
  const biz = {
    editing,
    saving: bizSaving,
    onEdit: setEditing,
    onSave: saveBiz,
    onCancel: cancelEdit,
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Settings</h1>
      <p className="-mt-2 text-sm text-gray-500">
        Settings are locked. Press <strong>✎ Edit</strong> on a card to change it, then Save.
      </p>

      {/* Tab bar */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">
        {TABS.map((tab) => (
          <button
            key={tab}
            onClick={() => switchTab(tab)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === tab
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* General */}
      {activeTab === 'General' && (
        <div className="space-y-4">
          <LockedSection id="business" title="Business info" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              Printed at the top of every rental agreement and shown to customers on the
              signing page. The Zelle number is printed on every agreement.
            </p>
            <div className="grid max-w-xl gap-3">
              <label className="text-sm font-medium text-gray-700">
                Business name
                <input
                  type="text"
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  placeholder="Party Supplies La Poblanita 2"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal focus:border-brand focus:outline-none"
                />
              </label>
              <label className="text-sm font-medium text-gray-700">
                Phone
                <input
                  type="tel"
                  value={bizPhone}
                  onChange={(e) => setBizPhone(e.target.value)}
                  placeholder="818.982.5234"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal focus:border-brand focus:outline-none"
                />
              </label>
              <label className="text-sm font-medium text-gray-700">
                Address
                <input
                  type="text"
                  value={bizAddress}
                  onChange={(e) => setBizAddress(e.target.value)}
                  placeholder="12034 Vanowen Street, North Hollywood, CA 91605"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal focus:border-brand focus:outline-none"
                />
              </label>
              <label className="text-sm font-medium text-gray-700">
                Zelle number
                <input
                  type="tel"
                  value={zelleNumber}
                  onChange={(e) => setZelleNumber(e.target.value)}
                  placeholder="747.389.8112"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal focus:border-brand focus:outline-none"
                />
              </label>
            </div>
          </LockedSection>

          <LockedSection id="calendar" title="Google Calendar" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              Writes a Delivery and a Pickup event for every order onto one Google
              Calendar, so jobs appear in your normal Calendar app. Give the crew
              view-only access to that calendar and they will see the schedule too.
            </p>

            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={calendarSync}
                onChange={(e) => setCalendarSync(e.target.checked)}
                className="mt-0.5"
              />
              <span>Keep orders synced to Google Calendar</span>
            </label>

            <div className="mt-3 grid max-w-xl gap-3">
              <label className="text-sm font-medium text-gray-700">
                Calendar ID
                <input
                  type="text"
                  value={calendarId}
                  onChange={(e) => setCalendarId(e.target.value)}
                  placeholder="something@group.calendar.google.com"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal focus:border-brand focus:outline-none"
                />
                <span className="mt-1 block text-xs font-normal text-gray-400">
                  In Google Calendar: Settings → your calendar → Integrate calendar → Calendar ID.
                </span>
              </label>
              <label className="text-sm font-medium text-gray-700">
                Time zone
                <input
                  type="text"
                  value={calendarTimeZone}
                  onChange={(e) => setCalendarTimeZone(e.target.value)}
                  placeholder="America/Los_Angeles"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal focus:border-brand focus:outline-none"
                />
              </label>
            </div>

            {calStatus?.serviceAccount && (
              <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
                <p className="text-xs font-medium text-gray-600">
                  Share your calendar with this address, with{' '}
                  <strong>Make changes and see all event details</strong>:
                </p>
                <p className="mt-1 select-all break-all font-mono text-xs text-gray-800">
                  {calStatus.serviceAccount}
                </p>
                {calStatus.access === 'ok' && (
                  <p className="mt-2 text-xs font-medium text-green-600">
                    {calStatus.role
                      ? '✓ Connected — the app can create events on this calendar.'
                      : '✓ Calendar found. Sync an order to confirm it can create events.'}
                  </p>
                )}
                {calStatus.access === 'readonly' && (
                  <p className="mt-2 text-xs font-medium text-red-600">{calStatus.reason}</p>
                )}
                {calStatus.access === 'error' && (
                  <p className="mt-2 text-xs font-medium text-red-600">{calStatus.reason}</p>
                )}
                {calStatus.access === 'unset' && (
                  <p className="mt-2 text-xs text-gray-400">
                    Add a Calendar ID above and Save to test the connection.
                  </p>
                )}
              </div>
            )}
          </LockedSection>

          <LockedSection id="tax" title="Sales tax rate" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              Auto-calculated on each order (e.g. 9.5 for North Hollywood). You can still override per order.
            </p>
            <div className="flex w-fit items-center rounded-lg border border-gray-300 px-3">
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="9.5"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-24 py-2 focus:outline-none"
              />
              <span className="text-gray-400">%</span>
            </div>
          </LockedSection>

          <LockedSection id="dl" title="Driver's license" {...biz}>
            <label className="mb-3 flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={requireDl}
                onChange={(e) => setRequireDl(e.target.checked)}
              />
              Require a driver&apos;s license photo before the customer can sign
            </label>
            <p className="text-sm text-gray-500">
              License photos are automatically deleted <strong>30 days after the event</strong>.
            </p>
          </LockedSection>

          <LockedSection id="review" title="Google review link" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              Paste your Google review URL (Business Profile → Ask for reviews). Powers the review button on the customer photo page.
            </p>
            <input
              type="url"
              placeholder="https://g.page/r/..."
              value={reviewUrl}
              onChange={(e) => setReviewUrl(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-brand focus:outline-none"
            />
          </LockedSection>
        </div>
      )}

      {/* Payments */}
      {activeTab === 'Payments' && (
        <LockedSection id="square" title="Square payments" {...biz}>
          <label className="mb-3 flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={squareAutoLinks}
              onChange={(e) => setSquareAutoLinks(e.target.checked)}
            />
            Auto-generate Square payment links (deposit &amp; balance)
          </label>
          <p className="text-sm text-gray-500">
            <strong>Off</strong> (manual): paste your own Square link and mark paid by hand.{' '}
            <strong>On</strong>: the order page gets &ldquo;Create deposit link&rdquo; / &ldquo;Collect&rdquo; buttons that build the link for you and mark it paid automatically. You can switch anytime.
          </p>
        </LockedSection>
      )}

      {/* Staff & Crew */}
      {activeTab === 'Staff & Crew' && (
        <div className="space-y-4">
          <LockedSection id="staff" title="Team members" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              Add crew so you can send job tickets and setup-photo links from a dropdown instead of typing each time.
            </p>
            <div className="space-y-2">
              {staff.map((s, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <input
                    placeholder="Name"
                    value={s.name}
                    onChange={(e) =>
                      setStaff(staff.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                    }
                    className="min-w-[110px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                  <input
                    type="email"
                    placeholder="email@example.com"
                    value={s.email}
                    onChange={(e) =>
                      setStaff(staff.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))
                    }
                    className="min-w-[160px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                  <input
                    type="tel"
                    placeholder="Phone (for texting)"
                    value={s.phone || ''}
                    onChange={(e) =>
                      setStaff(staff.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)))
                    }
                    className="min-w-[140px] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                  {editing === 'staff' && (
                    <button
                      type="button"
                      onClick={() => setStaff(staff.filter((_, j) => j !== i))}
                      className="px-2 text-gray-300 hover:text-red-500"
                      aria-label="Remove staff"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
              {staff.length === 0 && <p className="text-sm text-gray-400">No team members yet.</p>}
            </div>
            {editing === 'staff' && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setStaff([...staff, { name: '', email: '', phone: '' }])}
                  className="text-sm font-semibold text-brand hover:underline"
                >
                  + Add staff
                </button>
              </div>
            )}
          </LockedSection>

          <LockedSection id="producer" title="Producer email (content)" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              Where &ldquo;Send to producer&rdquo; emails go — setup photos + videos for social content editing.
            </p>
            <div className="space-y-2">
              {producerEmails.map((email, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) =>
                      setProducerEmails(producerEmails.map((x, j) => (j === i ? e.target.value : x)))
                    }
                    className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 focus:border-brand focus:outline-none"
                  />
                  {editing === 'producer' && (
                    <button
                      type="button"
                      onClick={() => setProducerEmails(producerEmails.filter((_, j) => j !== i))}
                      className="px-2 text-gray-300 hover:text-red-500"
                      aria-label="Remove producer"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
              {producerEmails.length === 0 && <p className="text-sm text-gray-400">No content producers yet.</p>}
            </div>
            {editing === 'producer' && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setProducerEmails([...producerEmails, ''])}
                  className="text-sm font-semibold text-brand hover:underline"
                >
                  + Add producer
                </button>
              </div>
            )}
          </LockedSection>
        </div>
      )}

      {/* Media & Consent */}
      {activeTab === 'Media & Consent' && (
        <div className="space-y-4">
          <LockedSection id="videoRelease" title="Video release text" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              The customer checks a box agreeing to this before recording a video testimonial for social use.
            </p>
            <MarkdownField value={videoRelease} onChange={setVideoRelease} rows={4} />
          </LockedSection>

          <LockedSection id="consent" title="Photo/video consent (signing)" {...biz}>
            <p className="mb-3 text-sm text-gray-500">
              Optional checkbox shown when the customer signs — permission to take setup photos &amp; a walkthrough video for social media. Doesn&apos;t block signing. Supports Markdown.
            </p>
            <MarkdownField value={consentText} onChange={setConsentText} rows={6} />
          </LockedSection>
        </div>
      )}

      {/* Waiver */}
      {activeTab === 'Waiver' && (
        <LockedSection
          id="waiver"
          title="Waiver text"
          aside={<span className="text-xs text-gray-400">version: {version || '—'}</span>}
          editing={editing}
          saving={saving}
          onEdit={setEditing}
          onSave={saveWaiverSection}
          onCancel={cancelEdit}
          saveLabel="Save waiver"
        >
          <p className="mb-3 text-sm text-gray-500">
            What customers read and agree to before signing. Editing bumps the version; previously signed orders keep the exact text they agreed to. The printed agreement keeps the terms and signature together: if a long order and the terms will not fit on one page, the terms and signature move to page 2 at full size. Open any order and press Print / PDF to see the pages.
          </p>
          {loading ? (
            <p className="text-gray-400">Loading…</p>
          ) : (
            <>
              <MarkdownField value={text} onChange={setText} rows={18} mono />
              {editing === 'waiver' && (
                <button
                  type="button"
                  onClick={() => setText(DEFAULT_WAIVER)}
                  className="mt-2 text-sm text-gray-400 hover:text-gray-600"
                >
                  Reset to default
                </button>
              )}
            </>
          )}
        </LockedSection>
      )}

      {/* Signing iPad — actions, not settings fields, so not behind Edit. */}
      {activeTab === 'Signing iPad' && <SigningIpadCard />}

      {/* Account — not locked: changing the password already demands the current one. */}
      {activeTab === 'Account' && (
        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="mb-1 font-semibold text-gray-800">Change password</h2>
          <p className="mb-3 text-sm text-gray-500">
            Update your sign-in password. You&apos;ll need your current password to confirm.
          </p>
          <div className="grid max-w-sm gap-2">
            <input
              type="password"
              autoComplete="current-password"
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current password"
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 6 characters)"
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Confirm new password"
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
          </div>
          <div className="mt-3">
            <button
              onClick={changePassword}
              disabled={pwSaving}
              className="rounded-lg bg-brand px-5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {pwSaving ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
