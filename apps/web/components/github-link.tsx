"use client";

import type * as React from "react";
import { captureEvent } from "@/lib/analytics";
import { GITHUB_URL } from "@/lib/site";

/** Outbound link to the Chartpatch GitHub repository that records a cookieless location click. */
export function GitHubLink({
  location,
  children,
  onClick,
  ...props
}: Omit<React.ComponentProps<"a">, "href"> & { location: string }) {
  return (
    <a
      href={GITHUB_URL}
      onClick={(event) => {
        captureEvent("github_clicked", { location });
        onClick?.(event);
      }}
      {...props}
    >
      {children}
    </a>
  );
}
