import type { Metadata } from 'next'

// The signing iPad installs as its OWN app. The site manifest (app/site.webmanifest)
// starts and is scoped at /admin, so a Home Screen icon added from /kiosk would
// open the staff sign-in — the med spa kiosk hit exactly this. This manifest
// starts at /kiosk with its own id. Scope is "/" because the kiosk opens
// /order/<id>?kiosk=1, which has to stay inside the app, not open a browser bar.
export const metadata: Metadata = {
  title: 'Signing iPad',
  manifest: '/kiosk.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Sign' },
}

export default function KioskLayout({ children }: { children: React.ReactNode }) {
  return children
}
