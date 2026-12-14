import { readFile } from "node:fs/promises";
import { generateText } from "ai";
import type { Language } from "@/lib/ai/answer-labels";
import { chatModels } from "@/lib/ai/models";
import { systemPrompt } from "@/lib/ai/prompts";
import { getLanguageModel } from "@/lib/ai/providers";
import { retrieveSources } from "@/lib/ai/retrieval";

type Question = {
  id: string;
  language: Language;
  question: string;
  expectedUrl: string | null;
};

export async function main(): Promise<void> {
  try {
    const fileContents: string = await readFile("../eval/questions.json", {
      encoding: "utf8",
    });
    const questions: Question[] = JSON.parse(fileContents);
    for (const question of questions) {
      // biome-ignore lint/performance/noAwaitInLoops: need await to prevent API rate limits
      const sources = await retrieveSources([
        {
          id: question.id,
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
      console.log(question.id, urls);
      // Send instructions/prompt to model
      const model = getLanguageModel(chatModels[0].id);
      const answer = await generateText({
        instructions: modelInstructions,
        model,
        prompt: question.question,
      });
      // now that we have answer we want to see three things
      // retrieved: (indexed) urls include question.expectedUrl?
      // cited: answer.includes(expectedUrl)?
      // passed: if expectedUrl is not null, is cited true; else if answer has no links
      console.log(answer.text);
      break;
    }
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

main();
