import { type ChatModel, chatModels } from "@/lib/ai/models";

export function parseModels(modelFilters: string[]): ChatModel[] {
  if (modelFilters.length === 0) {
    return chatModels;
  }

  for (const filter of modelFilters) {
    if (!chatModels.some((model) => model.id.includes(filter))) {
      const validIds = chatModels.map((model) => model.id).join(", ");
      throw new Error(`No model matches "${filter}". Models: ${validIds}`);
    }
  }

  return chatModels.filter((model) =>
    modelFilters.some((filter) => model.id.includes(filter))
  );
}
