import { AnalyticsChat } from "@/components/analytics-chat";

export default function HomePage() {
  const mode = process.env.NEXT_PUBLIC_CHARTPATCH_CHAT_MODE === "live" ? "live" : "fixture";
  const baseUrl = process.env.NEXT_PUBLIC_CHARTPATCH_CHAT_URL || "/api/chat";

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <header className="space-y-2">
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
          Chartpatch · Next.js + assistant-ui
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Zero-row conversational analytics</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted-foreground)]">
          Ask a question to stream validated charts and exact-value tables into an{" "}
          <code>assistant-ui</code> thread. Follow-ups like <em>&ldquo;Show it as bars&rdquo;</em>{" "}
          run locally with zero server round trip; scope changes like{" "}
          <em>&ldquo;Only the West region&rdquo;</em> trigger a new governed query; invalid chart
          proposals such as a donut of averages are refused explicitly.
        </p>
      </header>
      <AnalyticsChat mode={mode} baseUrl={baseUrl} />
    </main>
  );
}
