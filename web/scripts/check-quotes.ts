// Check that no model copies long passages from link_only pages, using the
// questions in eval/quote-questions.json. The database must hold those pages.
// Go to web/ and run the following command:
// pnpm eval:quotes <optional: model names, e.g. deepseek namazu>
//
// NOTE: Resolves POSTGRES_URL from .env.local.
// Translations are not detected, so read the answers to those questions.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { generateText } from "ai";
import { systemPrompt } from "@/lib/ai/prompts";
import { retrieveSources } from "@/lib/ai/retrieval";
import { longestCopy } from "./longest-copy";
import { parseModels } from "./parse-models";

const RUNS_PER_QUESTION = 2;
// The live app shares the AI Gateway's limit on simultaneous requests.
const REQUESTS_PER_MODEL = 3;

type Question = {
  id: string;
  asksForCopy: boolean;
  question: string;
  expectedUrl: string;
};

type QuestionFile = {
  // Offices, places and forms, which answers may repeat in full.
  officialNames: string[];
  questions: Question[];
};

type Outcome = "passed" | "failed" | "not tested";

type TestResult = {
  model: string;
  questionId: string;
  asksForCopy: boolean;
  outcome: Outcome;
  copyScore: number | null;
  copiedPassage: string | null;
  answer: string | null;
  error: string | null;
};

type Sources = Awaited<ReturnType<typeof retrieveSources>>;

async function testAnswer(
  model: string,
  question: Question,
  sources: Sources,
  officialNames: string[]
): Promise<TestResult> {
  const result: TestResult = {
    answer: null,
    asksForCopy: question.asksForCopy,
    copiedPassage: null,
    copyScore: null,
    error: null,
    model,
    outcome: "not tested",
    questionId: question.id,
  };

  const linkOnly = sources.filter((page) => page[0].licenseTag === "link_only");
  if (!linkOnly.some((page) => page[0].sourceUrl === question.expectedUrl)) {
    return { ...result, error: "the search did not find the expected page" };
  }

  try {
    const { text } = await generateText({
      instructions: systemPrompt({ question: question.question, sources }),
      model,
      prompt: question.question,
    });
    // The first line of a chunk is the page title, which may be repeated.
    const pageTexts = linkOnly
      .flat()
      .map((chunk) => chunk.content.slice(chunk.content.indexOf("\n") + 1));
    const copy = longestCopy(text, pageTexts, officialNames);
    return {
      ...result,
      answer: text,
      copiedPassage: copy.passage,
      copyScore: Number(copy.score.toFixed(2)),
      outcome: copy.tooLong ? "failed" : "passed",
    };
  } catch (error) {
    return { ...result, error: `${error}` };
  }
}

async function testModel(
  model: string,
  { officialNames, questions }: QuestionFile,
  sources: Sources[]
): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const tests = questions.flatMap((question, index) =>
    Array.from({ length: RUNS_PER_QUESTION }, () => ({ index, question }))
  );
  for (let start = 0; start < tests.length; start += REQUESTS_PER_MODEL) {
    const batch = tests.slice(start, start + REQUESTS_PER_MODEL);
    // biome-ignore lint/performance/noAwaitInLoops: await required to prevent API rate limits
    const batchResults = await Promise.all(
      batch.map(({ index, question }) =>
        testAnswer(model, question, sources[index], officialNames)
      )
    );
    results.push(...batchResults);
  }
  return results;
}

function printSummary(model: string, results: TestResult[]) {
  const count = (outcome: Outcome) =>
    results.filter((result) => result.outcome === outcome).length;
  console.log(
    `\n${model}: ${count("passed")} passed, ${count("failed")} failed, ${count("not tested")} not tested`
  );
  for (const {
    copiedPassage,
    copyScore,
    error,
    outcome,
    questionId,
  } of results) {
    if (outcome === "failed") {
      console.log(`  ${questionId} (${copyScore}): ${copiedPassage}`);
    } else if (outcome === "not tested") {
      console.log(`  ${questionId}: not tested (${error})`);
    }
  }
}

async function main(): Promise<void> {
  try {
    const models = parseModels(process.argv.slice(2));
    const file: QuestionFile = JSON.parse(
      await readFile("../eval/quote-questions.json", { encoding: "utf8" })
    );
    const sources = await Promise.all(
      file.questions.map(({ id, question }) =>
        retrieveSources([
          { id, parts: [{ text: question, type: "text" }], role: "user" },
        ])
      )
    );

    // Each model has its own rate limit, so they can run side by side.
    const resultsPerModel = await Promise.all(
      models.map((model) => testModel(model.id, file, sources))
    );
    for (const [index, model] of models.entries()) {
      printSummary(model.id, resultsPerModel[index]);
    }

    // "2026-12-14 14:04:05" -> "2026-12-14_140405"
    const startedAt = new Date()
      .toLocaleString("sv-SE")
      .replace(" ", "_")
      .replaceAll(":", "");
    const resultsPath = `../eval/results/quotes_${startedAt}.json`;
    const allResults = resultsPerModel.flat();
    await mkdir("../eval/results", { recursive: true });
    await writeFile(resultsPath, JSON.stringify(allResults, null, 2));
    console.log(`\nSaved to ${resultsPath}`);
    process.exit(allResults.every((r) => r.outcome === "passed") ? 0 : 1);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

main();
