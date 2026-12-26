import type * as React from "react";
import { FACE, ICONS, type IconName, type Paint, type Shape, WORDMARK } from "@/lib/brand/art";
import { cn } from "@/lib/utils";

/** Paint names to the CSS variables in app/brand.css. Ink follows the surrounding text color. */
const PAINT: Record<Paint, string> = {
  ink: "currentColor",
  patch: "var(--patch)",
  paper: "var(--art-paper, var(--background))",
  body: "var(--mascot)",
  line: "var(--mascot-line)",
  eye: "#fff",
  pupil: "var(--on-patch)",
  mouth: "var(--mascot-mouth)",
};

type SvgProps = Omit<React.ComponentProps<"svg">, "viewBox" | "children">;

export function Shapes({ shapes }: { shapes: readonly Shape[] }) {
  return shapes.map((s, i) => (
    <path
      key={i}
      {...(s.fill === "patch" || s.stroke === "patch" ? { "data-lime": "" } : {})}
      d={s.d}
      fill={s.fill ? PAINT[s.fill] : "none"}
      {...(s.stroke
        ? {
            stroke: PAINT[s.stroke],
            strokeWidth: s.width,
            strokeLinejoin: "round" as const,
            strokeLinecap: s.dash || s.flat ? ("butt" as const) : ("round" as const),
          }
        : {})}
      {...(s.dash ? { strokeDasharray: s.dash } : {})}
      {...(s.outline ? { paintOrder: "stroke" } : {})}
    />
  ));
}

/** Decorative by default; the text beside it carries the meaning. */
function Art({ viewBox, shapes, ...props }: SvgProps & { viewBox: string; shapes: Shape[] }) {
  return (
    <svg viewBox={viewBox} aria-hidden="true" focusable="false" {...props}>
      <Shapes shapes={shapes} />
    </svg>
  );
}

export function Face({ className, ...props }: SvgProps) {
  return <Art viewBox="0 0 96 96" shapes={FACE} className={cn("size-9", className)} {...props} />;
}

export function Wordmark({ className, ...props }: SvgProps) {
  return (
    <Art viewBox="0 0 640 106" shapes={WORDMARK} className={cn("h-5", className)} {...props} />
  );
}

export function BrandIcon({ name, className, ...props }: SvgProps & { name: IconName }) {
  return (
    <Art
      viewBox="0 0 48 48"
      shapes={ICONS[name]}
      className={cn("brand-icon size-5 shrink-0", className)}
      {...props}
    />
  );
}
