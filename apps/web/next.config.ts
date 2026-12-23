import path from "node:path";
import type { NextConfig } from "next";

const root = path.resolve(import.meta.dirname, "../..");

const nextConfig: NextConfig = {
  // Registry source lives outside the app; it is the canonical block source (SPEC.md §12.1).
  turbopack: { root },
  outputFileTracingRoot: root,
  poweredByHeader: false,
  // Self-contained server output for the single-process live reference (Dockerfile).
  output: process.env.VERCEL ? undefined : "standalone",
  async redirects() {
    const demo = process.env.CHARTPATCH_DEMO_ORIGIN;
    if (!demo) return [];
    const origin = new URL(demo).origin;
    return [{ source: "/examples/chat", destination: `${origin}/examples/chat`, permanent: false }];
  },
  // Markdown twins of docs and gallery pages (SPEC.md §16.1).
  async rewrites() {
    return [{ source: "/:path*.md", destination: "/md/:path*" }];
  },
};

export default nextConfig;
