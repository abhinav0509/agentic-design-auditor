-- The path the Tab key takes through a page (FR-36, D-103): its stops, whether the walk reached the end,
-- whether the page tried to send something, and the picture's blob ref. Null when it was not checked.
alter table pages add column keyboard jsonb;
