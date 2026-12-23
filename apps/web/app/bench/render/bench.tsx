"use client";

import * as React from "react";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";
import { LineTimeSeries } from "@/components/chartpatch/line-time-series/line-time-series";
import { EXAMPLES } from "@/lib/examples";

declare global {
  interface Window {
    __bench?: {
      run(
        kind: "bar" | "line",
        iterations: number,
      ): Promise<{ times: number[]; liveObservers: number }>;
    };
  }
}

/**
 * Mounts a chart, waits for its SVG marks to paint, unmounts, and repeats. Reports per-render
 * times (data and code already loaded) and how many ResizeObservers are still observing.
 */
export function RenderBench() {
  const [mounted, setMounted] = React.useState<null | "bar" | "line">(null);
  const [key, setKey] = React.useState(0);

  React.useEffect(() => {
    let live = 0;
    const Original = window.ResizeObserver;
    class Tracked extends Original {
      #active = 0;
      override observe(target: Element, options?: ResizeObserverOptions) {
        this.#active++;
        live++;
        super.observe(target, options);
      }
      override unobserve(target: Element) {
        if (this.#active > 0) {
          this.#active--;
          live--;
        }
        super.unobserve(target);
      }
      override disconnect() {
        live -= this.#active;
        this.#active = 0;
        super.disconnect();
      }
    }
    window.ResizeObserver = Tracked;
    const waitFor = (selector: string) =>
      new Promise<void>((resolve) => {
        const check = () =>
          document.querySelector(selector) ? resolve() : requestAnimationFrame(check);
        check();
      });
    window.__bench = {
      async run(kind, iterations) {
        const times: number[] = [];
        for (let i = 0; i < iterations; i++) {
          const start = performance.now();
          setKey((k) => k + 1);
          setMounted(kind);
          await waitFor(kind === "bar" ? ".recharts-bar-rectangle" : ".recharts-line-curve");
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          times.push(performance.now() - start);
          setMounted(null);
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r(null))),
          );
        }
        return { times, liveObservers: live };
      },
    };
    return () => {
      window.ResizeObserver = Original;
    };
  }, []);

  return (
    <div data-testid="bench" key={key}>
      {mounted === "bar" ? (
        <BarBasic dataset={EXAMPLES["bar-basic"].dataset} spec={EXAMPLES["bar-basic"].spec} />
      ) : null}
      {mounted === "line" ? (
        <LineTimeSeries
          dataset={EXAMPLES["line-time-series"].dataset}
          spec={EXAMPLES["line-time-series"].spec as never}
        />
      ) : null}
    </div>
  );
}
