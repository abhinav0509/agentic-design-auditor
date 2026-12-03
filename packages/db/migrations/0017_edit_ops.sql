-- A patch's edit ops (addendum A.1), so a reviewer's edited value can be re-applied and re-checked
-- (FR-24, D-061). Kept beside the payload: A.1 keeps the §8.1 Proposal contract unchanged.
alter table proposals add column edit_ops jsonb;
