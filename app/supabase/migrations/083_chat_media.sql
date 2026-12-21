-- 083 · Photos and videos in the guest chat
--
-- A chat line may now carry one photo or video. The file itself lives in the
-- private Storage bucket "chat-media" (created by the app on first upload,
-- lib/chat-media.ts), under <booking id>/…; the row keeps its path and type.
-- Both sides see it through short-lived signed links, never a public URL.
--
-- body may now be empty, for a line that is only a photo.
--
-- Safe to re-run.

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_path TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_type TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_size INTEGER;

ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_body_check;
ALTER TABLE chat_messages ADD CONSTRAINT chat_messages_body_check
  CHECK (char_length(body) <= 2000 AND (char_length(body) >= 1 OR attachment_path IS NOT NULL));
