import { chatModels } from "@/lib/ai/models";

const candidateIds = [
  ...chatModels.map((model) => model.id),
  "google/gemini-3.5-flash-lite",
  "sakana/namazu",
  "google/gemini-4-hydrogen",
];

export function parseModels(filters: string[]): { id: string }[] {
  for (const filter of filters) {
    if (!candidateIds.some((id) => id.includes(filter))) {
      throw new Error(
        `No model matches "${filter}". Models: ${candidateIds.join(", ")}`
      );
    }
  }

  return candidateIds
    .filter(
      (id) =>
        filters.length === 0 || filters.some((filter) => id.includes(filter))
    )
    .map((id) => ({ id }));
}
