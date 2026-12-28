-- Why a finished fix job made no fix (FR-29, D-098), for the report: a stable reason, and the agent's own
-- question or explanation when it gave one. Null when it made a fix, and for jobs from before this.
-- 0025 belongs to the contrast work (D-095), which is not merged yet; the order does not matter.
alter table fix_jobs add column left_reason text;
alter table fix_jobs add column left_note text;
