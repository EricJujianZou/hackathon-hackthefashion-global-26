import type { Metadata } from "next";
import Script from "next/script";
import { Hanken_Grotesk, Hubot_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

// Fonts from ARCH.md ## Stack. The frontend-builder owns this file after the scaffold.
const hubotSans = Hubot_Sans({
  variable: "--font-hubot-sans",
  subsets: ["latin"],
  axes: ["wdth"],
});

const hankenGrotesk = Hanken_Grotesk({
  variable: "--font-hanken-grotesk",
  subsets: ["latin"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

// Umami website for Try-On Preflight at analytics.ugmi.ca. The id is public and
// written literally so that tracking cannot drop out because an env var is unset.
const UMAMI_WEBSITE_ID = "153f0e9d-b28d-402d-af3c-05013ec0cbb7";

export const metadata: Metadata = {
  title: "Try-On Preflight",
  description:
    "Test Clothsy AI try-on on every product before shoppers see it: pick the right photo, run the try-ons, flag each result that changed the garment.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${hubotSans.variable} ${hankenGrotesk.variable} ${plexMono.variable}`}>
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
