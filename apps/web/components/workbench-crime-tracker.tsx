"use client";

import * as React from "react";
import { CHART_CRIMES } from "@/components/chartpatch/analytics-workbench/workbench-crimes";
import { captureEvent } from "@/lib/analytics";

/**
 * Observes interactive Chart Crime button clicks inside AnalyticsWorkbench without touching the
 * copy-and-own registry block. Emits only the static `crimeId` (never dataset rows or prompts).
 */
export function WorkbenchCrimeTracker({ children }: { children: React.ReactNode }) {
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest("button");
      if (!button) return;
      const fieldset = button.closest(
        '[data-testid="chart-crimes-sandbox"] fieldset[aria-label="Chart crimes"]',
      );
      if (!fieldset) return;
      const buttons = Array.from(fieldset.querySelectorAll("button"));
      const index = buttons.indexOf(button);
      const crime = CHART_CRIMES[index];
      if (!crime || !button.textContent?.includes(crime.label)) return;
      captureEvent("workbench_crime_triggered", { crimeId: crime.id });
    };

    container.addEventListener("click", handleClick);
    return () => container.removeEventListener("click", handleClick);
  }, []);

  return (
    <div ref={containerRef} className="min-w-0">
      {children}
    </div>
  );
}
