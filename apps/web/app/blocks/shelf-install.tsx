"use client";

import { Star } from "lucide-react";
import * as React from "react";
import { InstallTabs } from "@/components/install-tabs";
import { GITHUB_URL } from "@/lib/site";

/**
 * Wraps the canonical InstallTabs with a subtle post-copy GitHub star micro-link.
 */
export function ShelfInstall({ item }: { item: string }) {
  const [copiedRecently, setCopiedRecently] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onClick = (event: MouseEvent) => {
      const button = (event.target as HTMLElement | null)?.closest("button");
      if (!button) return;
      const text = (button.textContent ?? "").trim();
      if (/^Copy\b/i.test(text) || /^Copied$/i.test(text)) {
        setCopiedRecently(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopiedRecently(false), 6000);
      }
    };
    el.addEventListener("click", onClick);
    return () => {
      el.removeEventListener("click", onClick);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div ref={containerRef} className="flex min-w-0 flex-col gap-2">
      <InstallTabs item={item} surface="blocks" />
      {copiedRecently ? (
        <p
          role="status"
          aria-live="polite"
          data-testid={`star-nudge-${item}`}
          className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted-foreground"
        >
          <span>Copied to clipboard.</span>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:no-underline"
          >
            <Star className="size-3.5" aria-hidden="true" />
            <span>Star on GitHub</span>
          </a>
        </p>
      ) : null}
    </div>
  );
}
