import Link from "next/link";
import { MobileNav } from "@/components/mobile-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { GITHUB_URL, SITE_TAGLINE } from "@/lib/site";

const NAV = [
  { href: "/docs", label: "Docs" },
  { href: "/charts", label: "Gallery" },
  { href: "/blocks", label: "Blocks" },
  { href: "/playground", label: "Studio" },
  { href: "/examples/chat", label: "Chat" },
  { href: "/examples/dashboard", label: "Dashboard" },
  { href: "/docs/agents", label: "Agents" },
];

/** The inline nav needs about 700 px, so it appears from `md`; below that the menu button does. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="relative mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
        <Link href="/" className="font-semibold tracking-tight">
          Chartpatch
        </Link>
        <nav aria-label="Main" className="-mx-1 hidden min-w-0 flex-1 gap-1 text-sm md:flex">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className="rounded-md px-2 py-1 whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <a
          href={GITHUB_URL}
          className="hidden text-sm text-muted-foreground hover:text-foreground md:inline"
        >
          GitHub
        </a>
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <ThemeToggle />
          <MobileNav items={NAV} />
        </div>
      </div>
    </header>
  );
}

const FOOTER_LINKS = [
  { href: "/docs", label: "Docs" },
  { href: "/charts", label: "Gallery" },
  { href: "/examples/chat", label: "Chat demo" },
  { href: "/examples/dashboard", label: "Dashboard demo" },
];
const footerLink =
  "rounded-md px-1 py-0.5 underline-offset-4 hover:text-foreground hover:underline";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 text-xs text-muted-foreground">
        <p className="text-sm text-foreground">
          <span className="font-medium">Chartpatch.</span> {SITE_TAGLINE} Built on shadcn/ui and
          Recharts, for the Vercel AI SDK and assistant-ui.
        </p>
        <nav aria-label="Footer" className="-mx-1 flex flex-wrap gap-x-1 gap-y-1">
          {FOOTER_LINKS.map((link) => (
            <Link key={link.href} href={link.href} prefetch={false} className={footerLink}>
              {link.label}
            </Link>
          ))}
          {/* A route handler, not a page: a plain link avoids a client-side navigation attempt. */}
          <a href="/llms.txt" className={footerLink}>
            llms.txt
          </a>
          <a href={GITHUB_URL} className={footerLink}>
            GitHub
          </a>
        </nav>
        <p>
          MIT-licensed and independently maintained. Data on this site is synthetic. Product names
          are trademarks of their respective owners; Chartpatch is not affiliated with or endorsed
          by any of them.
        </p>
      </div>
    </footer>
  );
}
