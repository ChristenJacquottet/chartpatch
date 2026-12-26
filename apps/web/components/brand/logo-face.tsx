"use client";

import { usePathname } from "next/navigation";
import * as React from "react";
import { Live, type Stage } from "@/components/brand/live";
import { dealer, FACE_FIDGETS } from "@/lib/brand/acts";

/**
 * The logo, alive. Point at it (or at whatever it sits in, marked `data-fidget`) and it does
 * something, never the same thing twice in a row. Press it and it jumps. A new page, a new count.
 */
export function LogoFace({ className }: { className?: string }) {
  const stage = React.useRef<Stage>(null);
  const spot = React.useRef<HTMLSpanElement>(null);

  React.useEffect(() => {
    const target = spot.current!.closest("[data-fidget]") ?? spot.current!;
    const next = dealer(FACE_FIDGETS);
    const onEnter = (event: Event) => {
      const act = (event as PointerEvent).pointerType === "touch" ? undefined : next();
      if (act) stage.current?.play(act);
    };
    const onPress = () => stage.current?.play("hooray");
    target.addEventListener("pointerenter", onEnter);
    target.addEventListener("click", onPress);
    return () => {
      target.removeEventListener("pointerenter", onEnter);
      target.removeEventListener("click", onPress);
    };
  }, []);

  const pathname = usePathname();
  const page = React.useRef(pathname);
  React.useEffect(() => {
    if (page.current === pathname) return;
    page.current = pathname;
    stage.current?.play("recount");
  }, [pathname]);

  return (
    <span ref={spot} className="contents">
      <Live figure="face" stage={stage} watch idle cues className={className} />
    </span>
  );
}
