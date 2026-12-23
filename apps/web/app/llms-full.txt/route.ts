import { allDocs } from "@/lib/docs";
import { BLOCKS, EXAMPLES } from "@/lib/examples";
import { chartPageMarkdown } from "@/lib/markdown-pages";

export const dynamic = "force-static";

export function GET() {
  const body = [
    "# Chartpatch documentation",
    "",
    ...allDocs().map((d) => d.body.trim()),
    ...BLOCKS.map((b) => chartPageMarkdown(EXAMPLES[b]).trim()),
    "",
  ].join("\n\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
