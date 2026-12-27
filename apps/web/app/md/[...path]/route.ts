import { BLOG_SLUGS } from "@/lib/blog";
import { DOC_ORDER, markdownFor } from "@/lib/docs";
import { BLOCKS } from "@/lib/examples";

export const dynamic = "force-static";

export function generateStaticParams() {
  return [
    ...DOC_ORDER.map((s) => ({ path: ["docs", s || "index"] })),
    ...BLOCKS.map((b) => ({ path: ["charts", b] })),
    ...BLOG_SLUGS.map((slug) => ({ path: ["blog", slug] })),
  ];
}

/** Markdown twins: `/docs/<page>.md`, `/charts/<slug>.md`, and `/blog/<slug>.md` are rewritten here. */
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const parts = (await params).path;
  const pathname = parts[0] === "docs" && parts[1] === "index" ? "/docs" : `/${parts.join("/")}`;
  const md = markdownFor(pathname);
  if (md === null) return new Response("Not found\n", { status: 404 });
  return new Response(md, { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
