import { NextResponse } from "next/server";

// The admin app's web manifest, white-labeled per business (the name tracks
// NEXT_PUBLIC_BUSINESS_NAME). The installed app is the ADMIN panel, so it
// launches at and is scoped to /admin.
//
// Served as an ordinary route, linked from the root layout's metadata, rather
// than as app/manifest.ts. Next gives that special file priority over any
// page's own manifest setting, which silently overrode the signing iPad's
// /kiosk manifest — so a Home Screen icon added from /kiosk would have opened
// the staff sign-in (the bug the med spa kiosk hit too).
export const dynamic = "force-static";
function manifest() {
  const name = process.env.NEXT_PUBLIC_BUSINESS_NAME || "Party Rentals";
  return {
    name,
    short_name: name.length <= 12 ? name : "Rentals",
    description: "Rental orders & e-signature",
    id: "/admin",
    start_url: "/admin",
    scope: "/admin",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#7c2d91",
    icons: [
      { src: "/icon.svg", type: "image/svg+xml", sizes: "any", purpose: "any" },
      { src: "/icon-192.png", type: "image/png", sizes: "192x192", purpose: "any" },
      { src: "/icon-512.png", type: "image/png", sizes: "512x512", purpose: "any" },
      { src: "/icon-maskable-512.png", type: "image/png", sizes: "512x512", purpose: "maskable" },
    ],
  };
}

export function GET() {
  return NextResponse.json(manifest(), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
