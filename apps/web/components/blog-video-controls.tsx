"use client";

import { Download } from "lucide-react";
import * as React from "react";
import { captureEvent } from "@/lib/analytics";
import type { BlogVideo } from "@/lib/blog-videos";
import { cn } from "@/lib/utils";

/** Client video wrapper emitting `video_played` at most once per video per page load. */
export function TrackedVideoPlayer({ video }: { video: BlogVideo }) {
  const played = React.useRef(false);

  return (
    <video
      controls
      playsInline
      preload="metadata"
      poster={video.poster}
      aria-label={`${video.title} (${video.channel}, ${video.resolution}, ${video.duration})`}
      className="block h-full w-full object-contain"
      onPlay={() => {
        if (played.current) return;
        played.current = true;
        captureEvent("video_played", { videoId: video.id });
      }}
    >
      <source src={video.src} type="video/mp4" />
      <track kind="captions" src={video.captions} srcLang="en" label="English" />
    </video>
  );
}

/** Client download link wrapper emitting `video_downloaded` with only the static `videoId`. */
export function TrackedDownloadLink({
  video,
  className,
}: {
  video: BlogVideo;
  className?: string;
}) {
  return (
    <a
      href={video.src}
      download={video.downloadFilename}
      aria-label={`Download MP4: ${video.title} (${video.fileSize})`}
      onClick={() => captureEvent("video_downloaded", { videoId: video.id })}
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
