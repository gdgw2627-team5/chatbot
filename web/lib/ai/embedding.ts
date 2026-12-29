import { embed } from "ai"; // from ai import embed
import { gatewayPrivacy } from "@/lib/ai/models";

export const EMBEDDING_MODEL = "google/gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768; // should match vector(ts)

export async function embedQuery(text: string): Promise<number[]> {
  const { embedding } = await embed({
    model: EMBEDDING_MODEL,
    providerOptions: {
      gateway: gatewayPrivacy,
      google: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_QUERY",
      },
    },
    telemetry: { recordInputs: false, recordOutputs: false },
    value: text,
  });
  return embedding;
}
