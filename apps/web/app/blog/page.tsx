import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { allBlogPosts, blogHref, canonicalOrigin, formatPublishedDate } from "@/lib/blog";

const origin = canonicalOrigin();
const blogDescription =
  "Engineering deep dives on zero-row AI charts, semantic chart validation, database adapters, MCP Apps, and copy-and-own React chart blocks.";

export const metadata: Metadata = {
  title: "Blog · Chartpatch",
  description: blogDescription,
  alternates: { canonical: `${origin}/blog` },
  openGraph: {
    type: "website",
    title: "Blog · Chartpatch",
    description: blogDescription,
    url: `${origin}/blog`,
    images: [{ url: "/og/home.png", width: 1280, height: 640 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Blog · Chartpatch",
    description: blogDescription,
    images: ["/og/home.png"],
  },
};

const QUICK_LINKS = [
  { href: "/docs", label: "Read the docs" },
  { href: "/playground", label: "Open Studio" },
  { href: "/examples/workbench", label: "Try the Workbench" },
] as const;

export default function BlogIndexPage() {
  const posts = allBlogPosts();

  return (
    <main>
      <PageHeader title="Blog" icon="docs" width="max-w-5xl">
        <p>
          Engineering notes on keeping database rows out of LLM prompts, catching chart lies before
          a pixel renders, and shipping copy-and-own React charts from any SQL or BI backend.
        </p>
        <nav
          aria-label="Explore Chartpatch"
          className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium"
        >
          {QUICK_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="underline decoration-on-ground/40 underline-offset-4 hover:decoration-on-ground"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </PageHeader>

      <div className="mx-auto flex max-w-5xl flex-col gap-12 px-4 py-10">
        <section aria-label="Articles" className="grid min-w-0 grid-cols-1 gap-6">
          {posts.map((post) => (
            <article
              key={post.slug}
              className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-6 text-card-foreground transition-colors hover:border-ring/60"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <time dateTime={post.publishedAt}>{formatPublishedDate(post.publishedAt)}</time>
                <span aria-hidden="true">·</span>
                <span>{post.readingTime}</span>
                <span aria-hidden="true">·</span>
                <span>{post.author}</span>
                {post.videos && post.videos.length > 0 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <Badge variant="default">{post.videos.length} videos</Badge>
                  </>
                ) : null}
              </div>

              <h2 className="font-display text-2xl text-balance sm:text-3xl">
                <Link
                  href={blogHref(post.slug)}
                  className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {post.title}
                </Link>
              </h2>

              <p className="max-w-3xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                {post.description}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
                  {post.tags.map((tag) => (
                    <li key={tag}>
                      <Badge variant="secondary">{tag}</Badge>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center gap-4 text-sm font-medium">
                  <Link
                    href={blogHref(post.slug)}
                    className="underline underline-offset-4 hover:text-foreground"
                  >
                    Read article<span className="sr-only">: {post.title}</span>
                  </Link>
                  <a
                    href={`${blogHref(post.slug)}.md`}
                    className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    Markdown<span className="sr-only">: {post.title}</span>
                  </a>
                </div>
              </div>
            </article>
          ))}
        </section>

        <section
          aria-labelledby="try-it-live"
          className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-muted p-6"
        >
          <h2 id="try-it-live" className="font-display text-2xl">
            Try it live
          </h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Test specs against synthetic or browser-only pasted CSV/JSON data in Studio, trigger
            live validator refusals in the Analytics Workbench, or browse all fourteen copy-and-own
            chart blocks.
          </p>
          <div className="flex flex-wrap gap-3 text-sm font-medium">
            <Link
              href="/playground"
              className="rounded-md bg-primary px-4 py-2 text-primary-foreground transition-opacity hover:opacity-90"
            >
              Open Studio
            </Link>
            <Link
              href="/examples/workbench"
              className="rounded-md border border-border bg-card px-4 py-2 text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              Analytics Workbench
            </Link>
            <Link
              href="/docs"
              className="rounded-md border border-border bg-card px-4 py-2 text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              Documentation
            </Link>
            <Link
              href="/charts"
              className="rounded-md border border-border bg-card px-4 py-2 text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              Chart gallery
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
