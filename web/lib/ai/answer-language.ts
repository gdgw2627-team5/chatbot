const HANGUL = /\p{Script=Hangul}/u;
const HIRAGANA = /\p{Script=Hiragana}/u;
const EAST_ASIAN =
  /[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
// Common in Chinese questions and not used in Japanese.
const CHINESE_ONLY =
  /[这哪么吗们为说请问时间对开关过还让从给证费办续应该怎呢吧您你這麼嗎們]/u;
const LATIN_WORD = /\p{Script=Latin}+/gu;

// Common in English questions and rare in other languages.
const ENGLISH_WORD =
  /\b(the|how|what|when|where|which|why|does|can|should|my|and|with)\b/i;

// latin: some language in Latin letters, probably not English.
type DetectedLanguage = "en" | "ja" | "ko" | "latin" | "zh";

const RULES: Record<DetectedLanguage, string> = {
  en: "Write the whole answer in English, even if the user's latest message is only a name in Japanese.",
  ja: "Write the whole answer in Japanese.",
  ko: "Write the whole answer in Korean.",
  // Latin letters are not always English.
  latin:
    "Write the whole answer, headings included, in the language of the user's latest question (English if the question is in English), even though the language of the cited sources may be different.",
  zh: "Write the whole answer in Chinese, not in Japanese, using the same kind of characters (Simplified or Traditional) as the user's latest question.",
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
    return ENGLISH_WORD.test(message) ? "en" : "latin";
  }
  return null;
}

// The sources are mostly Japanese, and the model sometimes answers in their
// language instead of the user's. Naming the language prevents that.
export function answerLanguageRule(message: string): string | null {
  const language = detectLanguage(message);
  return language && RULES[language];
}
