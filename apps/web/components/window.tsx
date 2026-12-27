import type * as React from "react";
import { CopyButton, type InstallCopyTrack } from "@/components/copy-button";
import { cn } from "@/lib/utils";

/**
 * The frame around a terminal or a code file: three dots (the third wears the patch color), what
 * it is, and one copy button in the top right corner. Colors come from the card tokens in scope.
 */
export function Window({
  title,
  copy,
  className,
  children,
  ...props
}: {
  /** The program or file on show, for example "Terminal" or "app/api/chat/route.ts". */
  title: string;
  copy: { text: string; label: string; trackInstallCopy?: InstallCopyTrack };
} & Omit<React.ComponentProps<"div">, "title">) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col overflow-clip rounded-2xl border bg-card text-card-foreground",
        className,
      )}
      {...props}
    >
      <div className="flex h-12 shrink-0 items-center gap-3 border-b bg-foreground/5 pr-1.5 pl-4">
        <span aria-hidden="true" className="flex gap-1.5">
          <i className="size-3 rounded-full bg-foreground/25" />
          <i className="size-3 rounded-full bg-foreground/25" />
          <i className="size-3 rounded-full bg-patch ring-1 ring-foreground/40" />
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-sm text-muted-foreground">
          {title}
        </span>
        <CopyButton
          text={copy.text}
          label={copy.label}
          {...(copy.trackInstallCopy ? { trackInstallCopy: copy.trackInstallCopy } : {})}
        />
      </div>
      {children}
    </div>
  );
}
