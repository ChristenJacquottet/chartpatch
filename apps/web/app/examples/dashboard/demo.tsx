"use client";

import * as React from "react";
import { AnalyticsOverview } from "@/components/chartpatch/analytics-overview/analytics-overview";
import { SUPPORT_PANELS } from "@/lib/support-panels";
import { type DemoPersona, findDemoPersona, PersonaSwitch } from "./persona";

const REGIONS = ["East", "West", "Central"];

export function AnalyticsOverviewDemo() {
  const [persona, setPersona] = React.useState<DemoPersona["id"] | null>(null);
  const [switching, setSwitching] = React.useState(false);
  const [switchError, setSwitchError] = React.useState<string | null>(null);
  const [sessionGeneration, setSessionGeneration] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    fetch("/api/chartpatch/capabilities", { signal: controller.signal })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`Capabilities failed (${r.status})`)),
      )
      .then((c: { persona?: string }) => {
        setPersona(findDemoPersona(c.persona).id);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setPersona("analyst-all");
        setSwitchError(error instanceof Error ? error.message : "Could not read session.");
      });
    return () => controller.abort();
  }, []);

  const handleSelectPersona = React.useCallback(async (nextPersona: DemoPersona["id"]) => {
    setSwitchError(null);
    // Clear existing rows to skeletons immediately before mutating the session cookie.
    setSwitching(true);
    try {
      const response = await fetch("/api/chartpatch/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ persona: nextPersona }),
      });
      if (!response.ok) {
        throw new Error(`Could not switch viewer (${response.status}).`);
      }
      setPersona(nextPersona);
      setSessionGeneration((n) => n + 1);
    } catch (error: unknown) {
      setSwitchError(error instanceof Error ? error.message : "Could not switch viewer.");
    } finally {
      setSwitching(false);
    }
  }, []);

  const active = findDemoPersona(persona);
  const scopeKey = `${persona ?? "pending"}:${sessionGeneration}`;

  return (
    <div className="flex flex-col gap-3">
      {switchError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive"
        >
          {switchError}
        </p>
      ) : null}
      <AnalyticsOverview
        title="Support operations overview"
        hideTitle
        panels={SUPPORT_PANELS}
        regions={REGIONS}
        scopeKey={scopeKey}
        suspended={persona === null || switching}
        toolbarStart={
          <PersonaSwitch current={persona} switching={switching} onSelect={handleSelectPersona} />
        }
        notice={persona && !switching ? active.scopeNotice : null}
      />
    </div>
  );
}
