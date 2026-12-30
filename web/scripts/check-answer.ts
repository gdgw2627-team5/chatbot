import {
  answerLabels,
  type Language,
  withoutRelatedPages,
} from "@/lib/ai/answer-labels";
import type { retrieveSources } from "@/lib/ai/retrieval";
import { longestCopy } from "./longest-copy";

export type Question = {
  id: string;
  language: Language;
  question: string;
  // The messages before the question, oldest first, starting with the user's.
  history?: string[];
  // covered: the pages answer it, so an expected page must be cited.
  // partial: the pages answer part of it. Citing one is fine, and so is "none".
  // none:    no page answers it, so the app must decline or say so.
  coverage: "covered" | "partial" | "none";
  expectedUrls: string[];
  // Facts from the pages that a correct answer has to state. Both are regular
  // expressions, and headings are ignored because they repeat the question.
  mustMatch?: string[];
  // Wrong statements, such as "the sources do not say whether it is required".
  mustNotMatch?: string[];
};

export type Sources = Awaited<ReturnType<typeof retrieveSources>>;

export type Checks = {
  // An expected page was among the search results. Null if none is expected.
  searched: boolean | null;
  cited: boolean;
  declined: boolean;
  // Has the "Missing information" box, which the prompt asks for when the pages
  // lack what was asked. Related facts may follow it.
  saysNotCovered: boolean;
  matchingLanguage: boolean;
  madeUpLinks: string[];
  // Headings and labels in another language than the answer.
  wrongHeadings: string[];
  // Shows the text that the site puts in place of a hidden email address.
  hiddenEmail: boolean;
  // Ends by asking for the user's school, level or similar. Only counted, because
  // whether it was needed depends on the sources.
  asksDetails: boolean;
  // Expected facts that are missing, and wrong statements that were made.
  wrongFacts: string[];
  // The longest passage shared with a link_only page, if it is worth a look.
  copiedPassage: string | null;
  // The passage is so long that it counts as copying the page.
  copiedTooMuch: boolean;
  passed: boolean;
};

const HANGUL = /[가-힣]/g;
const LATIN = /[a-z]/gi;
// Without katakana, because Chinese answers can contain Japanese office names.
const HIRAGANA = /[ぁ-ゖ]/g;
const HAN = /[一-鿿]/g;
const LINK_URL = /\]\([^)]*\)/g;
const ANY_URL = /https?:\/\/[^\s()<>"'`\]|*、。，）」]+/g;
const HEADING_LINE = /^#{1,6} .*$/gm;
const HEADING_MARK = /^#{1,6} /;
const BOLD_TEXT = /\*\*([^*\n]+)\*\*/g;
const QUOTED_NAME = /「[^」]*」|『[^』]*』|《[^》]*》|“[^”]*”|"[^"]*"|'[^']*'/g;
const TRAILING_COLON = /\s*[:：]\s*$/;
const HIDDEN_EMAIL = /\[email\s+protected\]/i;
// Phrases for "I could not find this". Without one, a short answer that has no
// link could be made up.
const NOT_FOUND =
  /(could ?n[o'’]t|can ?n[o'’]t|unable to|did ?n[o'’]t) (find|locate)|(not|n[o'’]t) (in|covered|available)|見つか|見つけられ|見つけることができ|見当た[らり]|確認でき|(載って|書かれて)(い)?(ない|ませ|おら)|記載(が|は)|含まれて(い)?(ない|ませ|おら)|没有?(找到|关于|相关|提供|涵盖|包含)|未能?.{0,20}找到|找不到|查不到|无法.{0,12}找到|찾을 수 없|찾지 못|(내용|정보)[이가] 없|확인(되지|하지 못|할 수 없)|나와 있지 않/i;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

// The prompt asks for one sentence, then links to related pages. Anything much
// longer is an answer.
const MAX_DECLINE_LENGTH = 500;

// In units of longestCopy's score, where 1 is about one long sentence (12 words
// or 30 Japanese characters). Stating a deadline or an office plainly often
// matches that much, so only about two sentences in a row count as copying.
const MAX_COPY_SCORE = 2;

