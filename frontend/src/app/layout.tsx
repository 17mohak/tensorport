import { NAME } from "@/lib/name";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

/** B612, drawn for Airbus cockpit displays. SIL Open Font License. Bundled, so a build never waits on a font host. */
const cockpit = localFont({
  variable: "--face",
  src: [{ path: "../fonts/b612-400.woff2", weight: "400" }, { path: "../fonts/b612-700.woff2", weight: "700" }],
});

export const metadata: Metadata = {
  title: `${NAME}: if a chokepoint closes, what does it cost?`,
  description: "Close a shipping chokepoint and see what it costs in miles, days, fuel and CO2. A simulation fitted to real traffic and tested against the Red Sea and Hormuz.",
};

/** A shared link goes straight to the map, so the landing page is hidden before the first paint. */
const DIRECT = `if(location.pathname==="/"&&location.search)document.documentElement.dataset.direct=""`;

export const viewport: Viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cockpit.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: DIRECT }} /></head>
      <body>{children}</body>
    </html>
  );
}
