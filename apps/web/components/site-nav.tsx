"use client";

import { ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { BrandIcon, Wordmark } from "@/components/brand/art";
import { LogoFace } from "@/components/brand/logo-face";
import { GitHubLink } from "@/components/github-link";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { GITHUB } from "@/lib/logos";
import { currentDestination, DESTINATIONS } from "@/lib/site";
import { cn } from "@/lib/utils";

const item =
  "flex items-center gap-1.5 rounded-lg px-2 py-1.5 whitespace-nowrap hover:bg-on-ground/10";

/**
 * The header row. The home page is the front door: its own sections, Docs, and an Explore menu
 * that leads to everything else. Past it, the same destinations are laid out as the main nav.
 * Below `md` both collapse into one menu button.
 */
export function SiteNav() {
  const pathname = usePathname();
  const home = pathname === "/";
  const here = currentDestination(pathname);
  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  const root = React.useRef<HTMLDivElement>(null);
  const opener = React.useRef<HTMLElement | null>(null);

  // A new page closes the menu.
  React.useEffect(() => setOpen(false), [pathname]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      opener.current?.focus();
    };
    const onOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
    };
  }, [open]);

  const toggle = (event: React.MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    setOpen((v) => !v);
  };

  return (
    <div
      ref={root}
      className="relative mx-auto flex h-(--header) max-w-7xl items-center gap-2 px-4 lg:gap-4"
    >
      <Link
        href="/"
        aria-label="Chartpatch home"
        className="flex shrink-0 items-center gap-2 rounded-lg py-1"
        data-fidget
      >
        <LogoFace className="size-9" />
        {/* Between md and lg the seven destinations need the room. */}
        <Wordmark className={cn(!home && "md:hidden lg:block")} />
      </Link>

      <nav
        aria-label="Main"
        className="hidden min-w-0 flex-1 items-center gap-0.5 text-sm font-medium md:flex"
      >
        {home ? (
          <>
            <a href="#how" className={cn(item, "ml-auto")}>
              How it works
            </a>
            <a href="#line-up" className={item}>
              The line-up
            </a>
            <Link href="/docs" className={item}>
              Docs
            </Link>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={toggle}
              className={cn(item, "cursor-pointer aria-expanded:bg-on-ground/10")}
            >
              Explore
              <ChevronDown
                aria-hidden="true"
                className={cn("size-4 transition-transform", open && "rotate-180")}
              />
            </button>
          </>
        ) : (
          DESTINATIONS.map((d) => (
            <Link
              key={d.href}
              href={d.href}
              aria-current={d === here ? "page" : undefined}
              className={cn(item, "aria-[current=page]:bg-on-ground/12 lg:px-2.5")}
            >
              <BrandIcon name={d.icon} className="hidden lg:block" />
              {d.label}
            </Link>
          ))
        )}
      </nav>

      <div className="ml-auto flex items-center gap-1 md:ml-0">
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="hover:bg-on-ground/10 hover:text-on-ground dark:hover:bg-on-ground/10"
        >
          <GitHubLink location="header" aria-label="Chartpatch on GitHub">
            <Logo art={GITHUB} className="size-5" />
          </GitHubLink>
        </Button>
        <ThemeToggle />
        <Button
          variant="ghost"
          size="icon"
          className="hover:bg-on-ground/10 hover:text-on-ground md:hidden"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={toggle}
        >
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </Button>
      </div>

      <nav
        id={panelId}
        aria-label="Explore"
        hidden={!open}
        className={cn(
          "absolute inset-x-0 top-full max-h-[calc(100dvh-var(--header))] overflow-y-auto border-b bg-popover p-3 text-popover-foreground shadow-xl",
          "md:inset-x-auto md:right-4 md:mt-2 md:w-[600px] md:rounded-2xl md:border",
          !home && "md:hidden",
        )}
      >
        <ul className="grid gap-1 md:grid-cols-2">
          {DESTINATIONS.map((d) => (
            <li key={d.href}>
              <Link
                href={d.href}
                aria-current={d === here ? "page" : undefined}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-xl p-2.5 hover:bg-accent aria-[current=page]:bg-secondary"
              >
                <BrandIcon name={d.icon} className="size-8 [--art-paper:var(--popover)]" />
                <span className="min-w-0">
                  <span className="block font-semibold">{d.label}</span>
                  <span className="block text-sm text-muted-foreground">{d.blurb}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
