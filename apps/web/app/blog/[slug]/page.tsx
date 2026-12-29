import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BlogVideoShowcase } from "@/components/blog-video-showcase";
import { Live } from "@/components/brand/live";
import { JsonLd } from "@/components/json-ld";
import { Markdown } from "@/components/markdown";
import { PageHeader } from "@/components/page-header";
import {
  allBlogPosts,
  BLOG_SLUGS,
  blogHref,
  canonicalOrigin,
  formatPublishedDate,
  getBlogPost,
} from "@/lib/blog";
import { buildVideoObjectSchema } from "@/lib/blog-videos";
import { cn } from "@/lib/utils";

type Params = Promise<{ slug: string }>;

export function generateStaticParams() {
  return BLOG_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) return {};

  const origin = canonicalOrigin();
  const canonicalUrl = `${origin}/blog/${post.slug}`;
  const heroVideo = post.videos?.find((video) => video.aspect === "16/9");
  const ogImage = heroVideo
    ? { url: heroVideo.poster, width: heroVideo.width, height: heroVideo.height }
    : { url: "/og/home.png", width: 1280, height: 640 };

  return {
    title: `${post.title} · Chartpatch Blog`,
    description: post.description,
    alternates: {
      canonical: canonicalUrl,
      types: { "text/markdown": `/blog/${post.slug}.md` },
    },
    openGraph: {
      type: "article",
      title: post.title,
      description: post.description,
      url: canonicalUrl,
      publishedTime: post.publishedAt,
      authors: [post.author],
      tags: post.tags,
      images: [ogImage],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.description,
      images: [ogImage.url],
    },
  };
}

export default async function BlogPostPage({ params }: { params: Params }) {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) notFound();

  const origin = canonicalOrigin();
  const canonicalUrl = `${origin}/blog/${post.slug}`;
  const videos = post.videos ?? [];
  const hasVideos = videos.length > 0;
  const heroVideo = videos.find((video) => video.aspect === "16/9");
  const blogPostingSchema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.publishedAt,
    dateModified: post.publishedAt,
    author: { "@type": "Person", name: post.author },
    publisher: { "@type": "Organization", name: "Chartpatch", url: origin },
    mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
    url: canonicalUrl,
    keywords: post.tags.join(", "),
    image: heroVideo ? `${origin}${heroVideo.poster}` : `${origin}/og/home.png`,
  };
  const videoSchemas = videos.map((video) =>
    buildVideoObjectSchema(video, {
      origin,
      pageUrl: canonicalUrl,
      uploadDate: post.publishedAt,
    }),
  );
  const structuredData =
    videoSchemas.length > 0 ? [blogPostingSchema, ...videoSchemas] : blogPostingSchema;

  // The page's own "# Title" moves into the header band; the Markdown twin keeps it in place.
  const [heading, title = post.title] = /^\s*# (.+)\r?\n/.exec(post.body) ?? [""];
  const morePosts = allBlogPosts().filter((other) => other.slug !== post.slug);
  const primaryTag = post.tags[0] ?? "Engineering";
  const contentWidth = hasVideos ? "max-w-5xl" : "max-w-3xl";

  return (
    <main>
      <JsonLd data={structuredData} />

      <PageHeader
        title={<span className="block break-words text-3xl sm:text-4xl">{title}</span>}
        icon="docs"
        width={contentWidth}
        above={
          <p className="flex flex-wrap items-center gap-1.5">
            <Link href="/blog" className="font-medium underline underline-offset-4">
              Blog
            </Link>
            <span aria-hidden="true">/</span>
            <span>{primaryTag}</span>
          </p>
        }
      >
        <p className="text-pretty">{post.description}</p>
        {/* Patch stands on the edge of the band, next to the text. Narrower screens have no room. */}
        {hasVideos ? (
          <Live watch idle cues className="absolute right-4 bottom-0 size-52 max-lg:hidden" />
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-on-ground">
          <time dateTime={post.publishedAt}>{formatPublishedDate(post.publishedAt)}</time>
          <span aria-hidden="true">·</span>
          <span>{post.readingTime}</span>
          <span aria-hidden="true">·</span>
          <span>By {post.author}</span>
        </div>
        {post.tags.length > 0 ? (
          <ul aria-label="Article tags" className="mt-3 flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <li
                key={tag}
                className="rounded-full border border-on-ground/20 bg-paper px-2.5 py-0.5 text-xs font-medium text-on-paper"
              >
                {tag}
              </li>
            ))}
          </ul>
        ) : null}
      </PageHeader>

      <div className={cn("mx-auto flex flex-col gap-12 px-4 py-10", contentWidth)}>
        {hasVideos ? <BlogVideoShowcase videos={videos} pageUrl={canonicalUrl} /> : null}

        <article className="min-w-0 max-w-3xl">
          <div className="min-w-0 [&_:not(pre)>code]:break-words">
            <Markdown>{post.body.slice(heading.length)}</Markdown>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground">
            <a
              href={`/blog/${post.slug}.md`}
              className="font-medium underline underline-offset-4 hover:text-foreground"
            >
              View as Markdown
            </a>
            <Link
              href="/blog"
              className="font-medium underline underline-offset-4 hover:text-foreground"
            >
              Back to all articles
            </Link>
          </div>
        </article>

        <section
          aria-labelledby="try-it-live"
          className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-muted p-6"
        >
          <h2 id="try-it-live" className="font-display text-2xl">
            Try it live
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Inspect zero-row model requests in the AI SDK starter, run live validator refusals in
            the Analytics Workbench, or map your own browser-only CSV/JSON in Studio.
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-sm font-medium">
            <Link
              href="/examples/workbench"
              className="rounded-md bg-primary px-4 py-2 text-primary-foreground transition-opacity hover:opacity-90"
            >
              Analytics Workbench
            </Link>
            <Link
              href="/examples/ai-sdk-starter"
              className="rounded-md border border-border bg-card px-4 py-2 text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              AI SDK starter
            </Link>
            <Link
              href="/playground"
              className="rounded-md border border-border bg-card px-4 py-2 text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              Open Studio
            </Link>
            <Link
              href="/docs"
              className="rounded-md border border-border bg-card px-4 py-2 text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              Docs
            </Link>
          </div>
        </section>

        <nav aria-labelledby="more-from-blog" className="flex min-w-0 flex-col gap-4">
          <h2 id="more-from-blog" className="font-display text-2xl">
            More from the blog
          </h2>
          <ul className="grid grid-cols-1 gap-4">
            {morePosts.map((other) => (
              <li key={other.slug}>
                <Link
                  href={blogHref(other.slug)}
                  className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-card p-4 text-card-foreground transition-colors hover:border-ring/60 hover:bg-accent/40"
                >
                  <span className="text-xs text-muted-foreground">
                    {formatPublishedDate(other.publishedAt)} · {other.readingTime}
                  </span>
                  <span className="font-semibold text-foreground">{other.title}</span>
                  <span className="text-sm text-muted-foreground">{other.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </main>
  );
}
