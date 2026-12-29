// About one long sentence. A practical limit, not a legal one.
const MAX_WORDS = 12;
const MAX_CJK_CHARACTERS = 30;

const LINK_URL = /\]\([^)]*\)/g;
// One Japanese or Chinese character, or one word in any other script.
const TOKEN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー])[\p{L}\p{N}])+/gu;
const CJK = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]$/u;

// Stands for an official name in the answer, and never occurs in a source.
const NAME_TOKEN = " officialnameplaceholder ";

function normalize(text: string): string {
  return text.replace(LINK_URL, "]").normalize("NFKC").toLowerCase();
}

function tokenize(text: string): string[] {
  return normalize(text).match(TOKEN) ?? [];
}

function hideNames(answer: string, names: string[]): string {
  // Longest first, so that a name inside another one does not split it.
  const longestFirst = [...names].sort((a, b) => b.length - a.length);
  let hidden = normalize(answer);
  for (const name of longestFirst) {
    hidden = hidden.replaceAll(normalize(name), NAME_TOKEN);
  }
  return hidden;
}

// 1 or more means the passage is too long.
function copyScore(tokens: string[]): number {
  const cjk = tokens.filter((token) => CJK.test(token)).length;
  return cjk / MAX_CJK_CHARACTERS + (tokens.length - cjk) / MAX_WORDS;
}

/**
 * The longest passage that the answer shares word for word with a source.
 * Official names may be repeated, so they end a passage.
 */
export function longestCopy(
  answer: string,
  sources: string[],
  officialNames: string[] = []
) {
  const answerTokens = tokenize(hideNames(answer, officialNames));
  let longest: string[] = [];
  let score = 0;

  for (const source of sources) {
    // previous[i]: length of the match ending at answer token i - 1.
    let previous = new Array<number>(answerTokens.length + 1).fill(0);
    for (const token of tokenize(source)) {
      const current = new Array<number>(answerTokens.length + 1).fill(0);
      for (let i = 1; i <= answerTokens.length; i += 1) {
        if (answerTokens[i - 1] === token) {
          current[i] = previous[i - 1] + 1;
          const passage = answerTokens.slice(i - current[i], i);
          const passageScore = copyScore(passage);
          if (passageScore > score) {
            longest = passage;
            score = passageScore;
          }
        }
      }
      previous = current;
    }
  }

  return { passage: longest.join(" "), score, tooLong: score >= 1 };
}
