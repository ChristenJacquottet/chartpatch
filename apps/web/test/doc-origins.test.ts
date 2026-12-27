import { afterEach, expect, it, vi } from "vitest";
import { GET as fullDocs } from "../app/llms-full.txt/route";
import { allBlogPosts, BLOG_SLUGS, getBlogPost } from "../lib/blog";
import { getDoc, markdownFor } from "../lib/docs";
import { namespaceSnippet, urlInstallCommand } from "../lib/install";

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["https://preview.example.test///", "https://preview.example.test"],
  ["https://charts.example.org/", "https://charts.example.org"],
  ["", "http://localhost:3000"],
])(
  "uses the registry origin %j throughout the served docs, blog posts, and install commands",
  async (value, origin) => {
    vi.stubEnv("NEXT_PUBLIC_CHARTPATCH_REGISTRY_ORIGIN", value);
    const target = `${origin}/r/{name}.json`;
    for (const slug of ["", "agents", "adapters", "mcp"]) {
      const body = getDoc(slug)!.body;
      if (slug === "" || slug === "agents") expect(body).toContain(target);
      expect(body).not.toContain("chartpatch.vercel.app/r/");
      expect(body).not.toContain("chartpatch.dev/r/");
      expect(markdownFor(`/docs/${slug}`)).toBe(body);
    }
    const posts = allBlogPosts();
    expect(posts.map((p) => p.slug).sort()).toEqual([...BLOG_SLUGS].sort());
    let sawBlogRegistryUrl = false;
    for (const post of posts) {
      const fetched = getBlogPost(post.slug);
      expect(fetched).not.toBeNull();
      expect(fetched!.body).toBe(post.body);
      expect(post.body).not.toContain("chartpatch.vercel.app/r/");
      expect(post.body).not.toContain("chartpatch.dev/r/");
      if (post.body.includes(`${origin}/r/`)) sawBlogRegistryUrl = true;
      expect(markdownFor(`/blog/${post.slug}`)).toBe(post.body);
    }
    expect(sawBlogRegistryUrl).toBe(true);
    const full = await fullDocs().text();
    expect(full).toContain(target);
    expect(full).not.toContain("chartpatch.vercel.app/r/");
    expect(full).not.toContain("chartpatch.dev/r/");
    expect(urlInstallCommand("bar-basic")).toContain(`${origin}/r/bar-basic.json`);
    expect(JSON.parse(namespaceSnippet()).registries["@chartpatch"]).toBe(target);
  },
);
