"use client";

import { usePathname } from "next/navigation";
import * as React from "react";
import { capturePageview } from "@/lib/analytics";

/** Fires one strictly cookieless `$pageview` per App Router navigation (no-op without a key). */
export function AnalyticsTracker() {
  const pathname = usePathname();
  const lastTracked = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!pathname || pathname.startsWith("/preview") || pathname.startsWith("/bench")) return;
    if (lastTracked.current === pathname) return;
    lastTracked.current = pathname;
    capturePageview();
  }, [pathname]);

  return null;
}
