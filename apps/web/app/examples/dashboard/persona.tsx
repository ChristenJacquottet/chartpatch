"use client";

import * as React from "react";

const PERSONAS = [
  { id: "analyst-all", label: "All-regions analyst (tenant A)" },
  { id: "analyst-east", label: "East analyst (tenant A)" },
  { id: "analyst-b", label: "Analyst (tenant B)" },
];

/**
 * Demo-only persona switch: the server resolves the persona from an HttpOnly signed cookie and
 * authorizes every query for it. The browser never sends a user or tenant with a query.
 */
export function PersonaSwitch() {
  const [current, setCurrent] = React.useState<string | null>(null);
  React.useEffect(() => {
    fetch("/api/chartpatch/capabilities")
      .then((r) => r.json())
      .then((c: { persona?: string }) => setCurrent(c.persona ?? null))
      .catch(() => setCurrent(null));
  }, []);
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Signed in as (demo)</span>
      <select
        className="h-9 rounded-md border bg-background px-2"
        value={current ?? ""}
        disabled={current === null}
        onChange={async (e) => {
          await fetch("/api/chartpatch/session", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ persona: e.target.value }),
          });
          window.location.reload();
        }}
      >
        {PERSONAS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}
