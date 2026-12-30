// Fixed headings and labels for answers, so the model copies them instead of
// translating them. Used by the system prompt and by the browser (the Sources
// label), so this file must stay free of server-only code.
import type { Chunk } from "@/lib/db/schema";

export type Language = Chunk["language"];

// The language of the app's own text. There is no language switch yet.
export const UI_LANGUAGE: Language = "en";

export type AnswerLabels = {
  askDetails: string;
  bring: string;
  checkApplies: string;
  contact: string;
  cost: string;
  deadline: string;
  keepInMind: string;
  keyFacts: string;
  missingInfo: string;
  relatedPages: string;
  rules: string;
  sourcesUsed: (count: number) => string;
  steps: string;
  where: string;
};

export const answerLabels: Record<Language, AnswerLabels> = {
  en: {
    askDetails: "Narrow this down",
    bring: "Bring",
    checkApplies: "Make sure this applies to you",
    contact: "Contact",
    cost: "Cost",
    deadline: "Deadline",
    keepInMind: "Keep in mind",
    keyFacts: "Key facts",
    missingInfo: "Missing information",
    relatedPages: "Related pages",
    rules: "Rules",
    sourcesUsed: (count) =>
      `Used ${count} ${count === 1 ? "source" : "sources"}`,
    steps: "Steps",
    where: "Where",
  },
  ja: {
    askDetails: "より詳しいご案内のために",
    bring: "必要な持ち物",
    checkApplies: "ご自身が対象かご確認ください",
    contact: "お問い合わせ先",
    cost: "費用",
    deadline: "期限",
    keepInMind: "注意事項",
    keyFacts: "ポイント",
    missingInfo: "確認できなかった情報",
    relatedPages: "関連ページ",
    rules: "条件・ルール",
    sourcesUsed: (count) => `参照した情報源（${count}件）`,
    steps: "手続きの流れ",
    where: "窓口・場所",
  },
  ko: {
    askDetails: "더 정확한 안내를 위해",
    bring: "준비물",
    checkApplies: "본인에게 해당되는지 확인하세요",
    contact: "문의처",
    cost: "비용",
    deadline: "기한",
    keepInMind: "유의 사항",
    keyFacts: "주요 내용",
    missingInfo: "확인되지 않은 정보",
    relatedPages: "관련 페이지",
    rules: "조건 및 규정",
    sourcesUsed: (count) => `참고한 출처 ${count}개`,
    steps: "진행 순서",
    where: "접수처",
  },
  zh: {
    askDetails: "为了更准确地回答",
    bring: "所需材料",
    checkApplies: "请确认是否适用于您的情况",
    contact: "咨询窗口",
    cost: "费用",
    deadline: "期限",
    keepInMind: "注意事项",
    keyFacts: "要点",
    missingInfo: "未找到的信息",
    relatedPages: "相关页面",
    rules: "条件与规定",
    sourcesUsed: (count) => `已参考 ${count} 个来源`,
    steps: "办理流程",
    where: "办理地点",
  },
};

// The text before the list of related pages. Those links only point to further
// reading, so they do not count as sources of the answer.
export function withoutRelatedPages(answer: string): string {
  return Object.values(answerLabels).reduce(
    (text, { relatedPages }) => text.split(`**${relatedPages}`)[0],
    answer
  );
}
