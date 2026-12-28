"use client";

import { createHttpTransport, createScriptedTransport } from "@chartpatch/assistant-ui";
import * as React from "react";
import { Live } from "@/components/brand/live";
import {
  AnalyticsChat,
  type AnalyticsChatLayout,
} from "@/components/chartpatch/analytics-chat/analytics-chat";
import { resolveChatEdit } from "@/lib/chat-edits";
import { buildChatScript, FOLLOW_UP_PROMPTS, STARTER_PROMPTS } from "@/lib/chat-script";
import { cn } from "@/lib/utils";

/**
 * The reference demo uses HTTP + SSE. Serverless fixture previews replay the same
 * script in the browser so they do not depend on process-local conversation state.
 */
export function AnalyticsChatDemo({
  mode,
  browserFixture = false,
  layout = "contained",
  className,
}: {
  mode: "fixture" | "live";
  browserFixture?: boolean;
  layout?: AnalyticsChatLayout;
  className?: string;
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
      layout={layout}
      starterPrompts={STARTER_PROMPTS}
      followUpPrompts={FOLLOW_UP_PROMPTS}
      emptyState={
        <div className="flex flex-col items-center gap-2">
          <Live mood="idle" watch idle cues className="size-24 shrink-0" />
          <p className="text-lg font-semibold text-foreground">What do you want to see?</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            I&apos;ll draw it, or tell you why I can&apos;t.
          </p>
        </div>
      }
      resolvePresentationEdit={resolveChatEdit}
      className={cn(layout === "contained" && !className && "h-[580px]", className)}
    />
  );
}
