import type * as React from "react";
import type { Logo as LogoArt } from "@/lib/logos";

/** Another project's logo. Decorative: the link or text around it carries the name. */
export function Logo({
  art,
  ...props
}: { art: LogoArt } & Omit<React.ComponentProps<"svg">, "viewBox" | "children">) {
  return (
    <svg viewBox={art.viewBox} fill="currentColor" aria-hidden="true" focusable="false" {...props}>
      <path d={art.d} fillRule="evenodd" />
      {art.lines ? (
        <path d={art.lines.d} fill="none" stroke="currentColor" strokeWidth={art.lines.width} />
      ) : null}
    </svg>
  );
}
