import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bodoni-moda/standard.css";
import "@fontsource-variable/bodoni-moda/standard-italic.css";
import "@fontsource-variable/cormorant-garamond";
import "@fontsource-variable/dm-sans";
import "./globals.css";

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
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `
          try {
            if (localStorage.getItem("swarmcloud-theme") === "light") {
              document.documentElement.dataset.theme = "light";
            }
          } catch {}
        ` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
