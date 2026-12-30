// Reading posts: commung's GET /app/posts, /posts/:id (+ replies, history),
// /announcements, /bookmarks, /scheduled-posts, /posts/search and
// /profiles/:username/posts.
import { actingProfile, requireMembership } from "../modules/access.js";
import { settingsOf } from "../modules/community.js";
import {
  argsOf,
  id,
  iso,
  limitOf,
  list as jsonList,
  notFound,
  type QueryCtx,
  type SqlValue,
} from "../modules/core.js";
import { imagesById } from "../modules/images.js";
import {
  ancestors,
  authorsById,
  childrenOf,
  descendants,
  extrasFor,
  firstOf,
  flatReplies,
  type PostRow,
  page,
  postJson,
  postsWithReplies,
  TIMELINE_REPLY_LIMIT,
  threadRows,
  VISIBLE,
  viewerProfile,
  visiblePost,
} from "../modules/post-data.js";

const cursorOf = (value: unknown) =>
  typeof value === "string" && value ? value : null;

async function countOf(ctx: QueryCtx, where: string, values: SqlValue[]) {
  const { rows } = await ctx.sql<{ n: number }>(
    `SELECT count(*) AS n FROM posts p WHERE ${where}`,
    values,
  );
  return rows[0]?.n ?? 0;
}

/**
 * The timeline (GET /app/posts): root posts newest first, or by their last
 * reply when the community bumps on reply, each with its first replies (all
 * of them when the community shows all replies). With `roots_only`, the
 * posts alone: newest first, without their replies.
 */
export async function list(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const limit = limitOf(a.limit);
  const cursor = cursorOf(a.cursor);
  const viewer = await viewerProfile(ctx, a.profile_id);
  const settings = await settingsOf(ctx);
  const rootsOnly = a.roots_only === true;
  const bump = settings?.bump_on_reply === 1 && !rootsOnly;
  const base = `p.depth = 0 AND ${VISIBLE}`;
  let where = base;
  const values: SqlValue[] = [ctx.now];
  if (cursor && bump) {
    const [bumped, last] = cursor.split("|");
    if (bumped && last) {
      where += " AND (p.bumped_at, p.id) < (?, ?)";
      values.push(Number(bumped), last);
    }
  } else if (cursor) {
    where += " AND p.id < ?";
    values.push(cursor);
  }
  const { rows: read } = await ctx.sql<PostRow>(
    `SELECT p.* FROM posts p WHERE ${where}
     ORDER BY ${bump ? "p.bumped_at DESC, p.id DESC" : "p.id DESC"}
     LIMIT ?`,
    [...values, limit + 1],
  );
  // No total_count: counting every root post on each load (and each open
  // timeline reloads on every change) cost more than the pages it served.
  const { rows, hasMore } = firstOf(read, limit);
  const { posts } = await postsWithReplies(ctx, rows, {
    viewer,
    replyLimit: rootsOnly
      ? 0
      : settings?.show_all_replies === 1
        ? undefined
        : TIMELINE_REPLY_LIMIT,
  });
  return page(posts, rows[rows.length - 1], hasMore, (last) =>
    bump ? `${last.bumped_at}|${last.id}` : last.id,
  );
}

/**
 * What the timeline shows has changed when this does: the top of the
 * timeline, the newest post or reply published (scheduled ones by their
 * time), and the newest deletion. Pages subscribe to it and reload the
 * timeline, instead of commung's polling. It runs again after every write
 * to posts, for every open home page, so each part reads an index's end
 * (0012, 0013), never the whole table.
 */
