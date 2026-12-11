// Fixed headings and labels for answers, so the model copies them instead of
// translating them. Used by the system prompt and by the browser (the Sources
// label), so this file must stay free of server-only code.
import type { Chunk } from "@/lib/db/schema";

export type Language = Chunk["language"];

export type AnswerLabels = {
  beforeYouGo: string;
  bring: string;
  checkApplies: string;
  cost: string;
  deadline: string;
  keyFacts: string;
  notFullyCovered: string;
  rules: string;
  sourcesUsed: (count: number) => string;
  steps: string;
  where: string;
  whoToContact: string;
};

export const answerLabels: Record<Language, AnswerLabels> = {
  en: {
    beforeYouGo: "Before you go",
    bring: "Bring",
    checkApplies: "Check this applies to you",
    cost: "Cost",
    deadline: "Deadline",
    keyFacts: "Key facts",
    notFullyCovered: "Not fully covered",
    rules: "Rules",
    sourcesUsed: (count) =>
      `Used ${count} ${count === 1 ? "source" : "sources"}`,
    steps: "Steps",
    where: "Where",
    whoToContact: "Who to contact",
  },
  ja: {
    beforeYouGo: "事前にご確認ください",
    bring: "必要な持ち物",
    checkApplies: "ご自身が対象かご確認ください",
    cost: "費用",
    deadline: "期限",
    keyFacts: "ポイント",
    notFullyCovered: "一部の情報しか確認できませんでした",
    rules: "条件・ルール",
    sourcesUsed: (count) => `参照した情報源（${count}件）`,
    steps: "手続きの流れ",
    where: "窓口・場所",
    whoToContact: "お問い合わせ先",
  },
  ko: {
    beforeYouGo: "방문 전 확인 사항",
    bring: "준비물",
    checkApplies: "본인에게 해당되는지 확인하세요",
    cost: "비용",
    deadline: "기한",
    keyFacts: "주요 내용",
    notFullyCovered: "일부 정보만 확인되었습니다",
    rules: "조건 및 규정",
    sourcesUsed: (count) => `참고한 출처 ${count}개`,
    steps: "진행 순서",
    where: "접수처",
    whoToContact: "문의처",
  },
  zh: {
    beforeYouGo: "办理前请确认",
    bring: "所需材料",
    checkApplies: "请确认是否适用于您的情况",
    cost: "费用",
    deadline: "期限",
    keyFacts: "要点",
    notFullyCovered: "仅找到部分信息",
    rules: "条件与规定",
    sourcesUsed: (count) => `已参考 ${count} 个来源`,
    steps: "办理流程",
    where: "办理地点",
    whoToContact: "咨询窗口",
  },
};

const HANGUL = /[가-힯]/;
const KANA = /[぀-ヿ]/;
const HAN = /[一-鿿]/;

// Japanese text also contains Han characters, so kana is checked first: it is
// what tells Japanese apart from Chinese. A short kanji-only message such as
// "在留期間更新" is read as Chinese.
export function detectLanguage(text: string): Language {
  if (HANGUL.test(text)) {
    return "ko";
  }
  if (KANA.test(text)) {
    return "ja";
  }
  if (HAN.test(text)) {
    return "zh";
  }
  return "en";
}
