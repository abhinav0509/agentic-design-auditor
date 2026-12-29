-- The headings of a page as a screen reader gets them (FR-40, D-109): [{ level, text }] in reading order.
-- Null when they were not read, so the report never says a page has none by mistake.
alter table pages add column headings jsonb;
