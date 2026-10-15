import type { Metadata, Viewport } from "next";
import { Geist_Mono, Newsreader, Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "Bibliotheca 3D • Open Library Archival Collection in Real-Time 3D",
  description: "Curated physical bindings, embossed spines, and archival chapter previews from the Open Library global repository in real-time WebGL 3D.",
};

export const viewport: Viewport = {
  themeColor: "#14110c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${fraunces.variable} ${newsreader.variable} ${geistMono.variable} h-full antialiased scroll-smooth`}
    >
      <body className="min-h-full flex flex-col bg-[#100d09] text-neutral-200 font-sans">
        {/* Warm the cover-image CDNs before the catalog renders. */}
        <link rel="preconnect" href="https://covers.openlibrary.org" />
        <link rel="preconnect" href="https://www.gutenberg.org" />
        <link rel="dns-prefetch" href="https://covers.openlibrary.org" />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-amber-400 focus:text-neutral-950 focus:font-bold focus:rounded-lg focus:shadow-xl focus:outline-none"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}

