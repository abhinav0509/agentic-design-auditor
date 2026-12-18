-- The page as rendered, made inert (FR-33, D-091): fix previews of a client-rendered site run on it,
-- since its served HTML is an empty shell. Null for pages scanned before it, or too big to keep.
alter table pages add column rendered_html text;
