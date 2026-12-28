"use client";

import { Info } from "lucide-react";
import * as React from "react";
import { BrandIcon } from "@/components/brand/art";
import { Live } from "@/components/brand/live";
import type { IconName, Mood } from "@/lib/brand/art";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: React.ReactNode;
  icon?: IconName;
  /** Show the mascot instead of an icon. */
  mood?: Mood;
  /** Match the width of the page body below. */
  width?: "max-w-7xl" | "max-w-5xl" | "max-w-3xl";
  /** "default" keeps the tall lilac band; "compact" renders a single 56px row. */
  variant?: "default" | "compact";
  /** Optional right-aligned actions slot. */
  actions?: React.ReactNode;
  above?: React.ReactNode;
  children?: React.ReactNode;
}

/** The lilac band that opens every page past the home page: an icon or the mascot, then the title. */
export function PageHeader({
  title,
  icon,
  mood,
  width = "max-w-7xl",
  variant = "default",
  actions,
  above,
  children,
}: PageHeaderProps) {
  const [infoOpen, setInfoOpen] = React.useState(false);
  const infoId = React.useId();
  const compactRef = React.useRef<HTMLDivElement>(null);
  const infoButtonRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!infoOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setInfoOpen(false);
      infoButtonRef.current?.focus();
    };
    const onOutside = (event: Event) => {
      if (!compactRef.current?.contains(event.target as Node)) setInfoOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
    };
  }, [infoOpen]);

  if (variant === "compact") {
    return (
      <div
        ref={compactRef}
        data-page-header="compact"
        className="relative h-14 border-b border-on-ground/10 bg-ground text-on-ground"
      >
        <div className={cn("mx-auto flex h-full items-center gap-2 px-4 sm:gap-3", width)}>
          {icon ? (
            <BrandIcon name={icon} className="size-6 shrink-0 [--art-paper:var(--ground)]" />
          ) : null}
          {mood ? <Live mood={mood} watch idle cues className="size-8 shrink-0" /> : null}
          <h1 className="min-w-0 truncate font-display text-xl leading-none md:shrink-0">
            {title}
          </h1>
          {children ? (
            <>
              <div className="hidden min-w-0 flex-1 truncate text-sm text-on-ground/80 md:block">
                {children}
              </div>
              <button
                ref={infoButtonRef}
                type="button"
                aria-expanded={infoOpen}
                aria-controls={infoId}
                aria-label="About this page"
                onClick={() => setInfoOpen((prev) => !prev)}
                className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-on-ground/80 transition-colors hover:bg-on-ground/10 hover:text-on-ground aria-expanded:bg-on-ground/10 aria-expanded:text-on-ground md:hidden"
              >
                <Info className="size-4" aria-hidden="true" />
              </button>
              <div
                id={infoId}
                hidden={!infoOpen}
                className={cn(
                  "absolute inset-x-4 top-full z-20 mt-1.5 rounded-xl border bg-popover p-3 text-sm text-popover-foreground shadow-lg md:hidden",
                  infoOpen &&
                    "animate-in fade-in-0 zoom-in-98 duration-120 motion-reduce:animate-none",
                )}
              >
                {children}
              </div>
            </>
          ) : null}
          {actions ? (
            <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-clip bg-ground text-on-ground">
      <div className={cn("relative mx-auto flex flex-col gap-3 px-4 pt-8 pb-10 sm:pt-12", width)}>
        {above ? <div className="text-sm">{above}</div> : null}
        <div className="flex items-center gap-4">
          {icon ? (
            <BrandIcon name={icon} className="size-12 sm:size-14 [--art-paper:var(--ground)]" />
          ) : null}
          {mood ? (
            <Live
              mood={mood}
              watch
              idle
              cues
              className="-mb-10 size-24 shrink-0 self-end sm:size-32"
            />
          ) : null}
          <h1 className="min-w-0 font-display text-4xl text-balance sm:text-5xl">{title}</h1>
          {actions ? <div className="ml-auto shrink-0">{actions}</div> : null}
        </div>
        {children ? <div className="max-w-2xl text-pretty">{children}</div> : null}
      </div>
    </div>
  );
}
