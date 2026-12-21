-- 095 — Expense categories for /project: what Claude said each pre-company
-- expense is, and what an admin decided when Claude was not sure.
--
-- Run in: Supabase Dashboard → SQL Editor, after 094. Safe to run twice.

-- Which category each row belongs to: what Claude said, and — when Claude was
-- unsure or an admin disagreed — what a person decided. Kept apart from
-- expense_reviews because it has a value (the category), not just a verdict,
-- and because "the AI was unsure" is resolved by choosing, not by confirming.
--
-- input_sig is the row's text when Claude read it. If the bot's description
-- or the line items change in the sheet, the row is sent to Claude again; an
-- admin's final_category is kept either way.
CREATE TABLE IF NOT EXISTS expense_categories (
  receipt_id      TEXT PRIMARY KEY,
  input_sig       TEXT NOT NULL,
  ai_category     TEXT,
  ai_confidence   TEXT CHECK (ai_confidence IN ('high', 'medium', 'low')),
  ai_reason       TEXT,
  model           TEXT,
  ai_at           TIMESTAMPTZ,
  final_category  TEXT,
  decided_by      TEXT,
  decided_at      TIMESTAMPTZ
);
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
