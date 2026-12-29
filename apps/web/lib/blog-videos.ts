export type BlogVideoAspect = "16/9" | "9/16" | "1/1";

/** Where a cut belongs. The card it sits in is modeled on a post there. */
export type BlogVideoPlatform = "demo" | "x" | "shorts" | "linkedin";

export const PLATFORM_LABELS: Record<BlogVideoPlatform, string> = {
  demo: "Product demo",
  x: "X / Twitter",
  shorts: "Shorts / Reels",
  linkedin: "LinkedIn",
};

export interface BlogVideo {
  id: string;
  /** Also the first line of its post. */
  title: string;
  /** The rest of the post, line breaks included. `postText` adds the address. */
  post: string;
  platform: BlogVideoPlatform;
  src: string;
  poster: string;
  /** WebVTT: what Patch says, and the sounds that matter. */
  captions: string;
  aspect: BlogVideoAspect;
  resolution: string;
  width: number;
  height: number;
  duration: string;
  isoDuration: string;
  fileSize: string;
  downloadFilename: string;
  description: string;
}

export const WATCH_PATCH_VIDEOS_SLUG = "watch-patch-catch-chart-crimes";

export const BLOG_VIDEOS_BY_SLUG: Readonly<Record<string, readonly BlogVideo[]>> = {
  [WATCH_PATCH_VIDEOS_SLUG]: [
    {
      id: "launch-hero-16x9",
      title: "The model wears the patch.",
      platform: "demo",
      post: "The model picks the chart. Your server brings the numbers. A chart that would mislead goes back with the reason, and the model fixes it. Then the code is yours.",
      src: "/videos/03-linkedin-x-launch-hero-16x9.mp4",
      poster: "/videos/posters/03-linkedin-x-launch-hero-16x9.png",
      captions: "/videos/captions/03-linkedin-x-launch-hero-16x9.vtt",
      aspect: "16/9",
      resolution: "1920×1080",
      width: 1920,
      height: 1080,
      duration: "29.4s",
      isoDuration: "PT29S",
      fileSize: "8.8 MB",
      downloadFilename: "03-linkedin-x-launch-hero-16x9.mp4",
      description:
        "Full widescreen launch trailer, narrated by Patch: your model picks the chart from field metadata while your server keeps every row, bad specs like donut-not-additive bounce back for automatic repair, edits redraw with zero refetch, and opt-in Apache ECharts renders 50,000 points on Canvas.",
    },
    {
      id: "five-chart-crimes-1x1",
      title: "5 chart crimes your AI keeps committing",
      platform: "x",
      post: [
        "1. A donut of averages",
        "2. Stacked percentages",
        "3. Two Easts in one bar",
        "4. A waterfall that counts its total twice",
        "5. Customer rows in the prompt",
        "",
        "Chartpatch stops all five before a pixel renders.",
      ].join("\n"),
      src: "/videos/04-social-five-chart-crimes-1x1.mp4",
      poster: "/videos/posters/04-social-five-chart-crimes-1x1.png",
      captions: "/videos/captions/04-social-five-chart-crimes-1x1.vtt",
      aspect: "1/1",
      resolution: "1080×1080",
      width: 1080,
      height: 1080,
      duration: "20.1s",
      isoDuration: "PT20S",
      fileSize: "6.1 MB",
      downloadFilename: "04-social-five-chart-crimes-1x1.mp4",
      description:
        "Patch calls out five real refusals, one stamp each, from @chartpatch/core and chartTool(): a donut of averages (donut-not-additive), stacked percentages (stack-not-additive), silent duplicate-key summing (duplicate-keys), double-counted waterfall totals (waterfall-role-required), and customer rows blocked from LLM prompts.",
    },
    {
      id: "donut-of-averages-9x16",
      title: "Your AI just lied on your revenue chart",
      platform: "shorts",
      post: [
        "It drew a donut of averages. Averages don’t add up to a whole.",
        "",
        "So the validator said no, and said why. The model came back with bars.",
      ].join("\n"),
      src: "/videos/01-tiktok-donut-of-averages-9x16.mp4",
      poster: "/videos/posters/01-tiktok-donut-of-averages-9x16.png",
      captions: "/videos/captions/01-tiktok-donut-of-averages-9x16.vtt",
      aspect: "9/16",
      resolution: "1080×1920",
      width: 1080,
      height: 1920,
      duration: "20s",
      isoDuration: "PT20S",
      fileSize: "6.0 MB",
      downloadFilename: "01-tiktok-donut-of-averages-9x16.mp4",
      description:
        "Patch talks you through an average-revenue donut request: validateChart() stamps REFUSED with CHART_INVALID (donut-not-additive), and the model repairs the spec to a vertical bar chart while receiving zero data rows.",
    },
    {
      id: "zero-row-privacy-9x16",
      title: "Stop sending database rows to the model",
      platform: "linkedin",
      post: [
        "To pick a chart it needs column names, types, and a row count.",
        "",
        "Your server keeps the rows and draws the chart from them. Your user sees every number.",
      ].join("\n"),
      src: "/videos/02-tiktok-zero-row-privacy-9x16.mp4",
      poster: "/videos/posters/02-tiktok-zero-row-privacy-9x16.png",
      captions: "/videos/captions/02-tiktok-zero-row-privacy-9x16.vtt",
      aspect: "9/16",
      resolution: "1080×1920",
      width: 1080,
      height: 1920,
      duration: "19.2s",
      isoDuration: "PT19S",
      fileSize: "6.8 MB",
      downloadFilename: "02-tiktok-zero-row-privacy-9x16.mp4",
      description:
        "Patch, both eyes covered, compares the row-free summary sent to the model (datasetId, field metadata, rowCount, rows: 0) against the live chart, deterministic callouts, and exact table shown to your user—working with Vercel AI SDK, assistant-ui, OpenAI, Anthropic, Gemini, MCP Apps, Postgres, Drizzle, Prisma, DuckDB, Cube, and Metabase.",
    },
  ],
};

export function getBlogVideos(slug: string): readonly BlogVideo[] | undefined {
  return BLOG_VIDEOS_BY_SLUG[slug];
}

/** What “Copy post” puts on the clipboard: exactly the words on the card. */
export function postText(video: BlogVideo): string {
  return [video.title, video.post, "chartpatch.dev"].join("\n\n");
}

/**
 * A plain link that opens the platform's own composer. LinkedIn takes only an address, and Shorts
 * and Reels take neither, so those posts start with “Copy post”.
 */
export function shareHref(video: BlogVideo, pageUrl: string): string | null {
  if (video.platform === "x") {
    return `https://x.com/intent/post?text=${encodeURIComponent(postText(video))}`;
  }
  if (video.platform === "linkedin") {
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageUrl)}`;
  }
  return null;
}

export function buildVideoObjectSchema(
  video: BlogVideo,
  options: { origin: string; pageUrl: string; uploadDate: string },
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: video.title,
    description: video.description,
    thumbnailUrl: [`${options.origin}${video.poster}`],
    uploadDate: `${options.uploadDate}T00:00:00Z`,
    duration: video.isoDuration,
    contentUrl: `${options.origin}${video.src}`,
    embedUrl: `${options.pageUrl}#${video.id}`,
    encodingFormat: "video/mp4",
    width: video.width,
    height: video.height,
    publisher: {
      "@type": "Organization",
      name: "Chartpatch",
      url: options.origin,
    },
  };
}
