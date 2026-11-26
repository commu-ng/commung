-- What posts:latest reads to tell open timelines that they changed: the
-- newest post published and the newest deletion, one index entry each. It
-- counted every visible post instead, on every open home page after every
-- write to posts, which spent the site's rows a minute once the community
-- had a few thousand posts.
CREATE INDEX posts_published ON posts (published_at);
CREATE INDEX posts_deleted ON posts (deleted_at);
