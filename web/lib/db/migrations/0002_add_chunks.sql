CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TABLE "chunks" (
	"chunk_index" integer NOT NULL,
	"content" text NOT NULL,
	"content_hash" text NOT NULL,
	"embedding" vector(768) NOT NULL,
	"fetched_at" timestamp DEFAULT now() NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"language" varchar NOT NULL,
	"license_tag" varchar NOT NULL,
	"source_updated_at" timestamp,
	"source_url" text NOT NULL,
	"title" text NOT NULL,
	CONSTRAINT "chunks_content_hash_unique" UNIQUE("content_hash"),
	CONSTRAINT "chunks_language_check" CHECK ("chunks"."language" in ('ja', 'en', 'zh', 'ko')),
	CONSTRAINT "chunks_license_tag_check" CHECK ("chunks"."license_tag" in ('government_standard_terms', 'free_reprint', 'link_only'))
);
--> statement-breakpoint
CREATE INDEX "chunks_content_trgm_idx" ON "chunks" USING gin ("content" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "chunks_embedding_idx" ON "chunks" USING hnsw ("embedding" vector_cosine_ops);