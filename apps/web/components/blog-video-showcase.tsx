import { ArrowUpRight, MonitorPlay } from "lucide-react";
import Link from "next/link";
import type * as React from "react";
import { BlogVideoPlayer, TrackedDownloadLink } from "@/components/blog-video-controls";
import { Face } from "@/components/brand/art";
import { CopyButton } from "@/components/copy-button";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import {
  type BlogVideo,
  type BlogVideoPlatform,
  PLATFORM_LABELS,
  postText,
  shareHref,
} from "@/lib/blog-videos";
import { LINKEDIN, X, YOUTUBE_SHORTS } from "@/lib/logos";
import { cn } from "@/lib/utils";

const GLYPHS: Record<BlogVideoPlatform, React.ReactNode> = {
  demo: <MonitorPlay className="size-5" aria-hidden="true" />,
  x: <Logo art={X} className="size-4" />,
  shorts: <Logo art={YOUTUBE_SHORTS} className="size-5" />,
  linkedin: <Logo art={LINKEDIN} className="size-4" />,
};

/** One surface for every card in the grid: soft fill, hairline border. */
const card = "rounded-2xl border border-foreground/10 bg-foreground/[0.03]";

/**
 * A post and its clip, laid out the way the platform would. Nothing here was posted, so there are
 * no reaction counts: the footer holds what the file is and what you can do with it.
 */
function PostCard({
  video,
  pageUrl,
  className,
}: {
  video: BlogVideo;
  pageUrl: string;
  className?: string;
}) {
  const share = shareHref(video, pageUrl);
  const headingId = `${video.id}-title`;

  return (
    <article
      id={video.id}
      aria-labelledby={headingId}
      className={cn(card, "flex min-w-0 scroll-mt-20 flex-col gap-3 p-3", className)}
    >
      <header className="flex items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ground ring-1 ring-foreground/10">
          <Face className="size-6" aria-hidden="true" />
        </span>
        <p className="min-w-0 flex-1 text-sm leading-tight">
          <span className="block truncate font-semibold">Chartpatch</span>
          <span className="block truncate text-xs text-muted-foreground">
            {PLATFORM_LABELS[video.platform]} · {video.aspect.replace("/", ":")}
          </span>
        </p>
        <span className="mr-1 text-muted-foreground">{GLYPHS[video.platform]}</span>
      </header>

      <div className="flex flex-col gap-2 text-sm leading-relaxed text-pretty">
        <h3 id={headingId} className="font-semibold text-balance">
          {video.title}
        </h3>
        <p className="whitespace-pre-line">{video.post}</p>
        <p className="font-medium text-ring">chartpatch.dev</p>
      </div>

      <BlogVideoPlayer video={video} />

      <footer className="mt-auto flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground tabular-nums">
            {video.duration} · {video.resolution} · {video.fileSize}
          </p>
          <TrackedDownloadLink video={video} />
        </div>
        <div className="flex items-center gap-1 border-t border-foreground/10 pt-2">
          <CopyButton
            text={postText(video)}
            label="Copy post"
            variant="default"
            className="max-sm:h-11"
          />
          {share ? (
            <Button asChild size="sm" variant="ghost" className="max-sm:h-11">
              <a href={share} target="_blank" rel="noopener noreferrer">
                Share
                <span className="sr-only"> on {PLATFORM_LABELS[video.platform]} in a new tab</span>
                <ArrowUpRight aria-hidden="true" />
              </a>
            </Button>
          ) : (
            <CopyButton text={`${pageUrl}#${video.id}`} label="Copy link" className="max-sm:h-11" />
          )}
        </div>
      </footer>
    </article>
  );
}

function Tile({
  title,
  className,
  children,
}: {
  title: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex min-w-0 flex-1 flex-col justify-between gap-4 rounded-2xl border border-transparent p-4 dark:border-foreground/10",
        className,
      )}
    >
      <h3 className="font-display text-xl text-balance lg:text-2xl">{title}</h3>
      {children}
    </li>
  );
}

