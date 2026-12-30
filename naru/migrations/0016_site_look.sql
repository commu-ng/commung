-- More of the owner's own look (community:setAppearance), all unset until
-- the owner chooses: the site's name in the browser's tab and its icon, a
-- picture behind the pages with something falling over it, and the emoji
-- the reaction pickers offer (a JSON array; NULL offers the usual ones).
ALTER TABLE settings ADD COLUMN site_title TEXT
  CHECK (site_title IS NULL OR length(site_title) <= 60);
ALTER TABLE settings ADD COLUMN icon_image_id TEXT;
ALTER TABLE settings ADD COLUMN background_image_id TEXT;
ALTER TABLE settings ADD COLUMN background_effect TEXT
  CHECK (background_effect IS NULL OR background_effect IN ('snow', 'petals', 'rain'));
ALTER TABLE settings ADD COLUMN reactions TEXT
  CHECK (reactions IS NULL OR json_valid(reactions));
