import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildChartToolResult,
  type CompleteChartToolResult,
  type ConversationEvent,
} from "@chartpatch/agent";

/** Synthetic fixture (fixtures/README.md). */
export const monthlyRevenue: unknown = JSON.parse(
  // jsdom replaces `import.meta.url`'s scheme, so resolve from the package directory.
  readFileSync(
    resolve(process.cwd(), "../../fixtures/datasets/retail-monthly-revenue.json"),
    "utf8",
  ),
);

export function chartResult(resultId: string, title = "Monthly revenue"): CompleteChartToolResult {
  const result = buildChartToolResult(monthlyRevenue, {
    resultId,
    spec: {
      schemaVersion: "1",
      id: "monthly-revenue",
      datasetId: "retail-monthly-revenue",
      title,
      type: "line",
      x: "month",
      measures: ["revenue"],
    },
  });
  if (result.status !== "complete") throw new Error(JSON.stringify(result));
  return result;
}

type Payload<T> = T extends unknown
  ? Omit<T, "schemaVersion" | "requestId" | "messageId" | "sequence">
  : never;

/** Envelope a payload as request `requestId`, sequence `sequence`. */
export function ev(
  requestId: string,
  sequence: number,
  payload: Payload<ConversationEvent>,
): ConversationEvent {
  return {
    ...payload,
    schemaVersion: "1",
    requestId,
    messageId: `m-${requestId}`,
    sequence,
  } as ConversationEvent;
}
