-- Whether a page was also checked on a small screen, with large text, for touch and in the dark theme
-- (FR-37, D-105). What those checks found sits with the other findings and undecided checks.
alter table pages add column views boolean not null default false;
