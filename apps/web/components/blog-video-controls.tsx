"use client";

import { Captions, Download, Maximize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import * as React from "react";
import { captureEvent } from "@/lib/analytics";
import type { BlogVideo } from "@/lib/blog-videos";
import { cn } from "@/lib/utils";

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function DeckButton({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-on-slab-soft transition-colors hover:text-on-slab focus-visible:outline-2 focus-visible:outline-patch aria-pressed:text-patch max-sm:size-11 [&_svg]:size-4",
        className,
      )}
      {...props}
    />
  );
}

/**
 * A clip in its true proportions, with the controls on a deck below it: nothing ever covers the
 * picture, which has its own type along the bottom. Starting one clip pauses the others, because
 * they all talk. Emits `video_played` at most once per video per page load.
 */
export function BlogVideoPlayer({ video, className }: { video: BlogVideo; className?: string }) {
  const frame = React.useRef<HTMLFieldSetElement>(null);
  const media = React.useRef<HTMLVideoElement>(null);
  const counted = React.useRef(false);
  const [playing, setPlaying] = React.useState(false);
  const [started, setStarted] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [captions, setCaptions] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [time, setTime] = React.useState(0);
  const length = Number.parseFloat(video.duration);

  // `timeupdate` fires four times a second, which makes the bar stutter.
  React.useEffect(() => {
    if (!playing) return;
    let frameId = requestAnimationFrame(function tick() {
      setTime(media.current?.currentTime ?? 0);
      frameId = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frameId);
  }, [playing]);

  async function toggle() {
    const clip = media.current;
    if (!clip) return;
    if (!clip.paused) {
      clip.pause();
      return;
    }
    for (const other of document.querySelectorAll("video")) if (other !== clip) other.pause();
    try {
      await clip.play();
    } catch (error) {
      // Pausing right after pressing play also rejects. Only a file it cannot decode is a failure.
      if (error instanceof DOMException && error.name === "NotSupportedError") setFailed(true);
    }
  }

  function seek(to: number) {
    if (media.current) media.current.currentTime = to;
    setTime(to);
  }

  function toggleCaptions() {
    const track = media.current?.textTracks[0];
    if (track) track.mode = captions ? "hidden" : "showing";
    setCaptions(!captions);
  }

  function openFullscreen() {
    // iPhones only let the video itself go full screen.
    const clip = media.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (frame.current?.requestFullscreen) void frame.current.requestFullscreen();
    else clip?.webkitEnterFullscreen?.();
  }

  return (
    <fieldset
      ref={frame}
      aria-label={`Player: ${video.title}`}
      className={cn(
        "m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-foreground/10 bg-slab p-0 text-on-slab [&:fullscreen]:rounded-none [&:fullscreen]:border-0",
        className,
      )}
    >
      <div
        className="relative w-full [fieldset:fullscreen>&]:min-h-0 [fieldset:fullscreen>&]:flex-1"
        style={{ aspectRatio: video.aspect }}
      >
        {/* A click on the picture is a shortcut. The keyboard has Play on the deck below. */}
        <video
          ref={media}
          playsInline
          preload="metadata"
          poster={video.poster}
          aria-label={`${video.title} (${video.resolution}, ${video.duration})`}
          className="block size-full cursor-pointer object-contain"
          onClick={toggle}
          onPlay={() => {
            setPlaying(true);
            setStarted(true);
            if (counted.current) return;
            counted.current = true;
            captureEvent("video_played", { videoId: video.id });
          }}
          onPause={() => setPlaying(false)}
          onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
        >
          <source src={video.src} type="video/mp4" />
          <track kind="captions" src={video.captions} srcLang="en" label="English" />
        </video>
        {started ? null : (
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute bottom-2.5 left-2.5 grid size-12 place-items-center rounded-full border-2 border-on-patch bg-patch text-on-patch",
              // On a phone the wide poster has type in this corner.
              video.aspect === "16/9" && "max-sm:right-2 max-sm:left-auto max-sm:size-9",
            )}
          >
            <Play className="ml-0.5 size-5 fill-current" />
          </span>
        )}
      </div>

      <div className="flex flex-col px-1.5 pt-1.5 pb-1">
        <input
          type="range"
          aria-label="Seek"
          aria-valuetext={`${Math.floor(time)} of ${Math.floor(length)} seconds`}
          min={0}
          max={length}
          step={0.1}
          value={Math.min(time, length)}
          onChange={(event) => seek(Number(event.target.value))}
          style={{ "--at": `${(Math.min(time, length) / length) * 100}%` } as React.CSSProperties}
          className="mx-1.5 h-4 cursor-pointer appearance-none rounded-full bg-transparent bg-[linear-gradient(to_right,var(--patch)_var(--at),var(--on-slab-soft)_var(--at))] bg-[length:100%_3px] bg-center bg-no-repeat focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-patch [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-patch [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-patch"
        />
        <div className="flex items-center">
          <DeckButton aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
            {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
          </DeckButton>
          <span className="mr-auto pl-0.5 font-mono text-xs whitespace-nowrap text-on-slab-soft tabular-nums">
            {clock(time)} / {clock(length)}
          </span>
          <DeckButton aria-label="Captions" aria-pressed={captions} onClick={toggleCaptions}>
            <Captions />
          </DeckButton>
          <DeckButton
            aria-label="Mute"
            aria-pressed={muted}
            onClick={() => {
              if (media.current) media.current.muted = !muted;
            }}
          >
            {muted ? <VolumeX /> : <Volume2 />}
          </DeckButton>
          <DeckButton aria-label="Full screen" onClick={openFullscreen}>
            <Maximize />
          </DeckButton>
        </div>
        {failed ? (
          <p role="alert" className="px-1.5 pb-1.5 text-xs">
            This browser can’t play the clip. Download the MP4 instead.
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}

/** Emits `video_downloaded` with only the static `videoId`. */
export function TrackedDownloadLink({ video }: { video: BlogVideo }) {
  return (
    <a
      href={video.src}
      download={video.downloadFilename}
      aria-label={`Download MP4: ${video.title} (${video.fileSize})`}
      title={`Download MP4 (${video.fileSize})`}
      onClick={() => captureEvent("video_downloaded", { videoId: video.id })}
      className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring max-sm:size-11"
    >
      <Download className="size-4" aria-hidden="true" />
    </a>
  );
}
