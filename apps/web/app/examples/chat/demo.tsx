"use client";

import { createHttpTransport, createScriptedTransport } from "@chartpatch/assistant-ui";
import * as React from "react";
import { AnalyticsChat } from "@/components/chartpatch/analytics-chat/analytics-chat";
import { resolveChatEdit } from "@/lib/chat-edits";
import { buildChatScript, STARTER_PROMPTS } from "@/lib/chat-script";

/**
 * The reference demo uses HTTP + SSE. Serverless fixture previews replay the same
 * script in the browser so they do not depend on process-local conversation state.
 */
export function AnalyticsChatDemo({
  mode,
  browserFixture = false,
}: {
  mode: "fixture" | "live";
  browserFixture?: boolean;
}) {
  const transport = React.useMemo(
    () =>
      browserFixture && mode === "fixture"
        ? createScriptedTransport({ turns: buildChatScript() })
        : createHttpTransport({ baseUrl: "/api/chartpatch" }),
    [browserFixture, mode],
  );
  return (
    <AnalyticsChat
      title="Retail analytics chat"
      transport={transport}
      mode={mode}
      modeLabel={mode === "fixture" ? "Scripted demo · sample data" : "Live · ThoughtSpot data"}
      starterPrompts={STARTER_PROMPTS}
      resolvePresentationEdit={resolveChatEdit}
    />
  );
}
