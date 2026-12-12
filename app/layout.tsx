import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Hanken_Grotesk, Hubot_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

// Fonts from DESIGN.md ## Tokens. Hubot Sans loads with its width axis so the
// display title can use "wdth" 112 and the wordmark "wdth" 125.
const hubotSans = Hubot_Sans({
  variable: "--font-display",
  subsets: ["latin"],
  axes: ["wdth"],
});

const hankenGrotesk = Hanken_Grotesk({
  variable: "--font-body",
  subsets: ["latin"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${hubotSans.variable} ${hankenGrotesk.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {children}
        {/* data-exclude-search keeps the ?owner= token out of Umami. */}
        <Script
          src="https://analytics.ugmi.ca/script.js"
          data-website-id={UMAMI_WEBSITE_ID}
          data-exclude-search="true"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
