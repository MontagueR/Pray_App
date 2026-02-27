ALTER TABLE prayer_reports
  ADD COLUMN IF NOT EXISTS reviewer_note text;
