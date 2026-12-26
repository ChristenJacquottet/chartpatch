"use client";

import * as React from "react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  React.useEffect(() => console.error(error), [error]);
  return (
    <main>
      <PageHeader title="That didn’t draw." mood="puzzled" width="max-w-5xl" />
      <div className="mx-auto flex max-w-5xl flex-col items-start gap-5 px-4 py-12 text-lg">
        <p>Something broke on this page. Trying again often fixes it.</p>
        <Button onClick={() => retry()}>Try again</Button>
      </div>
    </main>
  );
}
