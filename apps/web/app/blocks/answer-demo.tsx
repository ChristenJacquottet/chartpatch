"use client";

import { buildChartToolResult } from "@chartpatch/agent";
import { AnswerCard } from "@/components/chartpatch/answer-card/answer-card";
import { EXAMPLES } from "@/lib/examples";

const result = buildChartToolResult(EXAMPLES["line-time-series"].dataset, {
  spec: EXAMPLES["line-time-series"].spec,
  resultId: "demo-answer",
});

export function AnswerCardDemo() {
  return (
    <AnswerCard
      narrative="Monthly revenue rose in every region from August to October 2026; East led throughout. (Scripted text over synthetic data.)"
      result={result}
      developer
    />
  );
}
