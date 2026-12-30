import type { IconName } from "@/lib/brand/art";
import { calLink } from "@/lib/cal-embed";

/** The home headline, shared by the footer and the home social card. */
export const SITE_TAGLINE = "The UI kit for AI analytics & BI.";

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

export type ExampleGroupId = "ask" | "explore" | "ship";

export interface ExampleEntry extends Destination {
  group: ExampleGroupId;
  /** One-sentence description shown on the /examples index cards. */
  summary: string;
}

export interface ExampleGroup {
  id: ExampleGroupId;
  label: string;
  description: string;
  items: ExampleEntry[];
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
  {
    href: "/examples",
    label: "Examples",
    blurb: "Six live demos across ask, explore, and ship",
    icon: "dashboard",
  },
  {
    href: "/docs/agents",
    label: "Agents",
    blurb: "Setup, MCP Apps, and schemas for coding agents",
    icon: "agents",
  },
  {
    href: "/cloud",
    label: "Cloud",
    blurb: "Early access: privacy proxy and connectors",
    icon: "no-peeking",
  },
];

/** Where people without a working waitlist, or with a question, can go. Posts there are public. */
export const DISCUSSIONS_URL = `${GITHUB_URL}/discussions`;

/**
 * The founder's booking page, for example a Cal.com link. Set `NEXT_PUBLIC_FOUNDER_BOOKING_URL`
 * before the build; until then every "Talk to the founder" button leads to the form on /cloud.
 */
export function founderBookingUrl(): string | null {
  // A static read, so Next.js can inline the value in the browser bundle.
  const raw = process.env.NEXT_PUBLIC_FOUNDER_BOOKING_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** `user/event` when the booking page is a Cal.com event, which /cloud can show in place. */
export function founderCalLink(): string | null {
  const url = founderBookingUrl();
  return url ? calLink(url) : null;
}

/** Six interactive examples grouped by job. Shared by the Examples menu, /examples, and footer. */
export const EXAMPLE_GROUPS: ExampleGroup[] = [
  {
    id: "ask",
    label: "Ask",
    description: "Natural-language questions backed by validated schemas and zero-row tool calls.",
    items: [
      {
        group: "ask",
        href: "/examples/chat",
        label: "Chat",
        blurb: "Charts as chat answers",
        summary:
          "Ask a question in a scripted chat, receive an inline answer card, and restyle the chart without refetching.",
        icon: "ask",
      },
      {
        group: "ask",
        href: "/examples/ai-sdk-starter",
        label: "AI SDK starter",
        blurb: "Watch a bad chart get refused",
        summary:
          "Inspect each model request in a two-tool AI SDK loop as a donut of averages gets refused and repaired.",
        icon: "no-peeking",
      },
    ],
  },
  {
    id: "explore",
    label: "Explore",
    description:
      "Interactive boards for drilling, filtering, and editing charts without seeing rows.",
    items: [
      {
        group: "explore",
        href: "/examples/patchboard",
        label: "Patchboard",
        blurb: "Right-click any mark",
        summary:
          "Right-click any mark to drill, exclude, or read its rows, on a tenant-scoped board with goals, pins, and safe exports.",
        icon: "bar",
      },
      {
        group: "explore",
        href: "/examples/workbench",
        label: "Workbench",
        blurb: "Edit a board by asking",
        summary:
          "Pair a multi-panel board with a zero-row presentation assistant, 10-step undo, and five live chart crimes.",
        icon: "restyle",
      },
    ],
  },
  {
    id: "ship",
    label: "Ship",
    description:
      "Production patterns for server-enforced viewer access and high-density canvas plots.",
    items: [
      {
        group: "ship",
        href: "/examples/dashboard",
        label: "Dashboard",
        blurb: "One board, different viewers",
        summary:
          "Switch demo viewers to see server-side access rules and filters run through a governed query gateway.",
        icon: "dashboard",
      },
      {
        group: "ship",
        href: "/examples/high-density",
        label: "High-density",
        blurb: "50,000 points on canvas",
        summary:
          "Stress-test the opt-in ECharts Canvas and SVG engine with sampling disclosure and an exact-value table.",
        icon: "scatter",
      },
    ],
  },
];

export const EXAMPLE_ENTRIES: ExampleEntry[] = EXAMPLE_GROUPS.flatMap((group) => group.items);

/** The destination a path belongs to: the longest match, so /docs/agents is Agents, not Docs. */
export function currentDestination(pathname: string): Destination | undefined {
  return DESTINATIONS.filter((d) => pathname === d.href || pathname.startsWith(`${d.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}

/** The active example entry, if the path matches one of the six example routes. */
export function currentExample(pathname: string): ExampleEntry | undefined {
  return EXAMPLE_ENTRIES.filter(
    (e) => pathname === e.href || pathname.startsWith(`${e.href}/`),
  ).sort((a, b) => b.href.length - a.href.length)[0];
}
