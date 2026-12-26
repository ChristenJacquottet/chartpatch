import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/markdown";
import { PageHeader } from "@/components/page-header";
import { allDocs, DOC_ORDER, docHref, getDoc } from "@/lib/docs";

type Params = Promise<{ slug?: string[] }>;

export function generateStaticParams() {
  return DOC_ORDER.map((s) => ({ slug: s ? [s] : [] }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const slug = (await params).slug?.join("/") ?? "";
  const doc = getDoc(slug);
  return doc
    ? {
        title: `${doc.title} · Chartpatch docs`,
        description: doc.description,
        alternates: {
          types: { "text/markdown": `${docHref(slug)}.md`.replace("/docs.md", "/docs/index.md") },
        },
      }
    : {};
}

export default async function DocPage({ params }: { params: Params }) {
  const slug = (await params).slug?.join("/") ?? "";
  const doc = getDoc(slug);
  if (!doc) notFound();
  // The page's own "# Title" moves into the header band; the Markdown twin keeps it in place.
  const [heading, title = doc.title] = /^\s*# (.+)\n/.exec(doc.body) ?? [""];
  return (
    <main>
      <PageHeader title={title} icon={slug === "agents" ? "agents" : "docs"}>
        {doc.description}
      </PageHeader>
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Docs" className="flex flex-row flex-wrap gap-1 text-sm md:flex-col">
          {allDocs().map((d) => (
            <Link
              key={d.slug}
              href={docHref(d.slug)}
              aria-current={d.slug === slug ? "page" : undefined}
              className="rounded-md px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-secondary aria-[current=page]:font-medium aria-[current=page]:text-foreground"
            >
              {d.title}
            </Link>
          ))}
        </nav>
        <div className="min-w-0">
          <Markdown>{doc.body.slice(heading.length)}</Markdown>
          <p className="mt-10 text-xs text-muted-foreground">
            <a
              href={`${docHref(slug) === "/docs" ? "/docs/index" : docHref(slug)}.md`}
              className="underline-offset-4 hover:underline"
            >
              View as Markdown
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}
