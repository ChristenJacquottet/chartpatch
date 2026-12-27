"use client";

import { Check, Copy } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { captureEvent } from "@/lib/analytics";
import { cue } from "@/lib/brand/cue";

export interface InstallCopyTrack {
  item: string;
  surface: string;
}

export function CopyButton({
  text,
  label,
  compact = false,
  trackInstallCopy,
}: {
  text: string | (() => string);
  label: string;
  /** Icon only; the label stays available to assistive technology. */
  compact?: boolean;
  /** Optional cookieless install-copy analytics metadata (serializable from RSC). */
  trackInstallCopy?: InstallCopyTrack;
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
          if (trackInstallCopy) {
            captureEvent("install_command_copied", trackInstallCopy);
          }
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
