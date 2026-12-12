// Checks that the embedding model returns vectors of the size the database
// expects. Run from web/: pnpm exec tsx scripts/check-embedding.ts
import { embed } from "ai";
import { config } from "dotenv";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "../lib/ai/embedding";

config({ path: ".env.local", quiet: true });

async function main() {
  const { embedding } = await embed({
    model: EMBEDDING_MODEL,
    providerOptions: {
      google: { outputDimensionality: EMBEDDING_DIMENSIONS },
    },
    value: "図書館の本は、二週間まで借りることができます。",
  });

  console.log("length:", embedding.length);
  console.log("first 3:", embedding.slice(0, 3));

  if (embedding.length !== EMBEDDING_DIMENSIONS) {
    console.error(`expected length ${EMBEDDING_DIMENSIONS}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
