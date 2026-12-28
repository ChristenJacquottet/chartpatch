"use client";

import { Check, ChevronDown, ShieldCheck } from "lucide-react";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface DemoPersona {
  id: "analyst-all" | "analyst-east" | "analyst-b";
  name: string;
  tenant: string;
  accessLabel: string;
  scopeNotice: string | null;
}

export const DEMO_PERSONAS: readonly DemoPersona[] = [
  {
    id: "analyst-all",
    name: "Maya",
    tenant: "Acme Support",
    accessLabel: "All regions",
    scopeNotice: null,
  },
  {
    id: "analyst-east",
    name: "Sam",
    tenant: "Acme Support",
    accessLabel: "East only",
    scopeNotice: "Filtered by the server to East",
  },
  {
    id: "analyst-b",
    name: "Jordan",
    tenant: "Northwind (Tenant B)",
    accessLabel: "No access",
    scopeNotice: "Access denied by the server for Tenant B",
  },
] as const;

export function findDemoPersona(id: string | null | undefined): DemoPersona {
  return DEMO_PERSONAS.find((p) => p.id === id) ?? DEMO_PERSONAS[0]!;
}

export interface PersonaSwitchProps {
  current: DemoPersona["id"] | null;
  switching: boolean;
  onSelect: (persona: DemoPersona["id"]) => void;
}

/**
 * In-place viewer pill menu for `/examples/dashboard`. Selecting a viewer posts to
 * `/api/chartpatch/session` (setting an HttpOnly signed cookie) and lets the parent clear
 * prior rows and refetch authorized data without reloading the document.
 */
export function PersonaSwitch({ current, switching, onSelect }: PersonaSwitchProps) {
  const [open, setOpen] = React.useState(false);
  const menuId = React.useId();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const itemRefs = React.useRef<(HTMLButtonElement | null)[]>([]);

  const active = findDemoPersona(current);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const openAndFocus = (index?: number) => {
    setOpen(true);
    const target =
      index ??
      Math.max(
        0,
        DEMO_PERSONAS.findIndex((p) => p.id === active.id),
      );
    requestAnimationFrame(() => itemRefs.current[target]?.focus());
  };

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        data-testid="persona-trigger"
        disabled={current === null || switching}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => (open ? setOpen(false) : openAndFocus())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            openAndFocus(e.key === "ArrowUp" ? DEMO_PERSONAS.length - 1 : 0);
          }
        }}
        className={cn(
          "inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-2 rounded-full border bg-card px-3 py-1 text-sm text-foreground shadow-2xs transition-colors",
          "hover:bg-accent/60 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
        )}
      >
        <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="text-muted-foreground">Viewing as</span>
        <span className="font-medium text-foreground">{active.name}</span>
        <span aria-hidden="true" className="hidden text-muted-foreground sm:inline">
          ·
        </span>
        <Badge
          variant={active.id === "analyst-b" ? "outline" : "secondary"}
          className={cn(
            "text-[11px] font-medium",
            active.id === "analyst-b" && "border-destructive/50 text-destructive",
          )}
        >
          {active.accessLabel}
        </Badge>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Switch viewer"
          className={cn(
            "absolute left-0 top-full z-30 mt-1.5 w-72 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg",
            "animate-in fade-in-0 zoom-in-98 duration-120 motion-reduce:animate-none",
          )}
        >
          {DEMO_PERSONAS.map((persona, index) => {
            const selected = persona.id === active.id;
            return (
              <button
                key={persona.id}
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                data-persona-id={persona.id}
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                  if (persona.id !== current) onSelect(persona.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    itemRefs.current[(index + 1) % DEMO_PERSONAS.length]?.focus();
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    itemRefs.current[
                      (index - 1 + DEMO_PERSONAS.length) % DEMO_PERSONAS.length
                    ]?.focus();
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    itemRefs.current[0]?.focus();
                  } else if (e.key === "End") {
                    e.preventDefault();
                    itemRefs.current[DEMO_PERSONAS.length - 1]?.focus();
                  }
                }}
                className={cn(
                  "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                  "hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
                  selected && "bg-accent/60",
                )}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <span>{persona.name}</span>
                    <Badge
                      variant={persona.id === "analyst-b" ? "outline" : "secondary"}
                      className={cn(
                        "text-[10px]",
                        persona.id === "analyst-b" && "border-destructive/50 text-destructive",
                      )}
                    >
                      {persona.accessLabel}
                    </Badge>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{persona.tenant}</span>
                </span>
                <Check
                  aria-hidden="true"
                  className={cn("size-4 shrink-0 text-foreground", !selected && "opacity-0")}
                />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
