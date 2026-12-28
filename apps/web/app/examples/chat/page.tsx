import { Info } from "lucide-react";
import type { Metadata } from "next";
import { BrandIcon } from "@/components/brand/art";
import { AnalyticsChatDemo } from "./demo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chat example · Chartpatch",
  description:
    "A scripted analytics chat over sample data: streaming status, plain-text answers, inline answer cards, presentation edits, Stop, and Retry.",
};

export default function ChatPage() {
  return (
    <main className="flex flex-col">
      <div className="h-14 border-b bg-background text-foreground">
        <div className="mx-auto flex h-full max-w-4xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandIcon name="ask" className="size-6 shrink-0" />
            <h1 className="shrink-0 font-display text-xl">Chat example</h1>
            <p className="hidden min-w-0 truncate text-sm text-muted-foreground sm:block">
              Scripted demo over sample data — no model or API key.
            </p>
          </div>
          <details className="relative shrink-0 sm:hidden">
            <summary className="flex size-11 cursor-pointer list-none items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              <Info aria-hidden="true" className="size-4" />
              <span className="sr-only">About this example</span>
            </summary>
            <p className="absolute right-0 top-full z-20 mt-1 w-64 rounded-lg border bg-popover p-3 text-xs leading-5 text-popover-foreground shadow-md">
              Answers replay a fixed sample-data script locally. &ldquo;Show it as bars&rdquo; edits
              the latest chart in place without a new query.
            </p>
          </details>
        </div>
      </div>

      <div className="sm:px-4 sm:py-4">
        <div className="mx-auto h-[calc(100dvh-var(--header,61px)-56px)] min-h-[480px] max-h-[960px] w-full max-w-4xl sm:h-[calc(100dvh-var(--header,61px)-56px-32px)]">
          <AnalyticsChatDemo
            browserFixture={process.env.VERCEL === "1"}
            mode={process.env.CHARTPATCH_MODE === "thoughtspot" ? "live" : "fixture"}
            layout="contained"
            className="rounded-none border-x-0 border-t-0 sm:rounded-xl sm:border"
          />
        </div>
      </div>
    </main>
  );
}
