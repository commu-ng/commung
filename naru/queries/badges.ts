// Badges as members see them (the one by each name, and a profile's own),
// and as the staff manage them (mutations/badges.ts).
import { requireMembership, requireStaff } from "../modules/access.js";
import { argsOf, id, type QueryCtx } from "../modules/core.js";

interface BadgeRow {
  id: string;
  name: string;
  emoji: string;
  description: string | null;
}

/** The badge each profile shows by its name, by profile ID. */
export async function featured(ctx: QueryCtx) {
  await requireMembership(ctx);
  // One row however many profiles: a statement returns 1,000 rows at most.
  const { rows } = await ctx.sql<{ badges: string }>`
    SELECT json_group_object(f.profile_id, json_object(
      'id', b.id, 'name', b.name, 'emoji', b.emoji, 'description', b.description)) AS badges
    FROM profile_badges f JOIN badges b ON b.id = f.badge_id
    WHERE f.featured = 1`;
  return JSON.parse(rows[0]?.badges ?? "{}") as Record<string, BadgeRow>;
}

/** The badges a profile has, the one shown by its name marked. */
export async function ofProfile(ctx: QueryCtx, args: unknown) {
  await requireMembership(ctx);
  const profileId = id(ctx, argsOf(args).profile_id, "profile_id");
  const { rows } = await ctx.sql<BadgeRow & { featured: number }>`
    SELECT b.id, b.name, b.emoji, b.description, pb.featured
    FROM profile_badges pb JOIN badges b ON b.id = pb.badge_id
    WHERE pb.profile_id = ${profileId}
    ORDER BY pb.granted_at, b.id`;
  return rows.map((row) => ({ ...row, featured: row.featured === 1 }));
}

/** For the staff: every badge, with the IDs of the profiles that have it. */
export async function admin(ctx: QueryCtx) {
  await requireStaff(ctx);
  const { rows } = await ctx.sql<BadgeRow & { profile_ids: string }>`
    SELECT b.id, b.name, b.emoji, b.description, (
      SELECT json_group_array(pb.profile_id) FROM profile_badges pb
      JOIN profiles p ON p.id = pb.profile_id AND p.deleted_at IS NULL
      WHERE pb.badge_id = b.id) AS profile_ids
    FROM badges b ORDER BY b.id`;
  return rows.map((row) => ({
    ...row,
    profile_ids: JSON.parse(row.profile_ids) as string[],
  }));
}
