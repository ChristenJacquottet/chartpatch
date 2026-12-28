import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { GITHUB_URL } from "@/lib/site";
import { PatchboardDemo } from "./patchboard-demo";

export const metadata: Metadata = {
  title: "Patchboard · Chartpatch",
  description:
    "An interactive React board where every action lives on the mark: click to filter, " +
    "right-click to drill, exclude, inspect rows, or export. Tenant-scoped caching included.",
};

const SOURCE_URL = `${GITHUB_URL}/blob/main/registry/chartpatch/patchboard/patchboard.tsx`;

export default function PatchboardPage() {
  return (
    <main className="min-h-[calc(100dvh-var(--header))] bg-ground text-on-ground">
      {/* The board runs edge to edge, so its header does too. */}
      <div className="[&>[data-page-header]>div]:max-w-none">
        <PageHeader
          variant="compact"
          title="Patchboard"
          icon="dashboard"
          actions={
            <a
              href={SOURCE_URL}
              className="inline-flex h-8 items-center rounded-lg px-2 text-sm font-medium whitespace-nowrap underline underline-offset-4 hover:no-underline max-md:h-11"
            >
              View source
            </a>
          }
        >
          Right-click any mark to explore.
        </PageHeader>
      </div>
      <PatchboardDemo />
    </main>
  );
}