export async function latest(ctx: QueryCtx) {
  const settings = await settingsOf(ctx);
  const bump = settings?.bump_on_reply === 1;
  const { rows } = await ctx.sql<{ id: string; bumped_at: number | null }>(
    `SELECT p.id, p.bumped_at FROM posts p WHERE p.depth = 0 AND ${VISIBLE}
     ORDER BY ${bump ? "p.bumped_at DESC, p.id DESC" : "p.id DESC"} LIMIT 1`,
    [ctx.now],
  );
  // A scheduled post is published at its own time, which may be older than
  // the newest post, so it is marked apart; the scheduled ones still to come
  // are skipped on the way down posts_scheduled.
  const { rows: marks } = await ctx.sql<{
    published_at: number | null;
    scheduled_published_at: number | null;
    deleted_at: number | null;
  }>`SELECT (SELECT max(published_at) FROM posts) AS published_at,
      (SELECT scheduled_at FROM posts
        WHERE scheduled_at IS NOT NULL AND published_at IS NOT NULL
        ORDER BY scheduled_at DESC LIMIT 1) AS scheduled_published_at,
      (SELECT max(deleted_at) FROM posts WHERE deleted_at IS NOT NULL) AS deleted_at`;
  return {
    top_id: rows[0]?.id ?? null,
    top_bumped_at: iso(rows[0]?.bumped_at),
    published_at: iso(marks[0]?.published_at),
    scheduled_published_at: iso(marks[0]?.scheduled_published_at),
    deleted_at: iso(marks[0]?.deleted_at),
  };
}

/** A post with its replies and the posts it replies to (GET /app/posts/:post_id). */
export async function get(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const postId = id(ctx, a.post_id, "post_id");
  const post = await visiblePost(ctx, postId);
  if (!post) notFound(ctx, "게시물을 찾을 수 없습니다");
  const viewer = await viewerProfile(ctx, a.profile_id);
  const { posts, thread } = await postsWithReplies(ctx, [post], {
    viewer,
    depthLimit: post.depth + 100,
  });
  const parents = ancestors(thread, post);
  const parentExtras = await extrasFor(ctx, parents, viewer);
  return {
    ...posts[0],
    parent_thread: flatReplies(parents, parentExtras),
  };
}

/** A post's replies, flat and depth first, a page at a time (GET /app/posts/:post_id/replies). */
export async function replies(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const postId = id(ctx, a.post_id, "post_id");
  const limit = limitOf(a.limit);
  const cursor = cursorOf(a.cursor);
  const post = await visiblePost(ctx, postId);
  if (!post) notFound(ctx, "게시물을 찾을 수 없습니다");
  const viewer = await viewerProfile(ctx, a.profile_id);
  const thread = await threadRows(ctx, [post.root_post_id ?? post.id]);
  const all = descendants(childrenOf(thread), post.id, post.depth + 100);
  let start = 0;
  if (cursor) {
    const at = all.findIndex((row) => row.id === cursor);
    start = at < 0 ? all.length : at + 1;
  }
  const { rows, hasMore } = firstOf(all.slice(start), limit);
  const extras = await extrasFor(ctx, rows, viewer);
  return page(
    flatReplies(rows, extras),
    rows[rows.length - 1],
    hasMore,
    (last) => last.id,
    all.length,
  );
}

/** A post's earlier versions, newest first (GET /app/posts/:post_id/history). */
export async function history(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const postId = id(ctx, a.post_id, "post_id");
  if (!(await visiblePost(ctx, postId)))
    notFound(ctx, "게시물을 찾을 수 없습니다");
  const { rows } = await ctx.sql<{
    id: string;
    content: string;
    content_warning: string | null;
    image_ids: string;
    edited_at: number;
    edited_by_profile_id: string;
  }>`SELECT * FROM post_history WHERE post_id = ${postId}
     ORDER BY edited_at DESC LIMIT 200`;
  const imageIdsOf = (json: string): string[] => {
    try {
      const value = JSON.parse(json);
      return Array.isArray(value) ? value.map(String) : [];
    } catch {
      return [];
    }
  };
  const images = await imagesById(
    ctx,
    rows.flatMap((row) => imageIdsOf(row.image_ids)),
  );
  const editors = await authorsById(
    ctx,
    rows.map((row) => row.edited_by_profile_id),
  );
  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    content_warning: row.content_warning,
    edited_at: iso(row.edited_at),
    edited_by: editors.get(row.edited_by_profile_id) ?? {
      id: row.edited_by_profile_id,
      name: "",
      username: "",
      profile_picture_url: null,
    },
    images: imageIdsOf(row.image_ids).flatMap((imageId) => {
      const image = images.get(imageId);
      return image
        ? [
            {
              id: image.id,
              url: image.url,
              width: image.width,
              height: image.height,
              filename: image.filename,
            },
          ]
        : [];
    }),
  }));
}

