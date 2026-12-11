import "server-only";

import { embedQuery } from "@/lib/ai/embedding";
import { searchChunks } from "@/lib/db/queries";
import type { ChatMessage } from "@/lib/types";
import { getTextFromMessage } from "@/lib/utils";

export async function retrieveSources(messages: ChatMessage[]) {
  const query = messages
    .filter((message) => message.role === "user")
    .slice(-2) // Include previous question
    .map(getTextFromMessage)
    .join("\n")
    .trim();

  if (!query) {
    return [];
  }

  try {
    return await searchChunks({
      queryEmbedding: await embedQuery(query),
    });
  } catch (error) {
    console.error(
      "Failed to retrieve source. Generating answer without sources...",
      error
    );
    return [];
  }
}
