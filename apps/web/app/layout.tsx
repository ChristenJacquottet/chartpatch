import { GeistMono } from "geist/font/mono";
import type { Metadata } from "next";
import "./globals.css";
import { AnalyticsTracker } from "@/components/analytics-tracker";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { SITE_DESCRIPTION } from "@/lib/site";
import { siteUrl } from "@/lib/site-url";
import { brandFonts } from "./fonts";

export const metadata: Metadata = {
  title: "Chartpatch",
  description: SITE_DESCRIPTION,
  metadataBase: new URL(siteUrl() ?? "http://localhost:3000"),
  openGraph: { images: [{ url: "/og/home.png", width: 1280, height: 640 }] },
};

const themeScript = `try{var t=localStorage.getItem("theme");var d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;var q=new URLSearchParams(location.search).get("theme");if(q)d=q==="dark";document.documentElement.classList.toggle("dark",d);document.documentElement.style.colorScheme=d?"dark":"light"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${brandFonts} ${GeistMono.variable}`}>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static, first-party theme bootstrap */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-dvh flex-col min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-background focus:text-foreground focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <SiteHeader />
        <div id="main">{children}</div>
        <SiteFooter />
        <AnalyticsTracker />
      </body>
    </html>
  );
}
