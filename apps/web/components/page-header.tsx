import type * as React from "react";
import { BrandIcon } from "@/components/brand/art";
import { Live } from "@/components/brand/live";
import type { IconName, Mood } from "@/lib/brand/art";
import { cn } from "@/lib/utils";

/** The lilac band that opens every page past the home page: an icon or the mascot, then the title. */
export function PageHeader({
  title,
  icon,
  mood,
  width = "max-w-7xl",
  above,
  children,
}: {
  title: React.ReactNode;
  icon?: IconName;
  /** Show the mascot instead of an icon. */
  mood?: Mood;
  /** Match the width of the page body below. */
  width?: "max-w-7xl" | "max-w-5xl" | "max-w-3xl";
  above?: React.ReactNode;
  children?: React.ReactNode;
}) {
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
        </div>
        {children ? <div className="max-w-2xl text-pretty">{children}</div> : null}
      </div>
    </div>
  );
}
