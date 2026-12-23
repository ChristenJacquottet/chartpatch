import * as z from "zod/mini";

/*
 * Spotter agent conversation shapes, written from the public prose docs
 * (spotter-agent-conversation-apis, spotter-agent-streaming-apis). Objects are loose: the
 * docs say event shapes may gain fields. Only fields Chartpatch reads are declared.
 */

/** `POST /ai/agent/conversation/create` response (DOC-EX). `conversation_id` is deprecated. */
export const ConversationCreateResponseSchema = z.looseObject({
  conversation_identifier: z.optional(z.string()),
  conversation_id: z.optional(z.string()),
});

/** Every V1 stream event has a string `type`. */
export const V1EventSchema = z.looseObject({ type: z.string() });

const PhaseMetadata = z.looseObject({ type: z.optional(z.string()) });

/** `text-chunk` and `text`: `content` is markdown; chunks sharing an `id` are appended. */
export const V1TextSchema = z.looseObject({
  type: z.enum(["text-chunk", "text"]),
  id: z.optional(z.string()),
  content: z.string(),
  metadata: z.optional(PhaseMetadata),
});

/**
 * `answer`: `metadata.session_id` and `metadata.gen_no` identify it for the report export.
 * The docs' example stream has no `gen_no`; only the payload reference shows it.
 */
export const V1AnswerSchema = z.looseObject({
  type: z.literal("answer"),
  title: z.optional(z.string()),
  metadata: z.optional(
    z.looseObject({
      type: z.optional(z.string()),
      session_id: z.optional(z.string()),
      gen_no: z.optional(z.number()),
      is_hidden: z.optional(z.boolean()),
      sage_query: z.optional(z.string()),
      title: z.optional(z.string()),
    }),
  ),
});

export const V1NotificationSchema = z.looseObject({
  type: z.literal("notification"),
  code: z.optional(z.string()),
  metadata: z.optional(PhaseMetadata),
});

export const V1ErrorSchema = z.looseObject({
  type: z.literal("error"),
  code: z.optional(z.string()),
});
