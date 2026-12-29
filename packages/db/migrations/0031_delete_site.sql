-- Deleting one site's data (FR-41, D-110) runs as the app role, inside one organisation. These three
-- tables could only be read and added to. The permanent logs still cannot be changed or deleted.
grant delete on fix_previews, review_flags, report_links to beacon_app;