/** The community's announcements, newest first, with their replies (GET /app/announcements). */
export async function announcements(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const viewer = await viewerProfile(ctx, a.profile_id);
  const { rows } = await ctx.sql<PostRow>(
    `SELECT p.* FROM posts p WHERE p.announcement = 1 AND p.depth = 0 AND ${VISIBLE}
     ORDER BY p.created_at DESC LIMIT 100`,
    [ctx.now],
  );
  const { posts } = await postsWithReplies(ctx, rows, { viewer });
  return posts.map((post, index) => ({
    ...post,
    announcement: true,
    // When a scheduled one came out, as latestAnnouncement has it.
    scheduled_at: iso(rows[index]?.scheduled_at),
  }));
}

/**
 * The newest announcement and how many there are, for the bar on the home
 * page, which subscribes to it: it reads only the announcements' index and
 * one post. Null while there is none.
 */
export async function latestAnnouncement(ctx: QueryCtx) {
  await requireMembership(ctx);
  const where = `p.announcement = 1 AND p.depth = 0 AND ${VISIBLE}`;
  const { rows } = await ctx.sql<{
    id: string;
    content: string;
    content_warning: string | null;
    shown_at: number;
    username: string;
  }>(
    `SELECT p.id, substr(p.content, 1, 500) AS content, p.content_warning,
       coalesce(p.scheduled_at, p.created_at) AS shown_at, pr.username
     FROM posts p JOIN profiles pr ON pr.id = p.author_id
     WHERE ${where} ORDER BY p.created_at DESC LIMIT 1`,
    [ctx.now],
  );
  const latest = rows[0];
  if (!latest) return null;
  return {
    id: latest.id,
    username: latest.username,
    // What a warning covers stays covered here too.
    text: latest.content_warning ?? latest.content,
    shown_at: iso(latest.shown_at),
    count: await countOf(ctx, where, [ctx.now]),
  };
}

/** The profile's bookmarked posts, latest bookmark first (GET /app/bookmarks). */
export async function bookmarks(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const profile = await actingProfile(ctx, a.profile_id);
  const limit = limitOf(a.limit);
  const cursor = cursorOf(a.cursor);
  let where = "b.profile_id = ? AND p.deleted_at IS NULL";
  const values: SqlValue[] = [profile.id];
  if (cursor) {
    const [at, postId] = cursor.split("|");
    if (at && postId) {
      where += " AND (b.created_at, b.post_id) < (?, ?)";
      values.push(Number(at), postId);
    }
  }
  const { rows: read } = await ctx.sql<PostRow & { bookmarked_at: number }>(
    `SELECT p.*, b.created_at AS bookmarked_at
     FROM post_bookmarks b JOIN posts p ON p.id = b.post_id
     WHERE ${where}
     ORDER BY b.created_at DESC, b.post_id DESC LIMIT ?`,
    [...values, limit + 1],
  );
  const { rows, hasMore } = firstOf(read, limit);
  const extras = await extrasFor(ctx, rows, null);
  return page(
    rows.map((row) => ({
      ...postJson(row, extras),
      is_bookmarked: true,
      bookmarked_at: iso(row.bookmarked_at),
    })),
    rows[rows.length - 1],
    hasMore,
    (last) => `${last.bookmarked_at}|${last.id}`,
  );
}