/** The whole pitch, readable before the trailer ends: one claim and its evidence per tile. */
function Pitch() {
  return (
    <ul aria-label="What Chartpatch does" className="flex flex-col gap-3 sm:max-lg:flex-row">
      <Tile title="The model never sees a row" className="bg-slab text-on-slab">
        {/* Pixelify Sans is for what the model sees, and nothing else (docs/brand.md). */}
        <p className="flex flex-col items-start gap-1.5 font-(family-name:--font-pixelify) text-sm leading-tight text-on-slab-soft [font-variant-ligatures:none]">
          <span>
            fields: <span className="text-on-slab">month, region, revenue</span>
          </span>
          <span>
            rowCount: <span className="text-on-slab">36</span>
          </span>
          <span className="bg-patch px-2 py-1 text-2xl text-on-patch">rows: 0</span>
        </p>
      </Tile>
      <Tile title="Misleading charts bounce" className="bg-pop text-on-pop">
        <div className="flex flex-col items-start gap-3">
          <span className="-rotate-3 rounded-md border-2 border-(--stamp) bg-(--paper) px-2 py-0.5 font-display text-lg text-(--stamp) uppercase">
            Refused
          </span>
          <p className="text-sm text-pretty">
            Your server checks every chart and says what is wrong. The model fixes its own work.
          </p>
        </div>
      </Tile>
      <Tile title="The code is yours" className="bg-ground text-on-ground">
        <div className="flex flex-col gap-3 text-sm">
          <code className="font-mono text-xs">
            <span className="inline-block">components/chartpatch/</span>
            <span className="inline-block">bar-basic/bar-basic.tsx</span>
          </code>
          <p className="text-pretty">
            shadcn copies the block into your repo. It’s Recharts, so{" "}
            <Link href="/charts" className="font-medium underline underline-offset-4">
              pick one
            </Link>{" "}
            and edit it.
          </p>
        </div>
      </Tile>
    </ul>
  );
}

/**
 * The launch videos as a grid of posts. On wide screens the bottom row splits its width 16:9:9, so
 * a square clip and two vertical ones stand equally tall at their true proportions, and the top row
 * shares its last column line. 6.375rem is two gaps plus three cards' padding and borders, and
 * 1.625rem is one card's.
 */
export function BlogVideoShowcase({
  videos,
  pageUrl,
}: {
  videos: readonly BlogVideo[];
  pageUrl: string;
}) {
  const [trailer, ...cuts] = videos;
  if (!trailer) return null;

  return (
    <section aria-labelledby="video-showcase-heading" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 id="video-showcase-heading" className="font-display text-2xl sm:text-3xl">
          Four films, cut to fit
        </h2>
        <p className="max-w-2xl text-sm text-pretty text-muted-foreground">
          Sound on: Patch does the talking. Play one here, copy its post, or take the MP4.
        </p>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[calc((100%-6.375rem)*16/34+1.625rem)_calc((100%-6.375rem)*9/34+1.625rem)_minmax(0,1fr)]">
        <PostCard video={trailer} pageUrl={pageUrl} className="sm:col-span-2" />
        <div className="flex min-w-0 flex-col sm:max-lg:col-span-2 [&>ul]:flex-1">
          <Pitch />
        </div>
        {cuts.map((video) => (
          <PostCard
            key={video.id}
            video={video}
            pageUrl={pageUrl}
            className={cn(
              // Header, words, clip, and footer line up across the row.
              "lg:row-span-4 lg:grid lg:grid-cols-[minmax(0,1fr)] lg:grid-rows-subgrid",
              // On a tablet the square clip sits beside its words instead of filling the screen.
              video.aspect === "1/1" &&
                "sm:max-lg:col-span-2 sm:max-lg:grid sm:max-lg:grid-cols-2 sm:max-lg:grid-rows-[auto_1fr_auto] sm:max-lg:[&>fieldset]:col-start-2 sm:max-lg:[&>fieldset]:row-span-3 sm:max-lg:[&>fieldset]:row-start-1",
            )}
          />
        ))}
      </div>
    </section>
  );
}
