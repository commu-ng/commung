-- The community's owner can read direct messages, and members are told
-- before they write. owner_notice marks a message sent from a page that
-- showed that notice: only those open to the owner, so what is here
-- already, or comes from a page loaded before this version, stays closed.
ALTER TABLE direct_messages ADD COLUMN owner_notice INTEGER NOT NULL DEFAULT 0 CHECK (owner_notice IN (0, 1));

-- Each opening of a conversation by the owner: who, whose, and when.
CREATE TABLE message_views (
  id TEXT PRIMARY KEY,
  viewer_member TEXT NOT NULL,
  viewer_profile_id TEXT NOT NULL REFERENCES profiles (id),
  profile_a TEXT NOT NULL REFERENCES profiles (id),
  profile_b TEXT NOT NULL REFERENCES profiles (id),
  created_at INTEGER NOT NULL
);
CREATE INDEX message_views_created ON message_views (created_at);
