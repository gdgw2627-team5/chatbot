// Evaluate each model on a question file in eval/, and write a report.
// Go to web/ and run one of the following commands:
// pnpm eval:models <optional: model names, e.g. deepseek namazu>
//   Uses questions.json, which is about the sample data. For another file, add
//   --questions bear-questions.json
// pnpm eval:final
//   The launch check: bear-questions.json on the app's model and the production
//   pages. Needs .env.eval.local, see "Models" in the README.
//
// NOTE: Resolves POSTGRES_URL from .env.local, or .env.eval.local for eval:final.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { convertToModelMessages, generateText } from "ai";
import postgres from "postgres";
import { embedQuery } from "@/lib/ai/embedding";
import { languageSample, searchText } from "@/lib/ai/follow-up";
import { extractKeywords } from "@/lib/ai/keywords";
import { gatewayPrivacy } from "@/lib/ai/models";
import { systemPrompt } from "@/lib/ai/prompts";
import { retrieveSources } from "@/lib/ai/retrieval";
import { searchChunks } from "@/lib/db/queries";
import type { ChatMessage } from "@/lib/types";
import { checkAnswer, type Question, type Sources } from "./check-answer";
import {
  decide,
  describeFollowUps,
  describeProblems,
  formatReport,
  type TestResult,
} from "./eval-report";
import { parseModels } from "./parse-models";

// Answers differ between runs.
const RUNS_PER_QUESTION = 3;
// The live app shares the AI Gateway's limit on simultaneous requests.
const REQUESTS_PER_MODEL = 5;

const search = async (question: string) =>
  searchChunks({
    keywords: extractKeywords(question),
    queryEmbedding: await embedQuery(question),
  });

// Stops the run if the database is unreachable or does not hold the pages that
// the questions expect. Returns a description of the database.
async function checkDatabase(questions: Question[]): Promise<string> {
  const url = process.env.POSTGRES_URL;
  if (!url) {
    throw new Error("POSTGRES_URL is not set");
  }
  const client = postgres(url, { max: 1 });
  try {
    const rows = await client<{ chunks: number; url: string }[]>`
      select source_url as url, count(*)::int as chunks
      from chunks group by source_url`;
    const stored = new Set(rows.map((row) => row.url));
    const missing = new Set(
      questions
        .flatMap(({ expectedUrls }) => expectedUrls)
        .filter((expected) => !stored.has(expected))
    );
    if (missing.size > 0) {
      throw new Error(
        `The database does not hold these expected pages:\n${[...missing].join("\n")}`
      );
    }
    const chunks = rows.reduce((sum, row) => sum + row.chunks, 0);
    return `${new URL(url).hostname} (${rows.length} pages, ${chunks} chunks)`;
  } finally {
    await client.end();
  }
}

// The user and the app take turns.
const conversation = ({
  history = [],
  id,
  question,
}: Question): ChatMessage[] =>
  [...history, question].map((text, index) => ({
    id: `${id}-${index}`,
    parts: [{ text, type: "text" }],
    role: index % 2 === 0 ? "user" : "assistant",
  }));

// retrieveSources returns nothing when the search fails, which would look like
// a question without sources. Search again directly, where errors are thrown.
async function findSources(question: Question): Promise<Sources> {
  const messages = conversation(question);
  const sources = await retrieveSources(messages);
  if (sources.length === 0 && (await search(searchText(messages))).length > 0) {
    throw new Error(`The search failed for ${question.id}`);
  }
  return sources;
}

