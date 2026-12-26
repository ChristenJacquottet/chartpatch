"use client";

import { Pause, Play } from "lucide-react";
import * as React from "react";
import { Logo } from "@/components/logo";
import {
  AI_SDK,
  ASSISTANT_UI,
  NEXTJS,
  RADIX,
  REACT,
  RECHARTS,
  SHADCN,
  TAILWIND,
  TYPESCRIPT,
  VITE,
  ZOD,
} from "@/lib/logos";
import { cn } from "@/lib/utils";
import s from "./home.module.css";

/** Only what the blocks and packages use or are tested in. `drawn` logos already spell the name. */
const STACK = [
  { name: "shadcn/ui", art: SHADCN },
  { name: "Recharts", art: RECHARTS, drawn: true },
  { name: "React", art: REACT },
  { name: "Next.js", art: NEXTJS },
  { name: "Vercel AI SDK", art: AI_SDK, drawn: true },
  { name: "Vite", art: VITE },
  { name: "Tailwind CSS", art: TAILWIND },
  { name: "assistant-ui", art: ASSISTANT_UI, drawn: true },
  { name: "Radix UI", art: RADIX },
  { name: "TypeScript", art: TYPESCRIPT },
  { name: "Zod", art: ZOD },
];

/** A band of logos that runs around the page like a strap. */
export function LogoStrip() {
  const [paused, setPaused] = React.useState(false);
  const logos = STACK.map(({ name, art, drawn }) => (
    <li key={name}>
      <Logo art={art} />
      <span className={drawn ? "sr-only" : undefined}>{name}</span>
    </li>
  ));
  return (
    <div className={cn(s.strip, paused && s.paused)}>
      <p>Works with</p>
      <div className={s.belt}>
        <ul aria-label="Works with">{logos}</ul>
        {/* The same logos again, so the loop has no gap. */}
        <ul aria-hidden="true">{logos}</ul>
      </div>
      <button
        type="button"
        aria-label={paused ? "Play the logo strip" : "Pause the logo strip"}
        onClick={() => setPaused(!paused)}
      >
        {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
      </button>
    </div>
  );
}
