// Compare vector-only and hybrid search on eval/retrieval-questions.json.
// Go to web/ and run the following command:
// pnpm eval:retrieval
//
// NOTE: Resolves POSTGRES_URL from .env.local. The database must hold the
// official pages from ingest/sources.yaml, not the sample data.
// No chat model is called, only the embedding model.
//
// Kinds of questions:
//   topic         about the main subject of a page
//   term          about an exact term that a page mentions in passing. Every page
//                 with the term counts as correct, which favours keyword search.
//   unanswerable  no page has the answer

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { embedQuery } from "@/lib/ai/embedding";
import { extractKeywords } from "@/lib/ai/keywords";
import { searchChunks } from "@/lib/db/queries";

const TIMED_RUNS = 5;
const EMBEDDINGS_AT_ONCE = 5;
const MODES = ["vector", "hybrid"] as const;

type Mode = (typeof MODES)[number];

type Question = {
  id: string;
  kind: "topic" | "term" | "unanswerable";
  language: string;
  question: string;
  expectedUrls: string[];
};

type SearchResult = {
  // Position of the first expected page, or null if it was not found.
  rank: number | null;
  chunks: { chunkIndex: number; similarity: number; url: string }[];
};

type TestResult = Question & {
  keywords: string[];
  results: Record<Mode, SearchResult>;
};

async function embedAll(questions: Question[]): Promise<number[][]> {
  const embeddings: number[][] = [];
  for (let start = 0; start < questions.length; start += EMBEDDINGS_AT_ONCE) {
    const batch = questions.slice(start, start + EMBEDDINGS_AT_ONCE);
    embeddings.push(
      // biome-ignore lint/performance/noAwaitInLoops: await required to prevent API rate limits
      ...(await Promise.all(batch.map(({ question }) => embedQuery(question))))
    );
  }
  return embeddings;
}

async function search(
  mode: Mode,
  question: Question,
  queryEmbedding: number[]
): Promise<SearchResult> {
  const chunks = await searchChunks({
    keywords: mode === "hybrid" ? extractKeywords(question.question) : [],
    queryEmbedding,
  });
  const pages = [...new Set(chunks.map((chunk) => chunk.sourceUrl))];
  const index = pages.findIndex((url) => question.expectedUrls.includes(url));
  return {
    chunks: chunks.map((chunk) => ({
      chunkIndex: chunk.chunkIndex,
      similarity: Number(chunk.similarity.toFixed(3)),
      url: chunk.sourceUrl,
    })),
    rank: index === -1 ? null : index + 1,
  };
}

function summarize(results: TestResult[], mode: Mode) {
  const ranks = results.map((result) => result.results[mode].rank);
  const share = (count: number) => `${count}/${ranks.length}`;
  const reciprocalRanks = ranks.map((rank) => (rank === null ? 0 : 1 / rank));
  return {
    found: share(ranks.filter((rank) => rank !== null).length),
    "found first": share(ranks.filter((rank) => rank === 1).length),
    "mean reciprocal rank": (
      reciprocalRanks.reduce((sum, value) => sum + value, 0) / ranks.length
    ).toFixed(3),
  };
}

function printQuality(results: TestResult[]) {
  const answerable = results.filter(({ kind }) => kind !== "unanswerable");
  const groups = Map.groupBy(
    answerable,
    ({ kind, language }) => `${kind} ${language}`
  );
  for (const kind of ["topic", "term"]) {
    groups.set(
      `${kind} (all)`,
      answerable.filter((result) => result.kind === kind)
    );
  }
  console.table(
    [...groups].sort().flatMap(([group, groupResults]) =>
      MODES.map((mode) => ({
        group,
        mode,
        ...summarize(groupResults, mode),
      }))
    )
  );

  console.log("\nChanged ranks (vector -> hybrid):");
  for (const { id, results: byMode } of answerable) {
    const { hybrid, vector } = byMode;
    if (hybrid.rank !== vector.rank) {
      const change =
        (hybrid.rank ?? Number.POSITIVE_INFINITY) <
        (vector.rank ?? Number.POSITIVE_INFINITY)
          ? "better"
          : "WORSE";
      console.log(
        `  ${change}  ${id}: ${vector.rank ?? "not found"} -> ${hybrid.rank ?? "not found"}`
      );
    }
  }
  const missed = answerable.filter(
    ({ results: byMode }) => byMode.hybrid.rank === null
  );
  console.log(
    `Still not found: ${missed.map(({ id }) => id).join(", ") || "none"}`
  );

  console.log("\nUnanswerable questions (best similarity, pages):");
  for (const { id, kind, results: byMode } of results) {
    if (kind === "unanswerable") {
      for (const mode of MODES) {
        const { chunks } = byMode[mode];
        const pages = [...new Set(chunks.map(({ url }) => url))];
        const best = Math.max(...chunks.map(({ similarity }) => similarity));
        console.log(`  ${id} (${mode}): ${best}`, pages);
      }
    }
  }
}

async function measureSpeed(questions: Question[], embeddings: number[][]) {
  const times: Record<Mode, number[]> = { hybrid: [], vector: [] };
  // The first run is a warm-up. Modes alternate so both see the same conditions.
  for (let run = 0; run <= TIMED_RUNS; run += 1) {
    for (const [index, question] of questions.entries()) {
      for (const mode of MODES) {
        const startedAt = performance.now();
        // biome-ignore lint/performance/noAwaitInLoops: searches are timed one at a time
        await search(mode, question, embeddings[index]);
        if (run > 0) {
          times[mode].push(performance.now() - startedAt);
        }
      }
    }
  }
  return MODES.map((mode) => {
    const sorted = times[mode].sort((a, b) => a - b);
    return {
      "median ms": sorted[Math.floor(sorted.length / 2)].toFixed(1),
      mode,
      "p95 ms": sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
      searches: sorted.length,
      "slowest ms": (sorted.at(-1) ?? 0).toFixed(1),
    };
  });
}

async function main(): Promise<void> {
  try {
    const questions: Question[] = JSON.parse(
      await readFile("../eval/retrieval-questions.json", { encoding: "utf8" })
    );
    const embeddings = await embedAll(questions);
    const results: TestResult[] = await Promise.all(
      questions.map(async (question, index) => ({
        ...question,
        keywords: extractKeywords(question.question),
        results: {
          hybrid: await search("hybrid", question, embeddings[index]),
          vector: await search("vector", question, embeddings[index]),
        },
      }))
    );
    printQuality(results);

    console.log("\nSearch time, without the embedding:");
    const speed = await measureSpeed(questions, embeddings);
    console.table(speed);

    // "2026-12-14 14:04:05" -> "2026-12-14_140405"
    const startedAt = new Date()
      .toLocaleString("sv-SE")
      .replace(" ", "_")
      .replaceAll(":", "");
    const resultsPath = `../eval/results/retrieval_${startedAt}.json`;
    await mkdir("../eval/results", { recursive: true });
    await writeFile(resultsPath, JSON.stringify({ results, speed }, null, 2));
    console.log(`\nSaved to ${resultsPath}`);
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

main();
