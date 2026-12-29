import "server-only";

import { generateText, type UIMessage } from "ai";
import { gatewayPrivacy, titleModel } from "@/lib/ai/models";
import { titlePrompt } from "@/lib/ai/prompts";
import { getTitleModel } from "@/lib/ai/providers";
import { getTextFromMessage } from "@/lib/utils";

const MAX_TITLE_PROMPT_LENGTH = 2000;

export async function generateTitleFromUserMessage({
  message,
}: {
  message: UIMessage;
}) {
  const { text } = await generateText({
    instructions: titlePrompt,
    model: getTitleModel(),
    prompt: getTextFromMessage(message).slice(0, MAX_TITLE_PROMPT_LENGTH),
    providerOptions: {
      gateway: { ...gatewayPrivacy, order: titleModel.gatewayOrder },
    },
    telemetry: { recordInputs: false, recordOutputs: false },
  });
  return text
    .replace(/^[#*"\s]+/, "")
    .replace(/["]+$/, "")
    .trim();
}
