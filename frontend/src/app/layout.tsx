import { NAME, SITE } from "@/lib/name";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

/** B612, drawn for Airbus cockpit displays. SIL Open Font License. Bundled, so a build never waits on a font host. */
const cockpit = localFont({
  variable: "--face",
  src: [{ path: "../fonts/b612-400.woff2", weight: "400" }, { path: "../fonts/b612-700.woff2", weight: "700" }],
});

/** Special Gothic Expanded One, like the name along a hull. For headlines and the name only. SIL Open Font License. */
const hull = localFont({ variable: "--hull", src: "../fonts/special-gothic-expanded.woff2", weight: "400" });

const TITLE = `${NAME}: if a chokepoint closes, what does it cost?`;
const ABOUT = "Close a shipping chokepoint and see what it costs in miles, days, fuel and CO2. Simulated ships, fitted to real counts and tested against the Red Sea and Hormuz.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: ABOUT,
  authors: [{ name: "Mohak Mandwani", url: "https://mohak.codes" }],
  openGraph: { type: "website", siteName: NAME, title: TITLE, description: ABOUT, url: "/" },
  twitter: { card: "summary_large_image" },
};

/**
 * Decided before the first paint. A shared link goes straight to the map, so the landing page is hidden. Otherwise the
 * landing page starts dark for its opening, unless the visitor prefers less motion or is coming back from another page
 * here. If the globe never arrives, the lights come on without it.
 */
const START = `(function(){
if(location.pathname!=="/")return;
var d=document.documentElement.dataset,n=performance.getEntriesByType("navigation")[0],t=n?n.type:"navigate";
if(location.search){d.direct="";return}
if(matchMedia("(prefers-reduced-motion: reduce)").matches||t==="back_forward"||t!=="reload"&&document.referrer.indexOf(location.origin+"/")===0)return;
d.boot="wait";
setTimeout(function(){delete d.boot},9000);
})()`;

/** One anonymous "someone was here" per visit on the public address, without cookies. Shown in the owner's dashboard. */
const VISIT = `if(["${new URL(SITE).hostname}","notfornavigation.mohak.codes"].includes(location.hostname)&&!navigator.webdriver&&navigator.sendBeacon)navigator.sendBeacon("https://mohak.goatcounter.com/count?"+new URLSearchParams({p:"visit navigation",t:"visit navigation",e:"true",r:document.referrer,s:[screen.width,screen.height,devicePixelRatio||1].join(",")}))`;

export const viewport: Viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${cockpit.variable} ${hull.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: START }} /></head>
      <body>
        {children}
        <script dangerouslySetInnerHTML={{ __html: VISIT }} />
      </body>
    </html>
  );
}
