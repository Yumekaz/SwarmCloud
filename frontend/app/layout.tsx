import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Arrival } from "./arrival";
import "./globals.css";

const display = localFont({
  src: "../../node_modules/@fontsource-variable/cormorant-garamond/files/cormorant-garamond-latin-wght-normal.woff2",
  variable: "--font-display",
  weight: "300 700",
  adjustFontFallback: "Times New Roman",
});
const sans = localFont({
  src: "../../node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2",
  variable: "--font-sans",
  weight: "100 1000",
});
const serif = localFont({
  src: [
    { path: "../../node_modules/@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-standard-normal.woff2", weight: "400 900" },
    { path: "../../node_modules/@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-standard-italic.woff2", weight: "400 900", style: "italic" },
  ],
  variable: "--font-serif",
  preload: false,
  adjustFontFallback: "Times New Roman",
});
export const metadata: Metadata = {
  title: "SwarmCloud — Compute without boundaries",
  description: "Turn idle devices into collective computing power.",
  icons: { icon: "/swarm-mark.svg" },
};

export const viewport: Viewport = {
  themeColor: "#06090b",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `
          try {
            if (localStorage.getItem("swarmcloud-theme") === "light") {
              document.documentElement.dataset.theme = "light";
            }
          } catch {}
        ` }} />
      </head>
      {/* Browser add-ons can attach bookkeeping attributes to body before React starts. */}
      <body suppressHydrationWarning><Arrival>{children}</Arrival></body>
    </html>
  );
}
