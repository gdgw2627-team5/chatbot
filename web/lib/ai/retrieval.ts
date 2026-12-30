import "server-only";

import { embedQuery } from "@/lib/ai/embedding";
import { extractKeywords } from "@/lib/ai/keywords";
import { getChunksAt, searchChunks } from "@/lib/db/queries";
import type { ChatMessage } from "@/lib/types";
import { getTextFromMessage } from "@/lib/utils";
import { isDevelopmentEnvironment } from "../constants";

type Chunk = Awaited<ReturnType<typeof getChunksAt>>[number];

// Pages that must be read together with another page. The pension service says
// that students may be able to apply through their school, and only Waseda's page,
// which the search tends to miss, says that this is not possible at Waseda.
const WASEDA_PENSION_PAGE =
  "https://www.waseda.jp/inst/student/en/support/social_insurance";
const COMPANION_PAGES = new Map([
  [
    "https://www.nenkin.go.jp/service/kokunen/menjo/20150514.html",
    WASEDA_PENSION_PAGE,
  ],
  [
    "https://www.nenkin.go.jp/international/english/japanese-system/nationalpension/np_exemption.html",
    WASEDA_PENSION_PAGE,
  ],
]);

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

// Adds what search alone would miss:
// - The chunks before and after each match. A page can state a rule in one chunk
//   and its details in the next, and only the details may match the question.
// - The first chunk of each page, where sites put notices such as "service
//   suspended" that affect the whole page.
// - The first chunk of a companion page.
async function addContext(chunks: Chunk[]): Promise<Chunk[]> {
  const key = (url: string, index: number) => `${index} ${url}`;
  const found = new Set(
    chunks.map((chunk) => key(chunk.sourceUrl, chunk.chunkIndex))
  );
  const missing = new Map<string, { chunkIndex: number; sourceUrl: string }>();
  const add = (sourceUrl: string, chunkIndex: number) => {
    if (chunkIndex >= 0 && !found.has(key(sourceUrl, chunkIndex))) {
      missing.set(key(sourceUrl, chunkIndex), { chunkIndex, sourceUrl });
    }
  };
  for (const { chunkIndex, sourceUrl } of chunks) {
    for (const index of [0, chunkIndex - 1, chunkIndex + 1]) {
      add(sourceUrl, index);
    }
    const companion = COMPANION_PAGES.get(sourceUrl);
    if (companion) {
      add(companion, 0);
    }
  }
  return [...chunks, ...(await getChunksAt([...missing.values()]))];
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
    return groupByPage(await addContext(chunks));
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
