import type * as React from "react";
import { CodeBlock } from "@/components/code-block";
import type { InstallCopyTrack } from "@/components/copy-button";
import { Window } from "@/components/window";
import { cn } from "@/lib/utils";

/** A command and what it prints. Face characters (docs/brand.md) take the patch color. */
export function Terminal({
  command,
  output,
  className,
  trackInstallCopy,
}: {
  command: string;
  output: string;
  className?: string;
  trackInstallCopy?: InstallCopyTrack;
}) {
  return (
    <Window
      title="Terminal"
      copy={{
        text: command,
        label: "Copy command",
        ...(trackInstallCopy ? { trackInstallCopy } : {}),
      }}
      className={cn("dark", className)}
      style={{ "--card": "#0d0820", "--border": "#ffffff24" } as React.CSSProperties}
    >
      <CodeBlock
        aria-label="Terminal output after installing a block"
        className="flex-1 overflow-x-auto p-[var(--pad,1.5rem)] font-mono text-[length:var(--terminal-size,0.875rem)] leading-[var(--leading,1.5rem)] whitespace-pre-wrap"
      >
        <code>
          <span className="text-muted-foreground">$ {command}</span>
          {"\n\n"}
          {output.split(/([▃▅█◗●]+(?: ●)?)/).map((part, i) =>
            i % 2 ? (
              <span key={i} className="text-patch">
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </code>
      </CodeBlock>
    </Window>
  );
}
