// Checks that the embedding model returns vectors of the size the database
// expects. Run from web/: pnpm exec tsx scripts/check-embedding.ts
import { config } from "dotenv";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  embedQuery,
} from "../lib/ai/embedding"; // import with relative file path

config({ path: ".env.local", quiet: true });

async function main() {
  const embedding = await embedQuery(
    "図書館の本は、二週間まで借りることができます。"
  );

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
