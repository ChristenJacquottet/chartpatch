"use client";

import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Info } from "lucide-react";
import * as React from "react";
import { Hero, type Starter } from "@/app/_home/hero";
import home from "@/app/_home/home.module.css";
import { cn } from "@/lib/utils";
import { OptionA } from "./option-a";
import { OptionB } from "./option-b";
import { OptionC } from "./option-c";
import { OptionD } from "./option-d";
import s from "./sandbox.module.css";
import type { Story } from "./story";

const OPTIONS = [
  {
    id: "a",
    name: "Editorial Band",
    Concept: OptionA,
    why: "Name the choice first, then show it. The band asks and answers “what is this?” in one line, so the poster below carries no controls at all.",
  },
  {
    id: "b",
    name: "Slim Dock",
    Concept: OptionB,
    why: "One screen, one idea. The dock only names the settings; the explanation sits in the two cards, on the rows that change.",
  },
  {
    id: "c",
    name: "Pure + 3-Col",
    Concept: OptionC,
    why: "The poster sells zero-row and nothing else. Whoever needs more than schema gets a straight comparison, with the exact payload and the line to copy.",
  },
  {
    id: "d",
    name: "Opus Wildcard",
    Concept: OptionD,
    why: "Patch is the door. The same three rows go in on the left and come out on the right; turn the dial on his chest to choose what gets past him.",
  },
] as const;
type OptionId = (typeof OPTIONS)[number]["id"];

const isOption = (value: unknown): value is OptionId => OPTIONS.some((o) => o.id === value);
const smooth = (): ScrollBehavior =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

export function Sandbox({
  initial,
  story,
  starters,
  bookingUrl,
}: {
  initial: string | undefined;
  story: Story;
  starters: Starter[];
  bookingUrl: string | null;
}) {
  const asked = initial?.toLowerCase();
  const [option, setOption] = React.useState<OptionId>(isOption(asked) ? asked : "a");
  const current = OPTIONS.find((o) => o.id === option)!;
  const { Concept } = current;

  // The hero is the same height in every option, so switching keeps your place on the page.
  const choose = React.useCallback((id: OptionId) => {
    setOption(id);
    const url = new URL(location.href);
    url.searchParams.set("option", id);
    history.replaceState(null, "", url);
  }, []);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const field = (event.target as Element | null)?.closest?.(
        "input, textarea, select, [contenteditable]",
      );
      // A radio button has no use for digits, so the shortcuts keep working on the dials.
      if (field && !(field instanceof HTMLInputElement && field.type === "radio")) return;
      const picked = OPTIONS[Number(event.key) - 1];
      if (picked) choose(picked.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choose]);

  return (
    <main className={s.sandbox} data-hero-dial="">
      <div className={cn(home.home, s.fold)}>
        <Hero rows={story.held} starters={starters} bookingUrl={bookingUrl} />
      </div>
      <Concept key={option} story={story} />
      <Dock option={option} why={current.why} onChoose={choose} />
    </main>
  );
}

/** The sandbox's own controls. Everything else on the page is the mockup. */
function Dock({
  option,
  why,
  onChoose,
}: {
  option: OptionId;
  why: string;
  onChoose: (id: OptionId) => void;
}) {
  const [open, setOpen] = React.useState(true);
  const [reasons, setReasons] = React.useState(false);
  const [below, setBelow] = React.useState(false);
  // Every name shows for a moment on arrival, then the pill tucks itself in.
  const [fresh, setFresh] = React.useState(true);

  React.useEffect(() => {
    const timer = setTimeout(() => setFresh(false), 4000);
    return () => clearTimeout(timer);
  }, []);
  React.useEffect(() => {
    const onScroll = () => {
      setBelow(scrollY > innerHeight * 0.5);
      if (scrollY > 40) setFresh(false);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const jump = () => {
    if (below) window.scrollTo({ top: 0, behavior: smooth() });
    else document.getElementById("how")?.scrollIntoView({ behavior: smooth() });
  };

  return (
    <aside className={cn(s.dock, fresh && s.fresh)} aria-label="Concept switcher">
      {open && reasons ? (
        <p className={s.why} id="why-this-works">
          <b>Why this works</b> {why}
        </p>
      ) : null}
      <div className={s.pill}>
        {open ? (
          <>
            <nav aria-label="Options">
              {OPTIONS.map((o, i) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={o.id === option}
                  aria-label={`${o.id.toUpperCase()} · ${o.name}`}
                  aria-keyshortcuts={String(i + 1)}
                  title={`${o.id.toUpperCase()} · ${o.name} (press ${i + 1})`}
                  onClick={() => onChoose(o.id)}
                >
                  {o.id.toUpperCase()}
                  <span> · {o.name}</span>
                </button>
              ))}
            </nav>
            <button
              type="button"
              className={s.icon}
              aria-expanded={reasons}
              aria-controls="why-this-works"
              aria-label="Why this works"
              title="Why this works"
              onClick={() => setReasons(!reasons)}
            >
              <Info aria-hidden="true" />
            </button>
          </>
        ) : null}
        <button
          type="button"
          className={s.icon}
          aria-label={below ? "Top" : "Jump to Privacy Dial"}
          title={below ? "Top" : "Jump to Privacy Dial"}
          onClick={jump}
        >
          {below ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
          <span>{below ? "Top" : "Dial"}</span>
        </button>
        <button
          type="button"
          className={s.icon}
          aria-expanded={open}
          aria-label={open ? "Hide the switcher" : "Show the switcher"}
          title={open ? "Hide the switcher" : "Show the switcher"}
          onClick={() => setOpen(!open)}
        >
          {open ? null : <b>{option.toUpperCase()}</b>}
          {open ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
        </button>
      </div>
    </aside>
  );
}
