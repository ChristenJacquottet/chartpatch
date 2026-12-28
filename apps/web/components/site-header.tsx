import Link from "next/link";
import { LogoFace } from "@/components/brand/logo-face";
import { FooterPeek } from "@/components/footer-peek";
import { GitHubLink } from "@/components/github-link";
import { Logo } from "@/components/logo";
import { SiteNav } from "@/components/site-nav";
import { GITHUB } from "@/lib/logos";
import { DESTINATIONS, EXAMPLE_ENTRIES, SITE_TAGLINE } from "@/lib/site";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 bg-ground text-on-ground">
      <SiteNav />
    </header>
  );
}

const footerLink =
  "inline-block rounded-md py-1.5 underline-offset-4 hover:text-patch hover:underline";

export function SiteFooter() {
  return (
    <footer className="group/footer mt-auto overflow-clip bg-slab text-on-slab">
      <div className="mx-auto flex max-w-7xl flex-col px-4 lg:flex-row lg:gap-16">
        {/* Beside Patch the links move under the text; without it they sit to its right. */}
        <div className="grid flex-1 content-center gap-10 py-14 md:grid-cols-[1.2fr_1fr] lg:group-has-[[data-peek]]/footer:grid-cols-1">
          <div className="flex flex-col items-start gap-4">
            <p
              data-fidget
              className="flex w-fit items-center gap-3 font-display text-3xl sm:text-4xl"
            >
              <LogoFace className="brand-reversed size-12" />
              No peeking.
            </p>
            <p className="max-w-xl text-on-slab-soft">
              {SITE_TAGLINE} Built on shadcn/ui and Recharts, for the Vercel AI SDK and
              assistant-ui.
            </p>
            <p className="max-w-xl text-sm text-on-slab-soft">
              MIT-licensed and independently maintained. Data on this site is synthetic. Product
              names are trademarks of their respective owners; Chartpatch is not affiliated with or
              endorsed by any of them.
            </p>
          </div>
          <nav
            aria-label="Footer"
            className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:group-has-[[data-peek]]/footer:grid-cols-3"
          >
            <div>
              <p className="mb-2 text-xs font-semibold text-on-slab-soft">Explore</p>
              <ul className="font-medium">
                {DESTINATIONS.map((d) => (
                  <li key={d.href}>
                    <Link href={d.href} prefetch={false} className={footerLink}>
                      {d.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold text-on-slab-soft">Examples</p>
              <ul className="font-medium">
                {EXAMPLE_ENTRIES.map((example) => (
                  <li key={example.href}>
                    <Link href={example.href} prefetch={false} className={footerLink}>
                      {example.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <p className="mb-2 text-xs font-semibold text-on-slab-soft">Project</p>
              <ul className="font-medium">
                <li>
                  <Link href="/blog" prefetch={false} className={footerLink}>
                    Blog
                  </Link>
                </li>
                <li>
                  <Link href="/docs/privacy" prefetch={false} className={footerLink}>
                    Privacy
                  </Link>
                </li>
                <li>
                  {/* A route handler, not a page: a plain link avoids a client-side navigation attempt. */}
                  <a href="/llms.txt" className={footerLink}>
                    llms.txt
                  </a>
                </li>
                <li>
                  <GitHubLink
                    location="footer"
                    className={cn(footerLink, "inline-flex items-center gap-2")}
                  >
                    <Logo art={GITHUB} className="size-5" />
                    GitHub
                  </GitHubLink>
                </li>
              </ul>
            </div>
          </nav>
        </div>
        <FooterPeek />
      </div>
    </footer>
  );
}
