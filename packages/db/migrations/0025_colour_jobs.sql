-- One fix job for each style sheet line that makes text faint (FR-18, D-095). cause_key names the line
-- (sheet address, line and column). A colour job uses it as its
-- fingerprint too, so the one-job rule already in place holds. Null for every other finding and job.
alter table findings add column cause_key text;
alter table fix_jobs add column cause_key text;
