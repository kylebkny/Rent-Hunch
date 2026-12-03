import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Instrument_Serif, IBM_Plex_Mono } from "next/font/google";
import { SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/brand";
import "./globals.css";

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#f3f1ec",
};

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin"],
});

// Headings only.
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const title = `${SITE_NAME} — Guess the NYC rent`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title,
  description: `A daily rent-price-guessing game. ${SITE_TAGLINE} New NYC rental every day.`,
  openGraph: {
    title,
    description: `A daily rent-price-guessing game. ${SITE_TAGLINE}`,
    url: SITE_URL,
    siteName: SITE_NAME,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description: `A daily rent-price-guessing game. ${SITE_TAGLINE}`,
  },
  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: "default",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${instrumentSans.variable} ${instrumentSerif.variable} ${plexMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-pub-bg text-pub-ink">
        {children}
      </body>
    </html>
  );
}
