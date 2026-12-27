import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { getBlogPost } from "@/lib/blog";
import { BLOCKS, EXAMPLES } from "@/lib/examples";
import { registryOrigin } from "@/lib/install";
import { chartPageMarkdown } from "@/lib/markdown-pages";

const contentDir = path.resolve(process.cwd(), "content/docs");
const repoDocs = path.resolve(process.cwd(), "../../docs");

export interface DocPage {
  slug: string;
  title: string;
  description: string;
  body: string;
}

/**
 * Docs pages, in navigation order. `agents` is the repository's docs/agent-guide.md. The
 * experimental adapter page comes last: it is optional and not part of the v0.1 packages.
 */
export const DOC_ORDER = [
  "",
  "concepts",
  "data-contracts",
  "adapters",
  "caching",
  "bi-features",
  "theming",
  "accessibility",
  "ai-chat",
  "agents",
  "mcp",
  "troubleshooting",
  "privacy",
  "echarts",
  "thoughtspot",
];

/**
 * Pages about optional, workspace-private preview packages and experimental integrations;
 * llms.txt lists them under "Optional".
 */
export const OPTIONAL_DOCS: readonly string[] = [
  "caching",
  "bi-features",
  "echarts",
  "thoughtspot",
];

function parse(slug: string, raw: string): DocPage {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  const meta: Record<string, string> = {};
  for (const line of (m?.[1] ?? "").split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return {
    slug,
    title: meta.title ?? slug,
    description: meta.description ?? "",
    body: m ? raw.slice(m[0].length) : raw,
  };
}

export function getDoc(slug: string): DocPage | null {
  const file =
    slug === "agents"
      ? path.join(repoDocs, "agent-guide.md")
      : path.join(contentDir, `${slug || "index"}.md`);
  if (!DOC_ORDER.includes(slug) || !existsSync(file)) return null;
  // The checked-in Markdown has usable production install URLs for readers on GitHub.
  const raw = readFileSync(file, "utf8")
    .replaceAll("https://chartpatch.dev/r/", () => `${registryOrigin()}/r/`)
    .replaceAll("https://chartpatch.vercel.app/r/", () => `${registryOrigin()}/r/`);
  return parse(slug, raw);
}

export function allDocs(): DocPage[] {
  void readdirSync(contentDir);
  return DOC_ORDER.map((s) => getDoc(s)).filter((d): d is DocPage => d !== null);
}

export function docHref(slug: string) {
  return slug ? `/docs/${slug}` : "/docs";
}

/** Markdown for any page with a twin: docs pages, gallery detail pages, and blog posts. */
export function markdownFor(pathname: string): string | null {
  const parts = pathname.replace(/^\/+|\/+$/g, "").split("/");
  if (parts[0] === "docs") {
    const doc = getDoc(parts.slice(1).join("/"));
    return doc ? doc.body : null;
  }
  if (parts[0] === "charts" && parts[1] && (BLOCKS as readonly string[]).includes(parts[1])) {
    return chartPageMarkdown(EXAMPLES[parts[1] as (typeof BLOCKS)[number]]);
  }
  if (parts[0] === "blog" && parts[1] && parts.length === 2) {
    const post = getBlogPost(parts[1]);
    return post ? post.body : null;
  }
  return null;
}
