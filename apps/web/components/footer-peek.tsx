"use client";

import { usePathname } from "next/navigation";
import { Live } from "@/components/brand/live";

/** Patch peeking over the bottom of the home page. Other pages keep a plain footer. */
export function FooterPeek() {
  if (usePathname() !== "/") return null;
  return (
    <Live
      data-peek
      figure="peek"
      enter="rise"
      watch
      idle
      cues
      className="brand-reversed mx-auto block h-auto w-[min(88vw,30rem)] shrink-0 self-end lg:mx-0 lg:w-[min(38vw,32rem)]"
    />
  );
}
