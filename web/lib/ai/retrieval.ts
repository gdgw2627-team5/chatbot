import "server-only";

import { embedQuery } from "@/lib/ai/embedding";
import { searchChunks } from "@/lib/db/queries";
import type { ChatMessage } from "@/lib/types";
import { getTextFromMessage } from "@/lib/utils";

type Chunk = Awaited<ReturnType<typeof searchChunks>>[number];

// Search returns chunks, and a long page can match more than once. Group them
// so each page is one source, with its chunks in reading order.
function groupByPage(chunks: Chunk[]): Chunk[][] {
  const pages = new Map<string, Chunk[]>();
  for (const chunk of chunks) {
    const page = pages.get(chunk.sourceUrl) ?? [];
    page.push(chunk);
    pages.set(chunk.sourceUrl, page);
  }
  return [...pages.values()].map((page) =>
    page.sort((a, b) => a.chunkIndex - b.chunkIndex)
  );
}

export async function retrieveSources(
  messages: ChatMessage[]
): Promise<Chunk[][]> {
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
    const chunks = await searchChunks({
      queryEmbedding: await embedQuery(query),
    });
    return groupByPage(chunks);
  } catch (error) {
    console.error(
      "Failed to retrieve source. Generating answer without sources...",
      error
    );
    return [];
  }
}
