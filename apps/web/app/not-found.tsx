import Link from "next/link";
import { PageHeader } from "@/components/page-header";

export default function NotFound() {
  return (
    <main>
      <PageHeader title="Nothing to see here." mood="no-peeking" width="max-w-5xl" />
      <div className="mx-auto max-w-5xl px-4 py-12 text-lg">
        <p>
          That page doesn’t exist. Try the{" "}
          <Link href="/charts" className="font-semibold underline underline-offset-4">
            Gallery
          </Link>{" "}
          or the{" "}
          <Link href="/docs" className="font-semibold underline underline-offset-4">
            Docs
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
