-- Badges (뱃지): the staff make them and give them to profiles, and each
-- profile picks at most one to show by its name.
CREATE TABLE badges (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  emoji TEXT NOT NULL CHECK (length(emoji) BETWEEN 1 AND 16),
  description TEXT CHECK (description IS NULL OR length(description) <= 200),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE profile_badges (
  profile_id TEXT NOT NULL REFERENCES profiles (id),
  badge_id TEXT NOT NULL REFERENCES badges (id),
  featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  granted_at INTEGER NOT NULL,
  granted_by TEXT NOT NULL,
  PRIMARY KEY (profile_id, badge_id)
);
CREATE INDEX profile_badges_badge ON profile_badges (badge_id);
CREATE UNIQUE INDEX profile_badges_featured ON profile_badges (profile_id) WHERE featured = 1;
