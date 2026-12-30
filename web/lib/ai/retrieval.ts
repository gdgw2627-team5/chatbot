import "server-only";

import { embedQuery } from "@/lib/ai/embedding";
import { extractKeywords } from "@/lib/ai/keywords";
import { searchChunks } from "@/lib/db/queries";
import type { ChatMessage } from "@/lib/types";
import { getTextFromMessage } from "@/lib/utils";
import { isDevelopmentEnvironment } from "../constants";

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

// Error messages and objects can hold the question or its embedding, so only
// names and codes are logged.
function describeError(error: unknown) {
  const chain: { code?: unknown; name: string; statusCode?: unknown }[] = [];
  let current = error;
  while (current instanceof Error && chain.length < 5) {
    const { code, statusCode } = current as Error & {
      code?: unknown;
      statusCode?: unknown;
    };
    chain.push({ code, name: current.name, statusCode });
    current = current.cause;
  }
  return chain;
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
      keywords: extractKeywords(query),
      queryEmbedding: await embedQuery(query),
    });
    if (isDevelopmentEnvironment) {
      console.log("[retrieval] query:", query);
    }
    console.log(
      JSON.stringify({
        event: "retrieval",
        outcome: chunks.length > 0 ? "hit" : "miss",
        results: chunks.map((chunk) => ({
          chunkIndex: chunk.chunkIndex,
          keywordMatch: chunk.keywordMatch,
          score: Number(chunk.similarity.toFixed(3)),
          url: chunk.sourceUrl,
        })),
      })
    );
    return groupByPage(chunks);
  } catch (error) {
    console.error(
      JSON.stringify({
        errors: describeError(error),
        event: "retrieval",
        outcome: "error",
      })
    );
    return [];
  }
}
