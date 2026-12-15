// Evaluate each model on all questions in eval/questions.json.
// Go to web/ and run the following command:
// pnpm eval:models <optional: model names, e.g. deepseek namazu>
//
// NOTE: Resolves POSTGRES_URL from .env.local.
// To evaluate on test pages, set POSTGRES_URL to the local database.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { generateText } from "ai";
import type { Language } from "@/lib/ai/answer-labels";
import { type ChatModel, chatModels } from "@/lib/ai/models";
import { systemPrompt } from "@/lib/ai/prompts";
import { retrieveSources } from "@/lib/ai/retrieval";

const HANGUL = /[가-힣]/g;
const LATIN = /[a-z]/gi;
const KANA = /[ぁ-ゖァ-ヺ]/g;
const HAN = /[一-鿿]/g;
const LINK_URL = /\]\([^)]*\)/g;

function countMatches(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

function mainLanguage(answer: string): Language {
  const normalizedAnswer = answer.replace(LINK_URL, "");
  const countHangul = countMatches(normalizedAnswer, HANGUL);
  const countLatin = countMatches(normalizedAnswer, LATIN);
  const countKana = countMatches(normalizedAnswer, KANA);
  const countHan = countMatches(normalizedAnswer, HAN);

  const total = countHangul + countLatin + countKana + countHan;

  if (countHangul / total > 0.5) {
    return "ko";
  }
  if (countLatin / total > 0.5) {
    return "en";
  }
  if (countKana / total > 0.1) {
    return "ja";
  }
  return "zh";
}

type Question = {
  id: string;
  language: Language;
  question: string;
  expectedUrl: string | null;
};

type TestResult = {
  model: string;
  questionId: string;
  searched: boolean | null;
  referenced: boolean;
  matchingLanguage: boolean | null;
  questionPassed: boolean;
  answer: string | null;
  error: string | null;
};

async function testQuestion(
  chatModelId: string,
  question: Question
): Promise<TestResult> {
  const sources = await retrieveSources([
    {
      id: question.id,
      parts: [{ text: question.question, type: "text" }],
      role: "user",
    },
  ]);
  const urls: string[] = sources.map((page) => page[0].sourceUrl);
  const searched =
    question.expectedUrl === null ? null : urls.includes(question.expectedUrl);

  const modelInstructions = systemPrompt({
    language: question.language,
    requestHints: {
      city: undefined,
      country: undefined,
      latitude: undefined,
      longitude: undefined,
    },
    sources,
    supportsTools: false,
  });

  let answer: string;
  try {
    answer = (
      await generateText({
        instructions: modelInstructions,
        model: chatModelId,
        prompt: question.question,
      })
    ).text;
  } catch (error) {
    console.log(`${question.id}: skipping question (${error})`);
    return {
      answer: null,
      error: `${error}`,
      matchingLanguage: null,
      model: chatModelId,
      questionId: question.id,
      questionPassed: false,
      referenced: false,
      searched,
    };
  }

  const matchingLanguage = mainLanguage(answer) === question.language;
  const expectedLink =
    question.expectedUrl === null ? "](http" : `](${question.expectedUrl}`;
  const referenced = answer.includes(expectedLink);
  const citationCorrect =
    question.expectedUrl === null ? !referenced : referenced;
  const questionPassed = citationCorrect && matchingLanguage;

  console.log(`\nQuestion: ${question.question}`);
  console.log(`Expected URL(s): ${question.expectedUrl}`);
  console.log(question.id, urls);
  console.log({ matchingLanguage, questionPassed, referenced, searched });

  return {
    answer,
    error: null,
    matchingLanguage,
    model: chatModelId,
    questionId: question.id,
    questionPassed,
    referenced,
    searched,
  };
}

async function testModel(
  chatModelId: string,
  questions: Question[]
): Promise<TestResult[]> {
  const results: TestResult[] = [];
  for (const question of questions) {
    // biome-ignore lint/performance/noAwaitInLoops: await required to prevent API rate limits
    results.push(await testQuestion(chatModelId, question));
  }
  return results;
}

function parseModels(modelFilters: string[]): ChatModel[] {
  if (modelFilters.length === 0) {
    return chatModels;
  }

  for (const filter of modelFilters) {
    if (!chatModels.some((model) => model.id.includes(filter))) {
      const validIds = chatModels.map((model) => model.id).join(", ");
      throw new Error(`No model matches "${filter}". Models: ${validIds}`);
    }
  }

  return chatModels.filter((model) =>
    modelFilters.some((filter) => model.id.includes(filter))
  );
}

async function main(): Promise<void> {
  try {
    const models = parseModels(process.argv.slice(2));
    const fileContents: string = await readFile("../eval/questions.json", {
      encoding: "utf8",
    });
    const questions: Question[] = JSON.parse(fileContents);

    // "2026-12-14 14:04:05" -> "2026-12-14_140405"
    const startedAt = new Date()
      .toLocaleString("sv-SE")
      .replace(" ", "_")
      .replaceAll(":", "");
    const resultsPath = `../eval/results/${startedAt}.json`;
    await mkdir("../eval/results", { recursive: true });

    const allResults: TestResult[] = [];
    for (const chatModel of models) {
      // biome-ignore lint/performance/noAwaitInLoops: await required to prevent API rate limits
      const results = await testModel(chatModel.id, questions);
      console.log("-------------");
      console.log(
        `${chatModel.id}: ${results.filter((result) => result.questionPassed).length} out of ${questions.length} passed test`
      );
      allResults.push(...results);
      await writeFile(resultsPath, JSON.stringify(allResults, null, 2));
    }
    console.log(`Saved to ${resultsPath}`);
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

main();