/** The profile's posts waiting for their time (GET /app/scheduled-posts). */
export async function scheduled(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  await requireMembership(ctx);
  const profile = await actingProfile(ctx, a.profile_id);
  if (profile.activated_at === null) notFound(ctx, "프로필을 찾을 수 없습니다");
  const limit = limitOf(a.limit);
  const cursor = cursorOf(a.cursor);
  // +author_id: read the posts still to be published (posts_due), a few,
  // not every post the author ever wrote (posts_author).
  const base = `+p.author_id = ? AND p.deleted_at IS NULL AND p.published_at IS NULL
    AND p.scheduled_at > ?`;
  const values: SqlValue[] = [profile.id, ctx.now];
  const { rows: read } = await ctx.sql<PostRow>(
    `SELECT p.* FROM posts p WHERE ${base} ${cursor ? "AND p.id < ?" : ""}
     ORDER BY p.id DESC LIMIT ?`,
    [...values, ...(cursor ? [cursor] : []), limit + 1],
  );
  const total = await countOf(ctx, base, values);
  const { rows, hasMore } = firstOf(read, limit);
  const extras = await extrasFor(ctx, rows, null);
  return page(
    rows.map((row) => ({
      ...postJson(row, extras),
      scheduled_at: iso(row.scheduled_at),
      published_at: iso(row.published_at),
      is_bookmarked: false,
    })),
    rows[rows.length - 1],
    hasMore,
    (last) => last.id,
    total,
  );
}

/**
 * A profile's posts, pinned first, then newest first, with their first
 * replies and, for replies, a summary of the post replied to
 * (GET /app/profiles/:username/posts).
 */
export async function byProfile(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const username =
    typeof a.username === "string" ? a.username.replace(/^@/, "") : "";
  const limit = limitOf(a.limit);
  const cursor = cursorOf(a.cursor);
  const { rows: profiles } = await ctx.sql<{ id: string }>`
    SELECT id FROM profiles
    WHERE lower(username) = lower(${username})
      AND activated_at IS NOT NULL AND deleted_at IS NULL`;
  const profile = profiles[0];
  if (!profile) notFound(ctx, "프로필을 찾을 수 없습니다");
  const viewer = await viewerProfile(ctx, a.profile_id);
  const base = `p.author_id = ? AND ${VISIBLE}`;
  let where = base;
  const values: SqlValue[] = [profile.id, ctx.now];
  // Pinned posts come first, so the cursor says which part the last one was in.
  const [part, at, last] = (cursor ?? "").split("|");
  if (part === "p" && at && last) {
    where +=
      " AND ((p.pinned_at IS NOT NULL AND (p.pinned_at < ? OR (p.pinned_at = ? AND p.id < ?))) OR p.pinned_at IS NULL)";
    values.push(Number(at), Number(at), last);
  } else if (part === "u" && at) {
    where += " AND p.pinned_at IS NULL AND p.id < ?";
    values.push(at);
  }
  const { rows: read } = await ctx.sql<PostRow>(
    `SELECT p.* FROM posts p WHERE ${where}
     ORDER BY p.pinned_at IS NULL, p.pinned_at DESC, p.id DESC LIMIT ?`,
    [...values, limit + 1],
  );
  const total = await countOf(ctx, base, [profile.id, ctx.now]);
  const { rows, hasMore } = firstOf(read, limit);
  const { posts } = await postsWithReplies(ctx, rows, {
    viewer,
    replyLimit: TIMELINE_REPLY_LIMIT,
  });
  return page(
    await withParents(ctx, posts, rows),
    rows[rows.length - 1],
    hasMore,
    (row) =>
      row.pinned_at !== null ? `p|${row.pinned_at}|${row.id}` : `u|${row.id}`,
    total,
  );
}

