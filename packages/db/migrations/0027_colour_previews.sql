-- A colour suggestion from the address alone (FR-18, D-101): the new colour and the picture before the
-- change. The picture after is `crop`, and the colours before are on the finding. Null for other fixes.
alter table fix_previews add column colour text;
alter table fix_previews add column before_crop text;
