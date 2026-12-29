-- The owner may have a proven site checked every week (FR-21, D-118).
alter table sites add column watched boolean not null default false;