/** A short summary of each reply's parent, by the parent's ID. */
async function parentSummaries(ctx: QueryCtx, rows: readonly PostRow[]) {
  const parentIds = [
    ...new Set(rows.flatMap((row) => row.in_reply_to_id ?? [])),
  ];
  const summaries = new Map<string, unknown>();
  if (!parentIds.length) return summaries;
  const { rows: parents } = await ctx.sql<{
    id: string;
    content: string;
    author_id: string;
    name: string;
    username: string;
  }>`SELECT p.id, p.content, p.author_id, pr.name, pr.username
     FROM posts p JOIN profiles pr ON pr.id = p.author_id
     WHERE p.id IN (SELECT value FROM json_each(${jsonList(parentIds)}))
       AND p.deleted_at IS NULL`;
  for (const parent of parents) {
    const trimmed = parent.content.trim();
    summaries.set(parent.id, {
      id: parent.id,
      content_excerpt:
        trimmed.length > 80 ? `${trimmed.slice(0, 80)}…` : trimmed,
      author: {
        id: parent.author_id,
        name: parent.name,
        username: parent.username,
      },
    });
  }
  return summaries;
}

/** `posts` with what each reply answers (`parent_summary`; null for a post). */
async function withParents<T extends { in_reply_to_id: string | null }>(
  ctx: QueryCtx,
  posts: readonly T[],
  rows: readonly PostRow[],
) {
  const summaries = await parentSummaries(ctx, rows);
  return posts.map((post) => ({
    ...post,
    parent_summary: post.in_reply_to_id
      ? (summaries.get(post.in_reply_to_id) ?? null)
      : null,
  }));
}

/** FTS5 phrase for `text` in the content column. */
const phrase = (text: string) => `content : "${text.replace(/"/g, '""')}"`;

/**
 * Posts and replies whose text holds `q` (GET /app/posts/search), newest
 * first: two characters by LIKE, three or more by the trigram index; `#tag`
 * by hashtag. `@username` in front keeps to that profile's (alone, all of
 * them), and `kind` "posts" or "replies" to one of the two. Replies carry a
 * summary of the post they answer.
 */
export async function search(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  await requireMembership(ctx);
  const q = typeof a.q === "string" ? a.q.trim() : "";
  const limit = limitOf(a.limit);
  const cursor = cursorOf(a.cursor);
  if (q.length < 2)
    return {
      data: [],
      pagination: { next_cursor: null, has_more: false, total_count: 0 },
    };
  const viewer = await viewerProfile(ctx, a.profile_id);
  const conditions = [VISIBLE];
  const values: SqlValue[] = [ctx.now];
  const by = /^@([A-Za-z0-9_]+)(?:\s+([\s\S]*))?$/.exec(q);
  const words = by ? (by[2] ?? "") : q;
  if (by) {
    conditions.push(
      "p.author_id IN (SELECT id FROM profiles WHERE lower(username) = lower(?))",
    );
    values.push(by[1] ?? "");
  }
  if (a.kind === "posts") conditions.push("p.depth = 0");
  if (a.kind === "replies") conditions.push("p.depth > 0");
  if (/^#[\p{L}\p{N}_]+$/u.test(words)) {
    conditions.push(
      "p.id IN (SELECT post_id FROM post_hashtags WHERE tag = ?)",
    );
    values.push(words.slice(1).toLowerCase());
  } else if (words.length >= 3) {
    conditions.push(
      "p.id IN (SELECT post_id FROM posts_search WHERE posts_search MATCH ?)",
    );
    values.push(phrase(words));
  } else if (words) {
    conditions.push("p.content LIKE ? ESCAPE '\\'");
    values.push(`%${words.replace(/[\\%_]/g, "\\$&")}%`);
  }
  const base = conditions.join(" AND ");
  const { rows: read } = await ctx.sql<PostRow>(
    `SELECT p.* FROM posts p WHERE ${base} ${cursor ? "AND p.id < ?" : ""}
     ORDER BY p.id DESC LIMIT ?`,
    [...values, ...(cursor ? [cursor] : []), limit + 1],
  );
  const total = await countOf(ctx, base, values);
  const { rows, hasMore } = firstOf(read, limit);
  // Not every reply of each: a found reply shows on its own as well.
  const { posts } = await postsWithReplies(ctx, rows, {
    viewer,
    replyLimit: TIMELINE_REPLY_LIMIT,
  });
  return page(
    await withParents(ctx, posts, rows),
    rows[rows.length - 1],
    hasMore,
    (last) => last.id,
    total,
  );
}
