-- posts_deleted (0012) only needs the deleted posts, for posts:latest's
-- newest deletion. Over every post, SQLite took it for `deleted_at IS NULL`
-- and walked every live post through it, and posts:scheduled lost posts_due.
DROP INDEX posts_deleted;
CREATE INDEX posts_deleted ON posts (deleted_at) WHERE deleted_at IS NOT NULL;
