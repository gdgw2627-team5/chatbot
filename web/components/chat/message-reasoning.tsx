"use client";

import {
  getDefaultThinkingMessage,
  Reasoning,
  useReasoning,
} from "../ai-elements/reasoning";

// Shows only "Thinking..." or "Thought for N seconds", never the reasoning text.
function ReasoningStatus() {
  const { isStreaming, duration } = useReasoning();
  return (
    <div className="text-muted-foreground text-[13px] leading-[1.65]">
      {getDefaultThinkingMessage(isStreaming, duration)}
    </div>
  );
}

export function MessageReasoning({ isLoading }: { isLoading: boolean }) {
  return (
    <Reasoning
      data-testid="message-reasoning"
      defaultOpen={false}
      isStreaming={isLoading}
    >
      <ReasoningStatus />
    </Reasoning>
  );
}
