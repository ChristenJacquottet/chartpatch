import type { IconName } from "@/lib/brand/art";

/** One-line value proposition shared by page metadata, the footer, and llms.txt. */
export const SITE_TAGLINE = "Anti-hallucination chart blocks for AI chat and dashboards.";

export const SITE_DESCRIPTION =
  "Open-source, copy-and-own React chart blocks for AI chat and dashboards, built on shadcn/ui and Recharts with adapters for the Vercel AI SDK and assistant-ui. Typed, validated data contracts keep rows away from the model, so a chart can only show numbers your server returned.";

export const GITHUB_URL = "https://github.com/christenjacquottet/chartpatch";

export interface Destination {
  href: string;
  label: string;
  /** One line for the Explore menu and the home page. */
  blurb: string;
  icon: IconName;
}

/** Everything behind the home page, in header order. Header, menus, footer, and home all use it. */
export const DESTINATIONS: Destination[] = [
  { href: "/docs", label: "Docs", blurb: "Install, adapters, MCP, theming", icon: "docs" },
  { href: "/charts", label: "Gallery", blurb: "Fourteen charts in every variant", icon: "gallery" },
  {
    href: "/blocks",
    label: "Blocks",
    blurb: "Workbench, dashboard, answer card, and chat",
    icon: "blocks",
  },
  { href: "/playground", label: "Studio", blurb: "Map fields and copy the spec", icon: "studio" },
  { href: "/examples/chat", label: "Chat", blurb: "Ask a question, get a chart", icon: "ask" },
  {
    href: "/examples/dashboard",
    label: "Dashboard",
    blurb: "KPIs, a trend, and a server-side filter",
    icon: "dashboard",
  },
  {
    href: "/examples/workbench",
    label: "Workbench",
    blurb: "AI + dashboard split view and Prompt Inspector",
    icon: "restyle",
  },
  {
    href: "/docs/agents",
    label: "Agents",
    blurb: "Setup, MCP Apps, and schemas for coding agents",
    icon: "agents",
  },
];

/** The destination a path belongs to: the longest match, so /docs/agents is Agents, not Docs. */
export function currentDestination(pathname: string): Destination | undefined {
  return DESTINATIONS.filter((d) => pathname === d.href || pathname.startsWith(`${d.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}
