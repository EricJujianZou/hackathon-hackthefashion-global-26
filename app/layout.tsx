import type { Metadata, Viewport } from "next";
import "./globals.css";

// Fonts from DESIGN.md ## Tokens are declared with @font-face in globals.css
// and served from public/fonts. next/font/google renames each family to a
// hashed name, which the style check reads as a font that is not in DESIGN.md.

// Umami website for Try-On Preflight at analytics.ugmi.ca. The id is public and
// written literally so that tracking cannot drop out because an env var is unset.
const UMAMI_WEBSITE_ID = "153f0e9d-b28d-402d-af3c-05013ec0cbb7";

export const metadata: Metadata = {
  title: "Try-On Preflight",
  description:
    "Test Clothsy AI try-on on every product before shoppers see it, and flag each result that changed the garment.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Light is the default even when the OS prefers dark (DESIGN.md checklist 19).
// This runs before paint so a saved dark choice does not flash light first.
const THEME_SCRIPT =
  "try{if(localStorage.getItem('pf-theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}";

const PRELOAD_FONTS = [
  "/fonts/hubot-sans-latin-wdth-normal.woff2",
  "/fonts/hanken-grotesk-latin-wght-normal.woff2",
  "/fonts/ibm-plex-mono-latin-400-normal.woff2",
];

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {PRELOAD_FONTS.map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="" />
        ))}
        {/* A plain tag, not next/script, so the server HTML carries it.
            data-exclude-search keeps the ?owner= token out of Umami. */}
        <script
          defer
          src="https://analytics.ugmi.ca/script.js"
          data-website-id={UMAMI_WEBSITE_ID}
          data-exclude-search="true"
        />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