async function testAnswer(
  model: string,
  question: Question,
  run: number,
  sources: Sources,
  officialNames: string[]
): Promise<TestResult> {
  const result: TestResult = {
    answer: null,
    checks: null,
    error: null,
    model,
    questionId: question.id,
    run,
    seconds: null,
    sourceUrls: sources.map((page) => page[0].sourceUrl),
  };
  const messages = conversation(question);
  const startedAt = performance.now();
  try {
    const { text } = await generateText({
      instructions: systemPrompt({
        question: languageSample(messages),
        sources,
      }),
      messages: await convertToModelMessages(messages),
      model,
      providerOptions: { gateway: gatewayPrivacy },
    });
    return {
      ...result,
      answer: text,
      checks: checkAnswer(text, question, sources, officialNames),
      seconds: Number(((performance.now() - startedAt) / 1000).toFixed(1)),
    };
  } catch (error) {
    return { ...result, error: `${error}` };
  }
}

async function testModel(
  model: string,
  questions: Question[],
  sources: Sources[],
  officialNames: string[]
): Promise<TestResult[]> {
  const tests = questions.flatMap((question, index) =>
    Array.from({ length: RUNS_PER_QUESTION }, (_, run) => ({
      index,
      question,
      run: run + 1,
    }))
  );
  const results: TestResult[] = new Array(tests.length);
  let next = 0;
  // Each worker takes the next test as soon as it is free.
  const work = async () => {
    while (next < tests.length) {
      const position = next;
      next += 1;
      const { index, question, run } = tests[position];
      // biome-ignore lint/performance/noAwaitInLoops: await required to prevent API rate limits
      results[position] = await testAnswer(
        model,
        question,
        run,
        sources[index],
        officialNames
      );
    }
  };
  await Promise.all(Array.from({ length: REQUESTS_PER_MODEL }, work));
  return results;
}

function printSummary(
  model: string,
  questions: Question[],
  results: TestResult[]
) {
  const { criteria, decision } = decide(questions, results);
  console.log(`\n${model}: ${decision}`);
  for (const { met, name, result } of criteria) {
    console.log(`  ${met ? "ok  " : "FAIL"} ${name}: ${result}`);
  }
  console.log(`       ${describeFollowUps(results)}`);
  for (const question of questions) {
    for (const result of results) {
      const problems = describeProblems(result, question);
      if (result.questionId === question.id && problems.length > 0) {
        console.log(
          `  ${question.id} (run ${result.run}): ${problems.join("; ")}`
        );
      }
    }
  }
}

async function main(): Promise<void> {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: { questions: { default: "questions.json", type: "string" } },
    });
    const models = parseModels(positionals);
    const questions: Question[] = JSON.parse(
      await readFile(`../eval/${values.questions}`, { encoding: "utf8" })
    );
    const { officialNames }: { officialNames: string[] } = JSON.parse(
      await readFile("../eval/quote-questions.json", { encoding: "utf8" })
    );

    const database = await checkDatabase(questions);
    console.log(`Database: ${database}`);
    // Fails here, before any model is called, if the key or the search is broken.
    await search(questions[0].question);
    const sources = await Promise.all(questions.map(findSources));

    // "2026-12-14 14:04:05" -> "2026-12-14_140405"
    const startedAt = new Date().toLocaleString("sv-SE");
    const fileName = startedAt.replace(" ", "_").replaceAll(":", "");
    await mkdir("../eval/results", { recursive: true });

    // Each model has its own rate limit, so they can run side by side.
    const resultsPerModel = await Promise.all(
      models.map(({ id }) => testModel(id, questions, sources, officialNames))
    );
    const reports = models.map(({ id: model }, index) => {
      const results = resultsPerModel[index];
      printSummary(model, questions, results);
      return formatReport({ database, model, questions, results, startedAt });
    });

    const resultsPath = `../eval/results/${fileName}`;
    await writeFile(
      `${resultsPath}.json`,
      JSON.stringify(resultsPerModel.flat(), null, 2)
    );
    await writeFile(`${resultsPath}.md`, reports.join("\n\n"));
    console.log(`\nSaved to ${resultsPath}.json and ${resultsPath}.md`);
    process.exit(
      resultsPerModel.every((r) => decide(questions, r).decision === "GO")
        ? 0
        : 1
    );
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

main();
