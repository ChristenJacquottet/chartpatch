import { StarterChat } from "@/components/starter-chat";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
      <header className="space-y-2">
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
          Chartpatch · Next.js + Vercel AI SDK
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Row-free chart starter</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted-foreground)]">
          Follow a query from the server to a validated chart. Inspect every prompt sent to the
          model alongside the full dataset delivered to the UI, then test refusal, 1-step repair,
          and replay-leak protection.
        </p>
      </header>
      <StarterChat />
    </main>
  );
}
