import { answerLabels } from "@/lib/ai/answer-labels";
import { detectLanguage } from "@/lib/ai/answer-language";
import type { ChatMessage } from "@/lib/types";
import { getTextFromMessage } from "@/lib/utils";

// How the line that asks for the user's school or year starts, in each language.
const ASKS_FOR_DETAILS = Object.values(answerLabels).map(
  ({ askDetails }) => `**${askDetails}`
);
const LATIN_SCRIPT = new Set(["en", "latin"]);
const QUESTION_MARK = /[?？]/;
const MAX_REPLY_LENGTH = 60;
// Questions to search for, and the most messages to use for them.
const SEARCHED_QUESTIONS = 2;
const MAX_SEARCHED_MESSAGES = 4;

type UserMessage = {
  text: string;
  // Only gives the details that the answer before it asked for, such as "SILS".
  isReply: boolean;
};

function userMessages(messages: ChatMessage[]): UserMessage[] {
  return messages.flatMap((message, index) => {
    if (message.role !== "user") {
      return [];
    }
    const text = getTextFromMessage(message);
    const previous = messages[index - 1];
    const answer =
      previous?.role === "assistant" ? getTextFromMessage(previous) : "";
    const isReply =
      text.length <= MAX_REPLY_LENGTH &&
      !QUESTION_MARK.test(text) &&
      ASKS_FOR_DETAILS.some((label) => answer.includes(label));
    return [{ isReply, text }];
  });
}

// The latest question and the one before it. A reply such as "SILS" means nothing
// without its question, so it does not count as one.
export function searchText(messages: ChatMessage[]): string {
  const texts: string[] = [];
  let questions = 0;
  for (const { isReply, text } of userMessages(messages).reverse()) {
    if (
      questions === SEARCHED_QUESTIONS ||
      texts.length === MAX_SEARCHED_MESSAGES
    ) {
      break;
    }
    texts.unshift(text);
    questions += isReply ? 0 : 1;
  }
  return texts.join("\n").trim();
}

// The message whose language the answer should be in. A school's name is often in
// Latin letters or kanji whatever the user speaks, so for such a reply this is the
// question before it.
export function languageSample(messages: ChatMessage[]): string {
  const users = userMessages(messages);
  const sample = users.findLast(({ isReply, text }) => {
    const language = detectLanguage(text);
    return !isReply || (language !== null && !LATIN_SCRIPT.has(language));
  });
  return (sample ?? users.at(-1))?.text ?? "";
}
