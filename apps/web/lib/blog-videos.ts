export type BlogVideoAspect = "16/9" | "9/16" | "1/1";

export interface BlogVideo {
  id: string;
  title: string;
  subtitle: string;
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
  channel: string;
  fileSize: string;
  downloadFilename: string;
  description: string;
}

export const WATCH_PATCH_VIDEOS_SLUG = "watch-patch-catch-chart-crimes";

export const BLOG_VIDEOS_BY_SLUG: Readonly<Record<string, readonly BlogVideo[]>> = {
  [WATCH_PATCH_VIDEOS_SLUG]: [
    {
      id: "launch-hero-16x9",
      title: "The model wears the patch — Launch Trailer",
      subtitle: "Zero-row AI boundary, live chart refusals, copy-and-own blocks, and 50K Canvas",
      src: "/videos/03-linkedin-x-launch-hero-16x9.mp4",
      poster: "/videos/posters/03-linkedin-x-launch-hero-16x9.png",
      captions: "/videos/captions/03-linkedin-x-launch-hero-16x9.vtt",
      aspect: "16/9",
      resolution: "1920×1080",
      width: 1920,
      height: 1080,
      duration: "29.4s",
      isoDuration: "PT29S",
      channel: "LinkedIn / X / YouTube",
      fileSize: "8.8 MB",
      downloadFilename: "03-linkedin-x-launch-hero-16x9.mp4",
      description:
        "Full widescreen launch trailer, narrated by Patch: your model picks the chart from field metadata while your server keeps every row, bad specs like donut-not-additive bounce back for automatic repair, edits redraw with zero refetch, and opt-in Apache ECharts renders 50,000 points on Canvas.",
    },
    {
      id: "five-chart-crimes-1x1",
      title: "5 chart crimes your AI keeps committing",
      subtitle: "Five analytical and privacy failures refused before a pixel renders",
      src: "/videos/04-social-five-chart-crimes-1x1.mp4",
      poster: "/videos/posters/04-social-five-chart-crimes-1x1.png",
      captions: "/videos/captions/04-social-five-chart-crimes-1x1.vtt",
      aspect: "1/1",
      resolution: "1080×1080",
      width: 1080,
      height: 1080,
      duration: "20.1s",
      isoDuration: "PT20S",
      channel: "LinkedIn / X Square",
      fileSize: "6.1 MB",
      downloadFilename: "04-social-five-chart-crimes-1x1.mp4",
      description:
        "Patch calls out five real refusals, one stamp each, from @chartpatch/core and chartTool(): a donut of averages (donut-not-additive), stacked percentages (stack-not-additive), silent duplicate-key summing (duplicate-keys), double-counted waterfall totals (waterfall-role-required), and customer rows blocked from LLM prompts.",
    },
    {
      id: "donut-of-averages-9x16",
      title: "Your AI just lied on your revenue chart",
      subtitle: "Donut of averages caught with donut-not-additive and repaired to bars",
      src: "/videos/01-tiktok-donut-of-averages-9x16.mp4",
      poster: "/videos/posters/01-tiktok-donut-of-averages-9x16.png",
      captions: "/videos/captions/01-tiktok-donut-of-averages-9x16.vtt",
      aspect: "9/16",
      resolution: "1080×1920",
      width: 1080,
      height: 1920,
      duration: "20s",
      isoDuration: "PT20S",
      channel: "TikTok / Reels / Shorts",
      fileSize: "6.0 MB",
      downloadFilename: "01-tiktok-donut-of-averages-9x16.mp4",
      description:
        "Patch talks you through an average-revenue donut request: validateChart() stamps REFUSED with CHART_INVALID (donut-not-additive), and the model repairs the spec to a vertical bar chart while receiving zero data rows.",
    },
    {
      id: "zero-row-privacy-9x16",
      title: "Stop sending database rows to OpenAI",
      subtitle: "What the model sees (rows: 0) vs. what your user sees, across any SDK",
      src: "/videos/02-tiktok-zero-row-privacy-9x16.mp4",
      poster: "/videos/posters/02-tiktok-zero-row-privacy-9x16.png",
      captions: "/videos/captions/02-tiktok-zero-row-privacy-9x16.vtt",
      aspect: "9/16",
      resolution: "1080×1920",
      width: 1080,
      height: 1920,
      duration: "19.2s",
      isoDuration: "PT19S",
      channel: "TikTok / Reels / Shorts",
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
