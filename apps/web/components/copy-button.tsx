"use client";

import { Check, Copy } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { cue } from "@/lib/brand/cue";

export function CopyButton({
  text,
  label,
  compact = false,
}: {
  text: string | (() => string);
  label: string;
  /** Icon only; the label stays available to assistive technology. */
  compact?: boolean;
}) {
  const [copied, setCopied] = React.useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
          setCopied(true);
          cue("wink");
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span className={compact ? "sr-only" : undefined}>{copied ? "Copied" : label}</span>
    </Button>
  );
}
