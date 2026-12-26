import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { AnalyticsChatDemo } from "./demo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chat example · Chartpatch",
  description:
    "A scripted analytics chat over sample data: streaming status, plain-text answers, inline answer cards, presentation edits, Stop, and Retry.",
};

export default function ChatPage() {
  return (
    <main>
      <PageHeader title="Chat example" icon="ask" width="max-w-3xl">
        Scripted demo — sample data, no model or API key. Answers replay a fixed script. &ldquo;Show
        it as bars&rdquo; changes the latest chart in place without a new query; &ldquo;Only the
        West region&rdquo; is a new question.
      </PageHeader>
      <div className="mx-auto max-w-3xl px-4 py-8">
        <AnalyticsChatDemo
          browserFixture={process.env.VERCEL === "1"}
          mode={process.env.CHARTPATCH_MODE === "thoughtspot" ? "live" : "fixture"}
        />
      </div>
    </main>
  );
}
