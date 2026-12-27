import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { BlogVideo } from "@/lib/blog-videos";
import { cn } from "@/lib/utils";

const ASPECT_LABELS: Record<BlogVideo["aspect"], string> = {
  "16/9": "16:9 Widescreen",
  "1/1": "1:1 Square",
  "9/16": "9:16 Vertical",
};

function VideoMetaBadges({ video }: { video: BlogVideo }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant="default">{video.channel}</Badge>
      <Badge variant="secondary">{ASPECT_LABELS[video.aspect]}</Badge>
      <Badge variant="outline">{video.resolution}</Badge>
      <Badge variant="outline">{video.duration}</Badge>
    </div>
  );
}

function VideoPlayer({ video }: { video: BlogVideo }) {
  return (
    <video
      controls
      playsInline
      preload="metadata"
      poster={video.poster}
      aria-label={`${video.title} (${video.channel}, ${video.resolution}, ${video.duration})`}
      className="block h-full w-full object-contain"
    >
      <source src={video.src} type="video/mp4" />
      <track kind="captions" src={video.captions} srcLang="en" label="English" />
    </video>
  );
}

function DownloadLink({ video, className }: { video: BlogVideo; className?: string }) {
  return (
    <a
      href={video.src}
      download={video.downloadFilename}
      aria-label={`Download MP4: ${video.title} (${video.fileSize})`}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      <Download className="size-4 shrink-0" aria-hidden="true" />
      <span>Download MP4</span>
    </a>
  );
}

function HeroVideoCard({ video }: { video: BlogVideo }) {
  return (
    <article
      id={video.id}
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm"
    >
      <div className="flex flex-col gap-3 border-b border-border bg-muted/60 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <VideoMetaBadges video={video} />
          <span className="font-mono text-xs text-muted-foreground">
            H.264 MP4 · {video.fileSize}
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-2xl text-balance sm:text-3xl">{video.title}</h3>
          <p className="text-sm text-muted-foreground">{video.subtitle}</p>
        </div>
      </div>

      <div className="bg-slab p-2 sm:p-3">
        <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slab">
          <VideoPlayer video={video} />
        </div>
      </div>

      <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="max-w-2xl text-pretty text-sm leading-relaxed text-muted-foreground">
          {video.description}
        </p>
        <DownloadLink video={video} className="w-full sm:w-auto" />
      </div>
    </article>
  );
}

function SocialVideoCard({ video }: { video: BlogVideo }) {
  const isVertical = video.aspect === "9/16";
  const isSquare = video.aspect === "1/1";

  return (
    <article
      id={video.id}
      className={cn(
        "flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm",
        isSquare && "md:col-span-2 lg:col-span-1",
      )}
    >
      <div className="flex flex-col gap-2.5 border-b border-border bg-muted/60 p-4">
        <VideoMetaBadges video={video} />
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-xl text-balance">{video.title}</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">{video.subtitle}</p>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center bg-ground/35 p-4 dark:bg-slab/60">
        {isVertical ? (
          <div className="mx-auto w-full max-w-[260px] rounded-[1.75rem] border-4 border-slab bg-slab p-1.5 shadow-md dark:border-border">
            <div className="relative aspect-[9/16] w-full overflow-hidden rounded-[1.2rem] bg-slab">
              <VideoPlayer video={video} />
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl border-2 border-slab bg-slab p-1 shadow-md dark:border-border">
            <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-slab">
              <VideoPlayer video={video} />
            </div>
          </div>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-3 border-t border-border p-4">
        <p className="text-pretty text-xs leading-relaxed text-muted-foreground">
          {video.description}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="font-mono text-xs text-muted-foreground">MP4 · {video.fileSize}</span>
          <DownloadLink video={video} />
        </div>
      </div>
    </article>
  );
}

export function BlogVideoShowcase({ videos }: { videos: readonly BlogVideo[] }) {
  if (videos.length === 0) return null;

  const heroVideos = videos.filter((video) => video.aspect === "16/9");
  const socialVideos = videos.filter((video) => video.aspect !== "16/9");

  return (
    <section aria-labelledby="video-showcase-heading" className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="video-showcase-heading" className="font-display text-2xl sm:text-3xl">
            Watch &amp; download all {videos.length} launch videos
          </h2>
          <span className="font-mono text-xs text-muted-foreground">
            30 fps · H.264 High · AAC stereo · Patch VO, SFX &amp; music
          </span>
        </div>
        <p className="max-w-3xl text-pretty text-sm leading-relaxed text-muted-foreground">
          Turn your sound on: Patch does the talking. Play any cut right here, with captions if you
          want them, or download the original MP4 for social posts, team demos, or decks. Every clip
          is sized for its native frame with zero cropping.
        </p>
      </div>

      {heroVideos.map((video) => (
        <HeroVideoCard key={video.id} video={video} />
      ))}

      {socialVideos.length > 0 ? (
        <div className="grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {socialVideos.map((video) => (
            <SocialVideoCard key={video.id} video={video} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
