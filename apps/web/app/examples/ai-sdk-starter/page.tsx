import { BrandIcon } from "@/components/brand/art";
import { prompts } from "../../../../../packages/ai-sdk/examples/starter.ts";
import { Starter } from "./starter";

export const metadata = { title: "AI SDK starter · Chartpatch" };

export default function StarterPage() {
  return (
    <main>
      <Starter
        prompts={prompts}
        heading={
          <>
            <BrandIcon name="no-peeking" className="size-6 [--art-paper:var(--ground)]" />
            <h1 className="shrink-0 font-display text-base sm:text-xl">AI SDK starter</h1>
            <p className="hidden min-w-0 truncate text-sm md:block">
              Watch a bad chart get refused.
            </p>
          </>
        }
      />
    </main>
  );
}
