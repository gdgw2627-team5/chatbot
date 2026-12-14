import { mkdir, readFile, writeFile } from "node:fs/promises";
import { generateText } from "ai";
import type { Language } from "@/lib/ai/answer-labels";
import { chatModels } from "@/lib/ai/models";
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

async function testModel(
  chatModelId: string,
  questions: Question[]
): Promise<TestResult[]> {
  const results: TestResult[] = [];

  for (const question of questions) {
    const questionId = question.id;
    // biome-ignore lint/performance/noAwaitInLoops: await required to prevent API rate limits
    const sources = await retrieveSources([
      {
        id: questionId,
        parts: [{ text: question.question, type: "text" }],
        role: "user",
      },
    ]);
    // Build model instructions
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
    const urls: string[] = sources.map((page) => page[0].sourceUrl);

    const searched =
      question.expectedUrl === null
        ? null
        : urls.includes(question.expectedUrl);

    // Send instructions/prompt to model
    let answer: string;
    try {
      answer = (
        await generateText({
          instructions: modelInstructions,
          model: chatModelId,
          prompt: question.question,
        })
      ).text;
    } catch (err) {
      console.log(`${questionId}: skipping question (${err})`);
      results.push({
        answer: null,
        error: `${err}`,
        matchingLanguage: null,
        model: chatModelId,
        questionId,
        questionPassed: false,
        referenced: false,
        searched,
      });
      continue;
    }

    const matchingLanguage = mainLanguage(answer) === question.language;

    console.log(`\nQuestion: ${question.question}`);
    console.log(`Expected URL(s): ${question.expectedUrl}`);
    console.log(questionId, urls);

    const expectedLink =
      question.expectedUrl === null ? "](http" : `](${question.expectedUrl}`;
    const referenced = answer.includes(expectedLink);
    const citationCorrect =
      question.expectedUrl === null ? !referenced : referenced;
    const questionPassed = citationCorrect && matchingLanguage;

    console.log({ matchingLanguage, questionPassed, referenced, searched });

    const result: TestResult = {
      answer,
      error: null,
      matchingLanguage,
      model: chatModelId,
      questionId,
      questionPassed,
      referenced,
      searched,
    };
    results.push(result);
  }
  return results;
}

export async function main(): Promise<void> {
  try {
    const fileContents: string = await readFile("../eval/questions.json", {
      encoding: "utf8",
    });
    const questions: Question[] = JSON.parse(fileContents);

    // sv-SE formats local time as "2026-12-14 14:04:05"
    const startedAt = new Date()
      .toLocaleString("sv-SE")
      .replace(" ", "_")
      .replaceAll(":", "-");
    const resultsPath = `../eval/results/${startedAt}.json`;
    await mkdir("../eval/results", { recursive: true });

    const allResults: TestResult[] = [];
    for (const chatModel of chatModels) {
      const chatModelId: string = chatModel.id;
      // biome-ignore lint/performance/noAwaitInLoops: await required to prevent API rate limits
      const results = await testModel(chatModelId, questions);
      console.log("-------------");
      console.log(
        `${chatModelId}: ${results.filter((result) => result.questionPassed).length} out of ${questions.length} passed test`
      );
      allResults.push(...results);
      await writeFile(resultsPath, JSON.stringify(allResults, null, 2));
    }
    console.log(`Saved to ${resultsPath}`);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

main();
