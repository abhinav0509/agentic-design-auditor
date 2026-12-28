-- Why a fix job last failed (FR-35, D-093): a stable error code for the operator, never the error's
-- own words, which may hold details of the account.
alter table fix_jobs add column error_code text;