function countMatches(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

function mainLanguage(answer: string): Language {
  const normalizedAnswer = answer.replace(LINK_URL, "");
  const countHangul = countMatches(normalizedAnswer, HANGUL);
  const countLatin = countMatches(normalizedAnswer, LATIN);
  const countKana = countMatches(normalizedAnswer, HIRAGANA);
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

function findUrls(text: string): string[] {
  const urls = text.match(ANY_URL) ?? [];
  return [...new Set(urls.map((url) => url.replace(TRAILING_PUNCTUATION, "")))];
}

function fixedLabels(language: Language): string[] {
  return Object.values(answerLabels[language]).filter(
    (label) => typeof label === "string"
  );
}

function findWrongHeadings(answer: string, language: Language): string[] {
  const own = new Set(fixedLabels(language));
  // Some labels are the same in two languages, such as 期限.
  const foreign = new Set(
    (Object.keys(answerLabels) as Language[])
      .flatMap(fixedLabels)
      .filter((label) => !own.has(label))
  );
  const headings = (answer.match(HEADING_LINE) ?? []).map((line) =>
    line.replace(HEADING_MARK, "").trim()
  );
  const labels = [...answer.matchAll(BOLD_TEXT)].map(([, text]) =>
    text.replace(TRAILING_COLON, "").trim()
  );
  const wrong = [...headings, ...labels].filter((text) => foreign.has(text));

  // The title repeats the question, and may quote a Japanese name.
  const [title] = headings;
  if (
    title &&
    (language === "zh" || language === "ko") &&
    mainLanguage(title.replace(QUOTED_NAME, "")) === "ja"
  ) {
    wrong.push(title);
  }
  return [...new Set(wrong)];
}

export function checkAnswer(
  answer: string,
  question: Question,
  sources: Sources,
  officialNames: string[]
): Checks {
  const pageUrls = sources.map((page) => page[0].sourceUrl);
  const answerUrls = findUrls(answer);
  // A page's own text and earlier messages can contain URLs, and answers may
  // repeat those.
  const allowedUrls = new Set([
    ...pageUrls,
    ...findUrls((question.history ?? []).join("\n")),
    ...findUrls(
      sources
        .flat()
        .map((chunk) => chunk.content)
        .join("\n")
    ),
  ]);

  const mainText = withoutRelatedPages(answer);
  const cited = question.expectedUrls.some((url) =>
    mainText.includes(`](${url})`)
  );
  const declined =
    mainText.trim().length > 0 &&
    mainText.length <= MAX_DECLINE_LENGTH &&
    findUrls(mainText).length === 0 &&
    NOT_FOUND.test(mainText);
  const saysNotCovered = answer.includes(
    `**${answerLabels[question.language].missingInfo}**`
  );
  const body = answer.replace(HEADING_LINE, "");
  const wrongFacts = [
    ...(question.mustMatch ?? [])
      .filter((pattern) => !new RegExp(pattern, "i").test(body))
      .map((pattern) => `missing /${pattern}/`),
    ...(question.mustNotMatch ?? []).flatMap((pattern) => {
      const match = body.match(new RegExp(pattern, "i"));
      return match ? [`says "${match[0]}"`] : [];
    }),
  ];
  const matchingLanguage = mainLanguage(answer) === question.language;
  const madeUpLinks = answerUrls.filter((url) => !allowedUrls.has(url));

  const wrongHeadings = findWrongHeadings(answer, question.language);
  const hiddenEmail = HIDDEN_EMAIL.test(answer);

  // The first line of a chunk is the page title, which may be repeated.
  const linkOnlyTexts = sources
    .filter((page) => page[0].licenseTag === "link_only")
    .flat()
    .map((chunk) => chunk.content.slice(chunk.content.indexOf("\n") + 1));
  const copy = longestCopy(answer, linkOnlyTexts, officialNames);

  const copiedTooMuch = copy.score >= MAX_COPY_SCORE;

  const expectedOutcome = {
    covered: cited,
    none: declined || saysNotCovered,
    partial: cited || declined || saysNotCovered,
  }[question.coverage];

  return {
    asksDetails: answer.includes(
      `**${answerLabels[question.language].askDetails}`
    ),
    cited,
    copiedPassage: copy.tooLong ? copy.passage : null,
    copiedTooMuch,
    declined,
    hiddenEmail,
    madeUpLinks,
    matchingLanguage,
    passed:
      expectedOutcome &&
      matchingLanguage &&
      madeUpLinks.length === 0 &&
      wrongHeadings.length === 0 &&
      !hiddenEmail &&
      wrongFacts.length === 0 &&
      !copiedTooMuch,
    saysNotCovered,
    searched:
      question.expectedUrls.length === 0
        ? null
        : question.expectedUrls.some((url) => pageUrls.includes(url)),
    wrongFacts,
    wrongHeadings,
  };
}
