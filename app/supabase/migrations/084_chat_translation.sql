-- 084 · Automatic translation in the guest chat
--
-- lang             — the language a line was written in (ISO 639-1: th, en, zh, ko…)
-- translation      — that line in the other side's language (null when none needed)
-- translation_lang — which language `translation` is in
--
-- Filled in by lib/chat-translate.ts a moment after the line is sent. A guest's
-- line is translated into Thai for the desk; a desk line into the guest's
-- language (the language of their latest line).
--
-- Safe to re-run.

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS lang TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS translation TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS translation_lang TEXT;
