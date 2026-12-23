"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { GITHUB_URL } from "@/lib/site";

/** Compact navigation below the `md` breakpoint (SPEC.md §16.2). */
export function MobileNav({ items }: { items: { href: string; label: string }[] }) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  return (
    <div className="md:hidden">
      <Button
        variant="ghost"
        size="icon"
        aria-expanded={open}
        aria-controls={id}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </Button>
      {open ? (
        <nav
          id={id}
          aria-label="Main"
          className="absolute inset-x-0 top-full border-b bg-background px-4 py-2 shadow-sm"
        >
          <ul className="flex flex-col">
            {items.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  onClick={() => setOpen(false)}
                  className="block rounded-md px-2 py-2 text-sm hover:bg-accent"
                >
                  {n.label}
                </Link>
              </li>
            ))}
            <li>
              <a href={GITHUB_URL} className="block rounded-md px-2 py-2 text-sm hover:bg-accent">
                GitHub
              </a>
            </li>
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
