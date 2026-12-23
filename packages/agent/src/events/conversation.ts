import { IdSchema } from "@chartpatch/core";
import * as z from "zod/mini";
import {
  CompleteChartToolResultSchema,
  ErrorCodeSchema,
  MESSAGE_MAX_LENGTH,
  NeedsMappingChartToolResultSchema,
} from "../schemas/result.js";

/** Upper bound for one `text-delta` fragment. */
export const TEXT_DELTA_MAX_LENGTH = 16_384;

export const STATUS_PHASES = ["connecting", "querying", "loading-data", "rendering"] as const;
export const StatusPhaseSchema = z.enum(STATUS_PHASES);

/** Fields every event carries (SPEC.md §14.3). `sequence` increases monotonically per request. */
const common = {
  schemaVersion: z.literal("1"),
  requestId: IdSchema,
  messageId: IdSchema,
  sequence: z.int().check(z.gte(0)),
};

export const StatusEventSchema = z.strictObject({
  ...common,
  type: z.literal("status"),
  status: StatusPhaseSchema,
});

export const TextDeltaEventSchema = z.strictObject({
  ...common,
  type: z.literal("text-delta"),
  text: z.string().check(z.maxLength(TEXT_DELTA_MAX_LENGTH)),
});

export const ChartReadyEventSchema = z.strictObject({
  ...common,
  type: z.literal("chart-ready"),
  result: CompleteChartToolResultSchema,
});

export const MappingRequiredEventSchema = z.strictObject({
  ...common,
  type: z.literal("mapping-required"),
  result: NeedsMappingChartToolResultSchema,
});

export const ErrorEventSchema = z.strictObject({
  ...common,
  type: z.literal("error"),
  code: ErrorCodeSchema,
  message: z.string().check(z.minLength(1), z.maxLength(MESSAGE_MAX_LENGTH)),
  retryable: z.boolean(),
});

export const CancelledEventSchema = z.strictObject({
  ...common,
  type: z.literal("cancelled"),
  /** Who stopped the request, when known. */
  reason: z.optional(z.enum(["user", "request"])),
});

export const CompleteEventSchema = z.strictObject({
  ...common,
  type: z.literal("complete"),
});

/** Chartpatch conversation event. Exactly one `complete`, `error`, or `cancelled` ends a request. */
export const ConversationEventSchema = z.discriminatedUnion("type", [
  StatusEventSchema,
  TextDeltaEventSchema,
  ChartReadyEventSchema,
  MappingRequiredEventSchema,
  ErrorEventSchema,
  CancelledEventSchema,
  CompleteEventSchema,
]);
export type ConversationEvent = z.infer<typeof ConversationEventSchema>;
export type ConversationEventType = ConversationEvent["type"];

export const TERMINAL_EVENT_TYPES: ReadonlySet<ConversationEventType> = new Set([
  "complete",
  "error",
  "cancelled",
]);
