"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cue } from "@/lib/brand/cue";

export function ThemeToggle() {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="hover:bg-on-ground/10 hover:text-on-ground dark:hover:bg-on-ground/10"
      aria-label="Toggle dark mode"
      onClick={() => {
        const dark = document.documentElement.classList.toggle("dark");
        document.documentElement.style.colorScheme = dark ? "dark" : "light";
        cue(dark ? "lights out" : "dazzled");
        try {
          localStorage.setItem("theme", dark ? "dark" : "light");
        } catch {}
      }}
    >
      <Sun className="hidden dark:block" aria-hidden="true" />
      <Moon className="dark:hidden" aria-hidden="true" />
    </Button>
  );
}
