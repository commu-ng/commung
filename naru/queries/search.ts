// Searching beyond posts (commung's search.service): hashtags.
// Posts themselves are searched by `posts:search`.
import { requireMembership } from "../modules/access.js";
import { argsOf, limitOf, type QueryCtx } from "../modules/core.js";

/**
 * The tags on posts everyone sees (not ones scheduled for later or
 * deleted), with how many posts carry each, the most used first.
 */
async function usedTags(
  ctx: QueryCtx,
  { prefix = "", limit }: { prefix?: string; limit: number },
) {
  const { rows } = await ctx.sql<{ tag: string; count: number }>`
    SELECT ph.tag, count(*) AS count FROM post_hashtags ph
    JOIN posts p ON p.id = ph.post_id
    WHERE ph.tag >= ${prefix} AND ph.tag < ${`${prefix}\u{10FFFF}`}
      AND p.deleted_at IS NULL
      AND (p.published_at IS NOT NULL OR p.scheduled_at <= ${ctx.now})
    GROUP BY ph.tag ORDER BY count DESC, ph.tag LIMIT ${limit}`;
  return rows.map((row) => ({ id: row.tag, ...row }));
}

/** Tags starting with `q` (its `#` optional), for members. */
export async function hashtags(ctx: QueryCtx, args: unknown) {
  await requireMembership(ctx);
  const a = argsOf(args);
  const prefix =
    typeof a.q === "string" ? a.q.trim().replace(/^#/, "").toLowerCase() : "";
  if (!prefix) return [];
  return await usedTags(ctx, { prefix, limit: limitOf(a.limit, 10, 50) });
}

/** The most used tags, for members. */
export async function popularHashtags(ctx: QueryCtx, args: unknown) {
  await requireMembership(ctx);
  return await usedTags(ctx, { limit: limitOf(argsOf(args).limit, 12, 50) });
}
