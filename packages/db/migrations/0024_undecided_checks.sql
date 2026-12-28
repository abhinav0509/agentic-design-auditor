-- What the automated checks could not decide on a page (FR-17, addendum A.5, D-094). Kept on the page,
-- apart from findings, so nothing that counts or fixes problems can pick it up.
alter table pages add column undecided jsonb not null default '[]';
