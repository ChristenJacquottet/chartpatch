"use client";

import * as React from "react";
import { CodeBlock } from "@/components/code-block";
import { CopyButton, type InstallCopyTrack } from "@/components/copy-button";
import { Window } from "@/components/window";
import {
  installCommand,
  namespaceSnippet,
  RUNNERS,
  type Runner,
  urlInstallCommand,
} from "@/lib/install";
import { cn } from "@/lib/utils";

const METHODS = [
  { id: "url", label: "Direct URL" },
  { id: "namespace", label: "@chartpatch namespace" },
] as const;
type Method = (typeof METHODS)[number]["id"];

/**
 * Install instructions for one registry item. "Direct URL" is a single command that needs no
 * setup. The namespace tab shows the components.json entry first, because `@chartpatch/<item>`
 * does not resolve until the project registers the namespace. The window's copy button always
 * takes the install command on show.
 */
export function InstallTabs({
  item,
  surface = "install-tabs",
  title,
  className,
}: {
  item: string;
  /** Where this install widget is rendered (used for cookieless copy counts). */
  surface?: string;
  /** A heading inside the window, where the page around it has none. */
  title?: string;
  className?: string;
}) {
  const [method, setMethod] = React.useState<Method>("url");
  const [runner, setRunner] = React.useState<Runner>("npx");
  const id = React.useId();
  const tabs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const trackInstallCopy: InstallCopyTrack = { item, surface };

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + METHODS.length) % METHODS.length;
    setMethod(METHODS[next]!.id);
    tabs.current[next]?.focus();
  }

  return (
    <Window
      title="Terminal"
      copy={{
        text: method === "url" ? urlInstallCommand(item, runner) : installCommand(item, runner),
        label: "Copy command",
        trackInstallCopy,
      }}
      className={className}
      data-install={item}
    >
      <div className={cn("flex min-w-0 flex-col gap-3", title ? "p-[var(--pad,1.5rem)]" : "p-4")}>
        {title ? <h3 className="mb-1">{title}</h3> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label={`Install ${item}`} className="flex gap-1 text-sm">
            {METHODS.map((m, index) => (
              <button
                key={m.id}
                ref={(el) => {
                  tabs.current[index] = el;
                }}
                type="button"
                role="tab"
                id={`${id}-tab-${m.id}`}
                aria-selected={method === m.id}
                aria-controls={`${id}-panel-${m.id}`}
                tabIndex={method === m.id ? 0 : -1}
                onClick={() => setMethod(m.id)}
                onKeyDown={(event) => onKeyDown(event, index)}
                className="rounded-md border px-2.5 py-1 text-muted-foreground aria-selected:bg-secondary aria-selected:font-medium aria-selected:text-foreground"
              >
                {m.label}
              </button>
            ))}
          </div>
          <fieldset className="m-0 flex items-center gap-1 border-0 p-0 text-xs">
            <legend className="sr-only">Package runner</legend>
            {(Object.keys(RUNNERS) as Runner[]).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={runner === r}
                onClick={() => setRunner(r)}
                className="rounded-md border px-2 py-0.5 text-muted-foreground aria-pressed:bg-secondary aria-pressed:font-medium aria-pressed:text-foreground"
              >
                {r}
              </button>
            ))}
          </fieldset>
        </div>

        <div
          role="tabpanel"
          id={`${id}-panel-url`}
          aria-labelledby={`${id}-tab-url`}
          hidden={method !== "url"}
          className="flex min-w-0 flex-col gap-2"
        >
          <Command
            text={urlInstallCommand(item, runner)}
            prompt
            copy="Copy install command"
            trackInstallCopy={trackInstallCopy}
          />
          <p className="text-xs text-muted-foreground">
            One command in any shadcn/ui project. Nothing to add to <code>components.json</code>.
          </p>
        </div>

        <div
          role="tabpanel"
          id={`${id}-panel-namespace`}
          aria-labelledby={`${id}-tab-namespace`}
          hidden={method !== "namespace"}
          className="flex min-w-0 flex-col gap-2"
        >
          <p className="text-xs text-muted-foreground">
            1. Register the namespace once in <code>components.json</code>:
          </p>
          <Command text={namespaceSnippet()} copy="Copy registry entry" />
          <p className="text-xs text-muted-foreground">2. Then install any item by name:</p>
          <Command
            text={installCommand(item, runner)}
            prompt
            copy="Copy install command"
            trackInstallCopy={trackInstallCopy}
          />
        </div>
      </div>
    </Window>
  );
}

/** One line to copy. `prompt` marks a shell command; `copy` names its button. */
function Command({
  text,
  copy,
  prompt,
  trackInstallCopy,
}: {
  text: string;
  copy: string;
  prompt?: boolean;
  trackInstallCopy?: InstallCopyTrack;
}) {
  return (
    <div className="flex min-w-0 items-start gap-1 rounded-md border bg-muted py-1 pr-1 pl-3">
      {prompt ? (
        <span aria-hidden="true" className="py-1.5 pr-1 font-mono text-sm text-muted-foreground">
          $
        </span>
      ) : null}
      <CodeBlock className="min-w-0 flex-1 overflow-x-auto py-1.5 text-sm">
        <code>{text}</code>
      </CodeBlock>
      <CopyButton
        text={text}
        label={copy}
        compact
        {...(trackInstallCopy ? { trackInstallCopy } : {})}
      />
    </div>
  );
}
