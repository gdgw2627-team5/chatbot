// Matches either of these, scanning the text once so that no part counts twice:
// - A run of kanji or katakana, with any Latin letters and digits attached to it:
//   科目登録, レポートBOX, D群科目. Hiragana ends a run, so particles are left out.
// - A Latin word with at least two capitals: GPA, COE, MyWaseda. Ordinary words are
//   left out because a word such as "renew" also appears on unrelated pages.
const KEYWORD =
  /[A-Za-z0-9]*[\p{Script=Han}\p{Script=Katakana}ー][\p{Script=Han}\p{Script=Katakana}ーA-Za-z0-9]+|\b[A-Za-z0-9]*[A-Z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*\b/gu;

const MAX_KEYWORDS = 20;

// The terms of a question that are worth matching exactly. They contain only
// letters and digits, so they are safe to use in a LIKE pattern.
export function extractKeywords(text: string): string[] {
  // Page text is NFKC-normalized at ingest.
  const matches = text.normalize("NFKC").match(KEYWORD) ?? [];
  return [...new Set(matches)].slice(0, MAX_KEYWORDS);
}
