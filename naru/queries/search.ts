// Searching beyond posts (commung's search.service): hashtags by prefix.
// Posts themselves are searched by `posts:search`.
import { requireMembership } from "../modules/access.js";
import { argsOf, limitOf, type QueryCtx } from "../modules/core.js";

/**
 * Hashtags starting with `q` (two characters or more), alphabetically, for
 * members: only tags on posts everyone sees, not ones scheduled for later
 * or deleted.
 */
export async function hashtags(ctx: QueryCtx, args: unknown) {
  await requireMembership(ctx);
  const a = argsOf(args);
  const q =
    typeof a.q === "string" ? a.q.trim().replace(/^#/, "").toLowerCase() : "";
  if (q.length < 2) return [];
  const limit = limitOf(a.limit, 10, 50);
  const { rows } = await ctx.sql<{ tag: string }>`
    SELECT DISTINCT ph.tag FROM post_hashtags ph JOIN posts p ON p.id = ph.post_id
    WHERE ph.tag >= ${q} AND ph.tag < ${`${q}\u{10FFFF}`}
      AND p.deleted_at IS NULL
      AND (p.published_at IS NOT NULL OR p.scheduled_at <= ${ctx.now})
    ORDER BY ph.tag LIMIT ${limit}`;
  return rows.map((row) => ({ id: row.tag, tag: row.tag }));
}
