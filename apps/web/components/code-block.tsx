import type * as React from "react";

/** A scrollable code block. It is focusable so keyboard users can scroll it (axe: scrollable-region-focusable). */
export function CodeBlock(props: React.ComponentProps<"pre">) {
  // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be keyboard reachable
  return <pre tabIndex={0} {...props} />;
}
