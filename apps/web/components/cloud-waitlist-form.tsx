"use client";

import * as React from "react";
import { cue } from "@/lib/brand/cue";
import { DISCUSSIONS_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

type Status =
  | { is: "idle" | "sending" | "saved" }
  /** Nothing was saved. `fallback` offers GitHub Discussions; `field` marks what to fix. */
  | { is: "failed"; says: string; fallback?: string; field?: "email" };

interface Answer {
  ok?: boolean;
  configured?: boolean;
  error?: string;
  field?: string;
  fallbackUrl?: string;
}

const control =
  "w-full rounded-xl border-2 border-input bg-background px-3.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive";

/** What to tell someone whose request was not saved. Never sounds like a success. */
function failure(status: number, answer: Answer): Status {
  const fallback = answer.fallbackUrl ?? DISCUSSIONS_URL;
  if (answer.configured === false)
    return {
      is: "failed",
      says: "The waitlist is not connected on this site yet, so nothing was saved.",
      fallback,
    };
  if (status === 422 && answer.field === "email")
    return {
      is: "failed",
      says: "That email address does not look right. Check it and send again.",
      field: "email",
    };
  if (status === 422 && answer.field)
    return {
      is: "failed",
      says: `The ${answer.field} field is too long. Shorten it and send again.`,
    };
  if (status === 413)
    return { is: "failed", says: "That is too long to send. Shorten the note and send again." };
  if (status === 429)
    return { is: "failed", says: "Too many tries in a row. Wait ten minutes and send again." };
  return { is: "failed", says: "That did not go through, and nothing was saved.", fallback };
}

/** Early access for Chartpatch Cloud. Posts to /api/waitlist and says plainly what happened. */
export function CloudWaitlistForm({ className }: { className?: string }) {
  const [status, setStatus] = React.useState<Status>({ is: "idle" });
  const id = React.useId();
  const email = React.useRef<HTMLInputElement>(null);
  const done = React.useRef<HTMLHeadingElement>(null);
  const failed = status.is === "failed" ? status : null;

  // The form is gone after success, so move focus to what replaced it.
  React.useEffect(() => {
    if (status.is === "saved") done.current?.focus();
  }, [status]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status.is === "sending") return;
    const body = JSON.stringify(Object.fromEntries(new FormData(event.currentTarget)));
    setStatus({ is: "sending" });
    let next: Status;
    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      const answer = (await response.json().catch(() => ({}))) as Answer;
      next = response.ok && answer.ok === true ? { is: "saved" } : failure(response.status, answer);
    } catch {
      next = failure(0, {});
    }
    setStatus(next);
    cue(next.is === "saved" ? "hooray" : "nope");
    if (next.is === "failed" && next.field === "email") email.current?.focus();
  }

  if (status.is === "saved")
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        <h3 ref={done} tabIndex={-1} className="font-display text-2xl outline-none">
          You’re on the list.
        </h3>
        <p className="text-muted-foreground">
          We’ll email you about early access, and about nothing else.
        </p>
      </div>
    );

  return (
    <form onSubmit={submit} className={cn("relative flex flex-col gap-4", className)}>
      <label className="flex flex-col gap-1.5 font-semibold" htmlFor={`${id}-email`}>
        Work email
        <input
          ref={email}
          id={`${id}-email`}
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          aria-invalid={failed?.field === "email" || undefined}
          aria-describedby={failed ? `${id}-status` : undefined}
          className={cn(control, "h-12 font-normal")}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 font-semibold" htmlFor={`${id}-company`}>
          <span>
            Company <span className="font-normal text-muted-foreground">(optional)</span>
          </span>
          <input
            id={`${id}-company`}
            name="company"
            maxLength={120}
            autoComplete="organization"
            className={cn(control, "h-12 font-normal")}
          />
        </label>
        <label className="flex flex-col gap-1.5 font-semibold" htmlFor={`${id}-stack`}>
          <span>
            Data stack <span className="font-normal text-muted-foreground">(optional)</span>
          </span>
          <input
            id={`${id}-stack`}
            name="stack"
            maxLength={160}
            placeholder="Snowflake, Next.js"
            className={cn(control, "h-12 font-normal")}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 font-semibold" htmlFor={`${id}-note`}>
        <span>
          What would you use it for?{" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <textarea
          id={`${id}-note`}
          name="note"
          rows={3}
          maxLength={1000}
          className={cn(control, "min-h-24 py-2.5 font-normal")}
        />
      </label>
      {/* A trap for scripts that fill in every field. People never see it or tab to it. */}
      <div aria-hidden="true" className="absolute -z-10 size-0 overflow-hidden opacity-0">
        <label htmlFor={`${id}-website`}>Leave this empty</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <button
        type="submit"
        aria-disabled={status.is === "sending"}
        className="inline-flex min-h-12 w-fit cursor-pointer items-center justify-center rounded-xl bg-primary px-6 font-bold text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card aria-disabled:opacity-70"
      >
        {status.is === "sending" ? "Sending…" : "Request early access"}
      </button>
      <div id={`${id}-status`} role="status">
        {failed ? (
          <p className="rounded-xl border-2 border-destructive p-3.5 font-medium">
            {failed.says}{" "}
            {failed.fallback ? (
              <>
                <a
                  href={failed.fallback}
                  className="font-bold whitespace-nowrap underline underline-offset-4"
                >
                  Ask on GitHub Discussions
                </a>{" "}
                instead. Posts there are public, so leave out anything private.
              </>
            ) : null}
          </p>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">
        We use this to contact you about Chartpatch Cloud and nothing else. Resend delivers it. None
        of it goes to analytics.
      </p>
    </form>
  );
}
