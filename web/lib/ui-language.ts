// Language picker shared by the whole UI.
// - "auto": screen text follows the browser's language, and answers follow
//   the language the user writes in (the original behaviour).
// - "en" | "ja" | "ko" | "zh": screen text AND answers use that language.
// The choice is kept in localStorage so it survives reloads.
import { useSyncExternalStore } from "react";
import type { Language } from "@/lib/ai/answer-labels";

export type UiLanguage = "auto" | Language;

export const UI_LANGUAGE_OPTIONS: { value: UiLanguage; label: string }[] = [
  { label: "Auto", value: "auto" },
  { label: "English", value: "en" },
  { label: "日本語", value: "ja" },
  { label: "한국어", value: "ko" },
  { label: "中文", value: "zh" },
];

/** Short badge shown on the language button. */
export const UI_LANGUAGE_BADGE: Record<UiLanguage, string> = {
  auto: "Auto",
  en: "EN",
  ja: "日",
  ko: "한",
  zh: "中",
};

export type UiText = {
  greetingTitle: string;
  greetingSubtitle: string;
  placeholder: string;
  editPlaceholder: string;
  emptyHistory: string;
  suggestions: string[];
  newChat: string;
  deleteAll: string;
  disclaimer: string;
  recentChats: string;
  waiting: string;
  languageTooltip: string;
};

export const uiText: Record<Language, UiText> = {
  en: {
    deleteAll: "Delete all",
    disclaimer:
      "Waseda ANSWERS is AI and can make mistakes. Always verify important information.",
    editPlaceholder: "Edit your message...",
    emptyHistory: "Nothing here yet. Ask me anything to get started!",
    greetingSubtitle: "How may I help you today?",
    greetingTitle: "Hi there! I'm",
    languageTooltip: "Language",
    newChat: "New chat",
    placeholder: "Ask me anything...",
    recentChats: "Recent chats",
    suggestions: [
      "What's the credit limit per semester in my school?",
      "Can I take courses offered by another department?",
      "How do I get permission to work part-time on a student visa?",
      "What do I need to renew my residence card?",
    ],
    waiting: "Waiting...",
  },
  ja: {
    deleteAll: "すべて削除",
    disclaimer:
      "Waseda ANSWERSはAIのため、誤りを含むことがあります。重要な情報は必ずご確認ください。",
    editPlaceholder: "メッセージを編集…",
    emptyHistory: "まだチャットはありません。何でも質問してみてください！",
    greetingSubtitle: "どんなことでお手伝いしましょうか？",
    greetingTitle: "こんにちは！私は",
    languageTooltip: "言語",
    newChat: "新しいチャット",
    placeholder: "何でも聞いてください…",
    recentChats: "最近のチャット",
    suggestions: [
      "自分の学部の1学期あたりの履修上限単位数は？",
      "他学部の科目を履修できますか？",
      "留学ビザでアルバイトをするには、どんな許可が必要ですか？",
      "在留カードの更新には何が必要ですか？",
    ],
    waiting: "考え中…",
  },
  ko: {
    deleteAll: "전체 삭제",
    disclaimer:
      "Waseda ANSWERS는 AI라서 실수할 수 있어요. 중요한 정보는 꼭 확인하세요.",
    editPlaceholder: "메시지 수정...",
    emptyHistory: "아직 채팅이 없어요. 무엇이든 물어보세요!",
    greetingSubtitle: "무엇을 도와드릴까요?",
    greetingTitle: "안녕하세요! 저는",
    languageTooltip: "언어",
    newChat: "새 채팅",
    placeholder: "무엇이든 물어보세요...",
    recentChats: "최근 채팅",
    suggestions: [
      "내 학부의 학기당 최대 이수 학점은 몇 학점인가요?",
      "다른 학부 과목도 수강할 수 있나요?",
      "유학 비자로 아르바이트를 하려면 어떤 허가가 필요한가요?",
      "재류카드를 갱신하려면 무엇이 필요한가요?",
    ],
    waiting: "생각하는 중...",
  },
  zh: {
    deleteAll: "全部删除",
    disclaimer: "Waseda ANSWERS 是 AI，可能会出错。重要信息请务必核实。",
    editPlaceholder: "编辑消息…",
    emptyHistory: "这里还没有对话。随便问点什么开始吧！",
    greetingSubtitle: "今天有什么可以帮你的？",
    greetingTitle: "你好！我是",
    languageTooltip: "语言",
    newChat: "新对话",
    placeholder: "有什么问题尽管问…",
    recentChats: "最近对话",
    suggestions: [
      "我所在学部每学期的学分上限是多少？",
      "我可以选修其他学部开设的课程吗？",
      "持留学签证打工需要办理什么许可？",
      "更新在留卡需要准备什么？",
    ],
    waiting: "思考中…",
  },
};

const STORAGE_KEY = "waseda-answers-language";
const listeners = new Set<() => void>();
let current: UiLanguage | null = null;

const isUiLanguage = (value: unknown): value is UiLanguage =>
  UI_LANGUAGE_OPTIONS.some((option) => option.value === value);

function readLanguage(): UiLanguage {
  if (current) {
    return current;
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    current = isUiLanguage(saved) ? saved : "auto";
  } catch {
    current = "auto";
  }
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const noopSubscribe = () => () => {
  // Nothing to unsubscribe from.
};

export function setUiLanguage(language: UiLanguage) {
  current = language;
  try {
    window.localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Storage can be unavailable (private mode); the choice still applies
    // until the page is reloaded.
  }
  for (const listener of listeners) {
    listener();
  }
}

/** The picked option, including "auto". "auto" during server rendering. */
export function useUiLanguage(): UiLanguage {
  return useSyncExternalStore(subscribe, readLanguage, () => "auto");
}

function browserLanguage(): Language {
  const code = navigator.language.toLowerCase();
  if (code.startsWith("ja")) {
    return "ja";
  }
  if (code.startsWith("ko")) {
    return "ko";
  }
  if (code.startsWith("zh")) {
    return "zh";
  }
  return "en";
}

/** Screen text for the current choice. English until the page has loaded,
 *  so the server-rendered HTML always matches the first browser render. */
export function useUiText(): UiText {
  const picked = useUiLanguage();
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  if (!hydrated) {
    return uiText.en;
  }
  return uiText[picked === "auto" ? browserLanguage() : picked];
}

/** Language every answer must be written in, or undefined for "auto". */
export function getAnswerLanguage(): Language | undefined {
  const picked = readLanguage();
  return picked === "auto" ? undefined : picked;
}
