"use client";

import * as React from "react";
import { Face } from "@/components/brand/art";
import { type CalTheme, calEmbedUrl, calThemeMessage } from "@/lib/cal-embed";
import { cn } from "@/lib/utils";

const BRING = [
  ["Your schema.", "Table and column names are enough. Leave the rows at home."],
  ["One dashboard you would like to replace.", "The more people complain about it, the better."],
] as const;

const lime =
  "inline-flex min-h-12 w-fit cursor-pointer items-center justify-center rounded-xl bg-patch px-6 font-bold text-on-patch outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

/** The same height before and after the calendar loads, so nothing on the page moves. */
const PANEL = "h-[40rem] rounded-xl bg-card text-card-foreground";

function watchTheme(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/** The site's current mode, following the switch in the header. */
const useTheme = () =>
  React.useSyncExternalStore<CalTheme>(
    watchTheme,
    () => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
    () => "light",
  );

/** Cal.com's own booking page in a frame, in our colors. `src` stays put when the theme changes. */
export function CalendarFrame({ src, theme }: { src: string; theme: CalTheme }) {
  const frame = React.useRef<HTMLIFrameElement>(null);
  /** Where the page in the frame speaks from, once it has. Cal.com moves some accounts. */
  const [origin, setOrigin] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);

  // The button that opened the calendar is gone, so move focus to what replaced it.
  React.useEffect(() => frame.current?.focus(), []);

  React.useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && event.data?.originator === "CAL")
        setOrigin(event.origin);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);

  const paint = React.useCallback(() => {
    if (origin) frame.current?.contentWindow?.postMessage(calThemeMessage(theme), origin);
  }, [origin, theme]);
  React.useEffect(paint, [paint]);

  return (
    <div className={cn(PANEL, "relative overflow-hidden")}>
      <p role="status" className="absolute inset-x-0 top-1/2 px-6 text-center">
        {loaded ? "" : "Loading the calendar from Cal.com…"}
      </p>
      <iframe
        ref={frame}
        src={src}
        title="Book a call with Christen on Cal.com"
        onLoad={() => {
          setLoaded(true);
          // A new page in the frame starts in Cal.com's own colors.
          paint();
        }}
        // It may run and open links in a new tab, but never take this page somewhere else.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        className="relative size-full border-0"
      />
    </div>
  );
}

const cell = "rounded-md bg-muted";

/** A calendar with nothing in it: no dates, no times, nothing that looks like a real opening. */
function EmptyCalendar() {
  return (
    <div aria-hidden="true" className="absolute inset-0 flex gap-8 p-6 opacity-70">
      <div className="hidden w-52 shrink-0 flex-col gap-3 md:flex">
        <div className={cn(cell, "size-11 rounded-full")} />
        <div className={cn(cell, "h-6 w-4/5")} />
        <div className={cn(cell, "h-3.5")} />
        <div className={cn(cell, "h-3.5 w-3/5")} />
      </div>
      <div className="grid min-w-0 flex-1 grid-cols-7 grid-rows-6 gap-2">
        {Array.from({ length: 42 }, (_, i) => (
          <div key={i} className={cn(cell, i % 7 > 0 && i % 7 < 6 && i > 14 && "bg-secondary")} />
        ))}
      </div>
      <div className="hidden w-44 shrink-0 flex-col gap-2.5 lg:flex">
        {Array.from({ length: 11 }, (_, i) => (
          <div key={i} className={cn(cell, "flex-1")} />
        ))}
      </div>
    </div>
  );
}

function OutsideLink({ url, children, className }: React.ComponentProps<"a"> & { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("font-bold underline underline-offset-4", className)}
    >
      {children} <span aria-hidden="true">↗</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * Book the founder without leaving the page. Nothing is requested from Cal.com until someone
 * presses the button; the link beside it works without the calendar. Other booking pages get the
 * link only, and with no booking page at all the card points to the form.
 */
export function FounderBookingEmbed({
  url,
  className,
}: {
  url: string | null;
  className?: string;
}) {
  const theme = useTheme();
  const [src, setSrc] = React.useState<string | null>(null);
  const embeddable = url !== null && calEmbedUrl(url, theme) !== null;

  return (
    <div
      className={cn("flex flex-col gap-6 rounded-2xl bg-slab p-4 text-on-slab sm:p-6", className)}
    >
      <div className="grid gap-x-10 gap-y-6 p-2 md:grid-cols-[1.15fr_1fr]">
        <div className="flex gap-4">
          <Face className="brand-reversed size-14 shrink-0 sm:size-16" />
          <div>
            <h3 className="font-display text-2xl text-balance">
              20-min founder setup call with Christen
            </h3>
            <p className="mt-2 text-pretty text-on-slab-soft">
              Pick a privacy mode, work out the data connection, and plan the first board in your
              app.
            </p>
          </div>
        </div>
        <div>
          <p className="font-semibold">Bring two things</p>
          <ul className="mt-2 flex flex-col gap-2">
            {BRING.map(([what, why]) => (
              <li key={what} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-2 size-2.5 shrink-0 rounded-[3px] bg-patch"
                />
                <span>
                  {what} <span className="text-on-slab-soft">{why}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {url === null ? (
        <div className="rounded-xl bg-card p-6 text-card-foreground">
          <p className="font-semibold">Online booking is not open yet.</p>
          <p className="mt-1 text-pretty">
            Pick “Founder setup” in{" "}
            <a href="#waitlist" className="font-bold underline underline-offset-4">
              the form above
            </a>
            , and Christen will write to you to find a time.
          </p>
        </div>
      ) : !embeddable ? (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-card p-6 text-card-foreground">
          <p>The calendar is on another site and opens in a new tab.</p>
          <OutsideLink url={url} className={cn(lime, "gap-1.5 no-underline")}>
            Pick a time
          </OutsideLink>
        </div>
      ) : (
        <>
          {src ? (
            <CalendarFrame src={src} theme={theme} />
          ) : (
            <div className={cn(PANEL, "relative grid place-items-center overflow-hidden")}>
              <EmptyCalendar />
              <div className="relative m-4 flex max-w-sm flex-col items-center gap-4 rounded-2xl border bg-card p-6 text-center shadow-lg">
                <p className="text-pretty">
                  The calendar comes from Cal.com. Nothing is loaded from there until you ask for
                  it.
                </p>
                <button
                  type="button"
                  onClick={() => setSrc(calEmbedUrl(url, theme))}
                  className={lime}
                >
                  Load booking calendar
                </button>
              </div>
            </div>
          )}
          <p className="px-2 text-sm text-on-slab-soft">
            Calendar not working, or would you rather have a full page?{" "}
            <OutsideLink url={url} className="whitespace-nowrap text-patch">
              Open on Cal.com
            </OutsideLink>
          </p>
        </>
      )}
    </div>
  );
}
