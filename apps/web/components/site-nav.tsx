"use client";

import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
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
import { currentDestination, currentExample, DESTINATIONS, EXAMPLE_GROUPS } from "@/lib/site";
import { cn } from "@/lib/utils";

const item =
  "flex items-center gap-1.5 rounded-lg px-2 py-1.5 whitespace-nowrap hover:bg-on-ground/10";

type OpenMenu = "explore" | "examples" | null;

function visibleLinks(container: HTMLElement | null): HTMLAnchorElement[] {
  if (!container) return [];
  return [...container.querySelectorAll<HTMLAnchorElement>("a[href]")].filter(
    (link) => link.offsetParent !== null,
  );
}

/**
 * The header row. The home page is the front door: its own sections, Docs, and an Explore menu
 * that leads to everything else. Past it, the top-level sections sit in one row with an Examples
 * dropdown covering all six demos. Cloud is the button at the end of the row on every page. Below
 * `md` both collapse into one menu button.
 */
export function SiteNav() {
  const pathname = usePathname();
  const home = pathname === "/";
  const here = currentDestination(pathname);
  const activeExample = currentExample(pathname);
  const [openMenu, setOpenMenu] = React.useState<OpenMenu>(null);
  const explorePanelId = React.useId();
  const examplesPanelId = React.useId();
  const root = React.useRef<HTMLDivElement>(null);
  const explorePanelRef = React.useRef<HTMLElement>(null);
  const examplesPanelRef = React.useRef<HTMLElement>(null);
  const opener = React.useRef<HTMLElement | null>(null);

  const exploreOpen = openMenu === "explore";
  const examplesOpen = openMenu === "examples";

  // A new page closes any open menu.
  React.useEffect(() => setOpenMenu(null), [pathname]);

  React.useEffect(() => {
    if (!openMenu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenMenu(null);
      opener.current?.focus();
    };
    const onOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpenMenu(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
    };
  }, [openMenu]);

  const toggle = (menu: Exclude<OpenMenu, null>, event: React.MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    setOpenMenu((current) => (current === menu ? null : menu));
  };

  const focusPanelEdge = (menu: Exclude<OpenMenu, null>, edge: "first" | "last") => {
    requestAnimationFrame(() => {
      const panel = menu === "examples" ? examplesPanelRef.current : explorePanelRef.current;
      const links = visibleLinks(panel);
      if (links.length === 0) return;
      (edge === "first" ? links[0] : links[links.length - 1])?.focus();
    });
  };

  const onTriggerKeyDown = (
    menu: Exclude<OpenMenu, null>,
    event: React.KeyboardEvent<HTMLElement>,
  ) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    opener.current = event.currentTarget;
    setOpenMenu(menu);
    focusPanelEdge(menu, event.key === "ArrowDown" ? "first" : "last");
  };

  const onPanelKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const links = visibleLinks(event.currentTarget);
    if (links.length === 0) return;
    const currentIndex = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      links[(currentIndex + 1 + links.length) % links.length]?.focus();
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      links[(currentIndex - 1 + links.length) % links.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      links[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      links[links.length - 1]?.focus();
    }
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
        {/* Between md and lg the site shows the face alone so the row has room. */}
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
              aria-expanded={exploreOpen}
              aria-controls={explorePanelId}
              aria-haspopup="true"
              onClick={(event) => toggle("explore", event)}
              onKeyDown={(event) => onTriggerKeyDown("explore", event)}
              className={cn(item, "cursor-pointer aria-expanded:bg-on-ground/10")}
            >
              Explore
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 transition-transform motion-reduce:transition-none",
                  exploreOpen && "rotate-180",
                )}
              />
            </button>
          </>
        ) : (
          DESTINATIONS.filter((d) => d.href !== "/cloud").map((d) =>
            d.href === "/examples" ? (
              <button
                key={d.href}
                type="button"
                aria-expanded={examplesOpen}
                aria-controls={examplesPanelId}
                aria-haspopup="true"
                aria-current={d === here ? "page" : undefined}
                onClick={(event) => toggle("examples", event)}
                onKeyDown={(event) => onTriggerKeyDown("examples", event)}
                className={cn(
                  item,
                  "cursor-pointer aria-expanded:bg-on-ground/10 aria-[current=page]:bg-on-ground/12 lg:px-2.5",
                )}
              >
                <BrandIcon name={d.icon} className="hidden lg:block" />
                {d.label}
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 transition-transform motion-reduce:transition-none",
                    examplesOpen && "rotate-180",
                  )}
                />
              </button>
            ) : (
              <Link
                key={d.href}
                href={d.href}
                aria-current={d === here ? "page" : undefined}
                className={cn(item, "aria-[current=page]:bg-on-ground/12 lg:px-2.5")}
              >
                <BrandIcon name={d.icon} className="hidden lg:block" />
                {d.label}
              </Link>
            ),
          )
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
        {/* Below `md` it is in the menu with the rest. */}
        <Link
          href="/cloud"
          aria-current={here?.href === "/cloud" ? "page" : undefined}
          className="ml-1 hidden rounded-lg bg-on-ground px-3 py-1.5 text-sm font-semibold text-ground transition-opacity hover:opacity-85 aria-[current=page]:underline aria-[current=page]:underline-offset-4 md:block"
        >
          Cloud
        </Link>
        <Button
          variant="ghost"
          size="icon"
          className="hover:bg-on-ground/10 hover:text-on-ground md:hidden"
          aria-expanded={exploreOpen}
          aria-controls={explorePanelId}
          aria-label={exploreOpen ? "Close menu" : "Open menu"}
          onClick={(event) => toggle("explore", event)}
        >
          {exploreOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </Button>
      </div>

      {/* Desktop Examples dropdown (non-home pages) */}
      <section
        id={examplesPanelId}
        ref={examplesPanelRef}
        aria-label="Examples"
        hidden={!examplesOpen}
        onKeyDown={onPanelKeyDown}
        className={cn(
          "absolute top-full right-4 mt-2 w-[min(680px,calc(100vw-2rem))] rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl",
          examplesOpen
            ? "hidden animate-in fade-in-0 zoom-in-98 duration-120 motion-reduce:animate-none md:block"
            : "hidden",
        )}
      >
        <div className="flex items-center justify-between border-b pb-2.5">
          <p className="text-xs font-semibold text-muted-foreground">Examples</p>
          <Link
            href="/examples"
            aria-current={pathname === "/examples" ? "page" : undefined}
            onClick={() => setOpenMenu(null)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-accent aria-[current=page]:bg-secondary"
          >
            View all examples
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          {EXAMPLE_GROUPS.map((group) => (
            <div key={group.id} className="min-w-0">
              <p className="mb-1.5 px-2 text-xs font-semibold text-muted-foreground">
                {group.label}
              </p>
              <ul className="flex flex-col gap-1">
                {group.items.map((example) => (
                  <li key={example.href}>
                    <Link
                      href={example.href}
                      aria-current={example === activeExample ? "page" : undefined}
                      onClick={() => setOpenMenu(null)}
                      className="flex items-start gap-2.5 rounded-xl p-2 transition-colors hover:bg-accent aria-[current=page]:bg-secondary"
                    >
                      <BrandIcon
                        name={example.icon}
                        className="mt-0.5 size-7 [--art-paper:var(--popover)]"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm leading-tight font-semibold">
                          {example.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                          {example.blurb}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Home Explore menu (md+) and full mobile drawer (< md) */}
      <nav
        id={explorePanelId}
        ref={explorePanelRef}
        aria-label="Explore"
        hidden={!exploreOpen}
        onKeyDown={onPanelKeyDown}
        className={cn(
          "absolute inset-x-0 top-full max-h-[calc(100dvh-var(--header))] overflow-y-auto border-b bg-popover p-3 text-popover-foreground shadow-xl",
          "md:inset-x-auto md:right-4 md:mt-2 md:w-[min(680px,calc(100vw-2rem))] md:rounded-2xl md:border md:p-4",
          exploreOpen && "animate-in fade-in-0 zoom-in-98 duration-120 motion-reduce:animate-none",
          !home && "md:hidden",
        )}
      >
        <ul className="grid gap-1 md:grid-cols-2">
          {DESTINATIONS.map((d) => (
            <li key={d.href}>
              <Link
                href={d.href}
                aria-current={d === here ? "page" : undefined}
                onClick={() => setOpenMenu(null)}
                className="flex min-h-11 items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-accent aria-[current=page]:bg-secondary"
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

        <div className="mt-3 border-t pt-3">
          <p className="mb-2 px-2 text-xs font-semibold text-muted-foreground">Examples by task</p>
          <div className="grid gap-3 md:grid-cols-3">
            {EXAMPLE_GROUPS.map((group) => (
              <div key={group.id} className="min-w-0">
                <p className="mb-1 px-2 text-xs font-semibold text-muted-foreground">
                  {group.label}
                </p>
                <ul className="flex flex-col gap-0.5">
                  {group.items.map((example) => (
                    <li key={example.href}>
                      <Link
                        href={example.href}
                        aria-current={example === activeExample ? "page" : undefined}
                        onClick={() => setOpenMenu(null)}
                        className="flex min-h-11 items-center gap-2.5 rounded-xl px-2 py-2 transition-colors hover:bg-accent aria-[current=page]:bg-secondary"
                      >
                        <BrandIcon
                          name={example.icon}
                          className="size-7 [--art-paper:var(--popover)]"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm leading-tight font-semibold">
                            {example.label}
                          </span>
                          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                            {example.blurb}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </nav>
    </div>
  );
}
