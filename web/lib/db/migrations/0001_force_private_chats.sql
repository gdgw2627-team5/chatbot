-- Chats must never be public. Make any existing public chats private first,
-- then add a constraint so the database rejects any future public chat.
UPDATE "Chat" SET "visibility" = 'private' WHERE "visibility" <> 'private';
--> statement-breakpoint
ALTER TABLE "Chat" DROP CONSTRAINT IF EXISTS "chat_visibility_private_only";
--> statement-breakpoint
ALTER TABLE "Chat" ADD CONSTRAINT "chat_visibility_private_only" CHECK ("visibility" = 'private');
