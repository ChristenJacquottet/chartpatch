import { PageHeader } from "@/components/page-header";
import { Starter } from "./starter";

export const metadata = { title: "AI SDK starter · Chartpatch" };

export default function StarterPage() {
  return (
    <main>
      <PageHeader title="AI SDK starter" icon="no-peeking" width="max-w-5xl">
        Follow a query from the server to the chart. Inspect each model request, then try to make a
        donut out of averages.
      </PageHeader>
      <Starter serverless={process.env.VERCEL === "1"} />
    </main>
  );
}
