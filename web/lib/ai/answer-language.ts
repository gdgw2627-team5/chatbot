const HANGUL = /\p{Script=Hangul}/u;
const HIRAGANA = /\p{Script=Hiragana}/u;
const EAST_ASIAN =
  /[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
// Common in Chinese questions and not used in Japanese.
const CHINESE_ONLY =
  /[这哪么吗们为说请问时间对开关过还让从给证费办续应该怎呢吧您你這麼嗎們]/u;
const LATIN_WORD = /\p{Script=Latin}+/gu;

type DetectedLanguage = "ja" | "ko" | "latin" | "zh";

const RULES: Record<DetectedLanguage, string> = {
  ja: "Write the whole answer in Japanese.",
  ko: "Write the whole answer in Korean.",
  // Latin letters are not always English.
  latin:
    "The user's latest message is not in Japanese, Chinese or Korean. Write the whole answer, headings included, in the language of that message (English if it is in English), even though many sources are in Japanese.",
  zh: "Write the whole answer in Chinese, not in Japanese, using the same kind of characters (simplified or traditional) as the user's latest message.",
};

// Returns null when the characters do not settle it: 在留期間更新 can be Chinese
// or Japanese, and the prompt has a rule for that.
export function detectLanguage(message: string): DetectedLanguage | null {
  const latinWords = message.match(LATIN_WORD)?.length ?? 0;
  // An English question can quote a Japanese term, and the other way round.
  const mostlyEastAsian = latinWords < 3;

  if (HANGUL.test(message)) {
    return mostlyEastAsian ? "ko" : null;
  }
  if (CHINESE_ONLY.test(message)) {
    // Before Japanese, because a Chinese question can quote a Japanese term.
    return mostlyEastAsian ? "zh" : null;
  }
  if (HIRAGANA.test(message)) {
    return mostlyEastAsian ? "ja" : null;
  }
  if (latinWords >= 3 || (latinWords > 0 && !EAST_ASIAN.test(message))) {
    return "latin";
  }
  return null;
}

// The sources are mostly Japanese, and the model sometimes answers in their
// language instead of the user's. Naming the language prevents that.
export function answerLanguageRule(message: string): string | null {
  const language = detectLanguage(message);
  return language && RULES[language];
}
