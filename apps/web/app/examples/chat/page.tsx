import type { Metadata } from "next";
import { AnalyticsChatDemo } from "./demo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chat example · Chartpatch",
  description:
    "A scripted analytics chat over sample data: streaming status, plain-text answers, inline answer cards, presentation edits, Stop, and Retry.",
};

export default function ChatPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Chat example</h1>
      <p className="text-sm text-muted-foreground">
        Scripted demo — sample data, no model or API key. Answers replay a fixed script. &ldquo;Show
        it as bars&rdquo; changes the latest chart in place without a new query; &ldquo;Only the
        West region&rdquo; is a new question.
      </p>
      <AnalyticsChatDemo
        browserFixture={process.env.VERCEL === "1"}
        mode={process.env.CHARTPATCH_MODE === "thoughtspot" ? "live" : "fixture"}
      />
    </main>
  );
}
