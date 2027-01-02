-- The pages a scan means to check, so a visitor can see how far it is (FR-05, D-124). Null on older scans.
alter table scan_runs add column planned_urls text[];
