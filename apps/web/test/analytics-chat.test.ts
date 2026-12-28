import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveChatEdit } from "../lib/chat-edits";
import { buildChatScript, FOLLOW_UP_PROMPTS, PROMPTS, STARTER_PROMPTS } from "../lib/chat-script";

const root = resolve(__dirname, "../../..");
const blockSource = readFileSync(
  resolve(root, "registry/chartpatch/analytics-chat/analytics-chat.tsx"),
  "utf8",
);

describe("chat starter and follow-up prompts", () => {
  it("lists only the 3 prompts that work cold in STARTER_PROMPTS", () => {
    expect(STARTER_PROMPTS).toEqual([PROMPTS.revenue, PROMPTS.channels, PROMPTS.stores]);
    expect(STARTER_PROMPTS).not.toContain(PROMPTS.bars);
    expect(STARTER_PROMPTS).not.toContain(PROMPTS.west);
  });

  it("matches every starter prompt to a scripted turn", () => {
    const turns = buildChatScript();
    for (const prompt of STARTER_PROMPTS) {
      const matched = turns.some((turn) =>
        typeof turn.match === "string"
          ? turn.match.trim().toLowerCase() === prompt.trim().toLowerCase()
          : turn.match instanceof RegExp
            ? turn.match.test(prompt)
            : turn.match(prompt),
      );
      expect(matched, prompt).toBe(true);
    }
  });

  it("exposes at most 3 contextual follow-up prompts including bars and West region", () => {
    expect(FOLLOW_UP_PROMPTS.length).toBeLessThanOrEqual(3);
    expect(FOLLOW_UP_PROMPTS).toContain(PROMPTS.bars);
    expect(FOLLOW_UP_PROMPTS).toContain(PROMPTS.west);
  });

  it("resolves 'Show it as bars' locally on the monthly revenue chart", () => {
    const revenueTurn = buildChatScript().find((turn) => turn.match === PROMPTS.revenue);
    const ready = revenueTurn?.steps.find((step) => step.event.type === "chart-ready");
    expect(ready?.event.type).toBe("chart-ready");
    if (ready?.event.type !== "chart-ready") return;
    const intent = resolveChatEdit(PROMPTS.bars, ready.event.result);
    expect(intent?.edit).toMatchObject({ op: "replaceSpec", value: { type: "bar" } });
    expect(intent?.note).toMatch(/no new query ran/);
  });
});

describe("AnalyticsChat registry block contracts (Rules 8, 11, 12)", () => {
  it("stays 100% brand-neutral with zero Patch strings, lilac hexes, or brand imports", () => {
    expect(blockSource).not.toMatch(/\bpatch\b/i);
    expect(blockSource).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(blockSource).not.toMatch(/@\/(?:components|lib)\/brand/);
    expect(blockSource).not.toContain("font-display");
  });

  it("supports contained and inline layouts, mobile-safe composer text, and one live status", () => {
    expect(blockSource).toContain('layout = "inline"');
    expect(blockSource).toContain('turnAnchor={isContained ? "top" : "bottom"}');
    expect(blockSource).toContain("overscroll-y-contain");
    expect(blockSource).toContain("sm:overscroll-y-auto");
    expect(blockSource).toContain("ThreadPrimitive.ScrollToBottom");
    expect(blockSource).toContain("sticky bottom-4");
    expect(blockSource).toContain("prefers-reduced-transparency:reduce");
    expect(blockSource).toContain("text-base");
    expect(blockSource).toContain("sm:text-sm");
    expect(blockSource.match(/aria-live="polite"/g)).toHaveLength(1);
  });
});
