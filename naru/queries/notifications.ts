// A profile's notifications: commung's GET /app/notifications and
// /notifications/unread-count.
import {
  argsOf,
  iso,
  limitOf,
  list as jsonList,
  type QueryCtx,
  type SqlValue,
} from "../modules/core.js";
import { recipientProfile } from "../modules/post-notifications.js";
import { authorsById } from "../modules/post-data.js";

/** The kinds a list can be narrowed to (`filter`), and their types. */
const FILTERS: Readonly<Record<string, readonly string[]>> = {
  conversation: ["reply", "mention"],
  reaction: ["reaction"],
};

interface NotificationRow {
  id: string;
  type: string;
  message: string;
  profile_id: string;
  post_id: string | null;
  read_at: number | null;
  created_at: number;
}

/**
 * The profile's notifications, newest first, with who sent each and the
 * post it is about; those whose sender or post was deleted are left out.
 * `filter` keeps only "conversation" (replies and mentions) or "reaction",
 * so a burst of reactions does not bury the replies.
 */
export async function list(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const profileId = await recipientProfile(ctx, a.profile_id);
  const limit = limitOf(a.limit);
  const cursor = typeof a.cursor === "string" && a.cursor ? a.cursor : null;
  const types =
    typeof a.filter === "string" && Object.hasOwn(FILTERS, a.filter)
      ? FILTERS[a.filter]
      : undefined;
  const ofType = types ? "AND type IN (SELECT value FROM json_each(?))" : "";
  const base: SqlValue[] = types ? [profileId, jsonList(types)] : [profileId];
  const values = [...base];
  if (cursor) values.push(cursor);
  values.push(limit + 1);
  const { rows: read } = await ctx.sql<NotificationRow>(
    `SELECT id, type, message, profile_id, post_id, read_at, created_at
     FROM notifications WHERE recipient_id = ? ${ofType} ${cursor ? "AND id < ?" : ""}
     ORDER BY id DESC LIMIT ?`,
    values,
  );
  const { rows: counts } = await ctx.sql<{ n: number }>(
    `SELECT count(*) AS n FROM notifications WHERE recipient_id = ? ${ofType}`,
    base,
  );
  const hasMore = read.length > limit;
  const rows = read.slice(0, limit);

  const postIds = [...new Set(rows.flatMap((row) => row.post_id ?? []))];
  const { rows: posts } = postIds.length
    ? await ctx.sql<{
        id: string;
        content: string;
        author_id: string;
        deleted_at: number | null;
      }>`SELECT id, content, author_id, deleted_at FROM posts
         WHERE id IN (SELECT value FROM json_each(${jsonList(postIds)}))`
    : { rows: [] };
  const postsById = new Map(posts.map((post) => [post.id, post]));
  const senderIds = rows.map((row) => row.profile_id);
  const { rows: deleted } = await ctx.sql<{ id: string }>`
    SELECT id FROM profiles
    WHERE id IN (SELECT value FROM json_each(${jsonList([...new Set(senderIds)])}))
      AND deleted_at IS NOT NULL`;
  const deletedSenders = new Set(deleted.map((row) => row.id));
  const profiles = await authorsById(ctx, [
    ...senderIds,
    ...posts.map((post) => post.author_id),
  ]);

  const data = rows
    .filter((row) => {
      if (deletedSenders.has(row.profile_id)) return false;
      const post = row.post_id ? postsById.get(row.post_id) : undefined;
      return !post || post.deleted_at === null;
    })
    .map((row) => {
      const post = row.post_id ? postsById.get(row.post_id) : undefined;
      const author = post ? profiles.get(post.author_id) : undefined;
      return {
        id: row.id,
        type: row.type,
        content: row.message,
        read_at: iso(row.read_at),
        created_at: iso(row.created_at),
        sender: profiles.get(row.profile_id) ?? null,
        related_post:
          post && author
            ? { id: post.id, content: post.content, author }
            : null,
      };
    });
  return {
    data,
    pagination: {
      next_cursor: hasMore ? (rows[rows.length - 1]?.id ?? null) : null,
      has_more: hasMore,
      total_count: counts[0]?.n ?? 0,
    },
  };
}

/**
 * How many of the profile's notifications are unread, in all and for each
 * of the list's filters; pages subscribe to it.
 */
export async function unreadCount(ctx: QueryCtx, args: unknown) {
  const a = argsOf(args);
  const profileId = await recipientProfile(ctx, a.profile_id);
  const { rows } = await ctx.sql<{ type: string; n: number }>`
    SELECT type, count(*) AS n FROM notifications
    WHERE recipient_id = ${profileId} AND read_at IS NULL GROUP BY type`;
  const unread = (types?: readonly string[]) =>
    rows.reduce(
      (sum, row) => (!types || types.includes(row.type) ? sum + row.n : sum),
      0,
    );
  return {
    count: unread(),
    conversation: unread(FILTERS.conversation),
    reaction: unread(FILTERS.reaction),
  };
}
