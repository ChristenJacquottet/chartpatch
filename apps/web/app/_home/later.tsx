"use client";

import dynamic from "next/dynamic";
import * as React from "react";

/**
 * Everything with charts sits below the fold, and charts bring a lot of JavaScript. The server
 * sends those sections as finished HTML; their scripts start when someone gets near one, or
 * once Patch has made its entrance. Until then they cannot hold up the top of the page.
 */
let open!: () => void;
const entrance = new Promise<void>((resolve) => {
  open = resolve;
});
/** The top of the page has loaded and moved. The rest may start. */
export const entranceDone = () => open();

interface Turn {
  begins: Promise<void>;
  stop: () => void;
  /** The button someone pressed while the section was still waiting. */
  pressed?: HTMLElement;
}
/** Sections still waiting. One turn each: React may ask twice while it wakes the page up. */
const waiting = new Map<string, Turn>();

/** When it is time to start the section with this id. */
function turnOf(id: string): Promise<void> | null {
  // On the server, and after a click on a link, there is no finished HTML to wait behind.
  const section = typeof document === "undefined" ? null : document.getElementById(id);
  if (!section) return null;
  const known = waiting.get(id);
  if (known) return known.begins;

  let start!: () => void;
  const begins = new Promise<void>((resolve) => {
    start = resolve;
  });
  const near = new IntersectionObserver(([entry]) => entry!.isIntersecting && start(), {
    rootMargin: "600px",
  });
  // React swallows clicks on HTML it has not woken up yet, at the document. So listen above it.
  const onClick = (event: MouseEvent) => {
    const button = (event.target as Element).closest("button");
    if (!button || !section.contains(button)) return;
    turn.pressed = button;
    start();
    // If the click does arrive, React has taken care of it.
    button.addEventListener("click", () => delete turn.pressed, { once: true });
  };
  const turn: Turn = {
    begins,
    stop: () => {
      near.disconnect();
      window.removeEventListener("click", onClick, { capture: true });
    },
  };
  waiting.set(id, turn);
  near.observe(section);
  window.addEventListener("click", onClick, { capture: true });
  const whenIdle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200));
  Promise.race([entrance, new Promise((resolve) => setTimeout(resolve, 6000))]).then(() =>
    whenIdle(() => start()),
  );
  return begins;
}

/** Loads a component. Once it works, it presses the button someone could not wait to press. */
function later<P extends object>(load: () => Promise<React.ComponentType<P>>) {
  const Loaded = dynamic<P & { id: string }>(async () => {
    const Component = await load();
    return function Started({ id, ...props }) {
      React.useLayoutEffect(() => {
        const turn = waiting.get(id);
        waiting.delete(id);
        turn?.stop();
        if (turn?.pressed) setTimeout(() => turn.pressed?.click());
      }, [id]);
      return <Component {...(props as unknown as P)} />;
    };
  });
  /** `id` is the section it is, or sits in. */
  return function Later(props: P & { id: string }) {
    const [turn] = React.useState(() => turnOf(props.id));
    return (
      <React.Suspense fallback={null}>
        <Wait turn={turn}>
          <Loaded {...props} />
        </Wait>
      </React.Suspense>
    );
  };
}

function Wait({ turn, children }: { turn: Promise<void> | null; children: React.ReactNode }) {
  if (turn) React.use(turn);
  return children;
}

export const BossItAround = later(() => import("./chat").then((m) => m.BossItAround));
export const Outfits = later(() => import("./outfits").then((m) => m.Outfits));
export const LaterChart = later(() =>
  import("@/components/chartpatch/chart-view/chart-view").then((m) => m.ChartView),
);
