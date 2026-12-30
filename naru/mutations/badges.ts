// Badges: the staff make, edit and remove them and give them to profiles;
// who acts as a profile picks which one shows by its name.
import { actingProfile, requireStaff } from "../modules/access.js";
import {
  argsOf,
  id,
  ids,
  list,
  type MutationCtx,
  notFound,
  optionalText,
  text,
  uuidv7,
} from "../modules/core.js";

function fields(ctx: MutationCtx, a: Record<string, unknown>) {
  return {
    name: text(ctx, a.name, "뱃지 이름", { max: 30 }),
    emoji: text(ctx, a.emoji, "이모지", { max: 16 }),
    description: optionalText(ctx, a.description, "설명", { max: 200 }),
  };
}

/** The ID of the badge that `value` names; refuses one that is not there. */
async function badgeOf(ctx: MutationCtx, value: unknown) {
  const badgeId = id(ctx, value, "badge_id");
  const { rows } = await ctx.sql`SELECT id FROM badges WHERE id = ${badgeId}`;
  if (!rows[0]) notFound(ctx, "뱃지를 찾을 수 없습니다.");
  return badgeId;
}

/** Makes a badge: name, emoji, description. */
export async function create(ctx: MutationCtx, args: unknown) {
  await requireStaff(ctx);
  const f = fields(ctx, argsOf(args));
  const badgeId = uuidv7(ctx.now);
  await ctx.sql`
    INSERT INTO badges (id, name, emoji, description, created_at, updated_at)
    VALUES (${badgeId}, ${f.name}, ${f.emoji}, ${f.description}, ${ctx.now}, ${ctx.now})`;
  return { id: badgeId, ...f };
}

export async function update(ctx: MutationCtx, args: unknown) {
  await requireStaff(ctx);
  const a = argsOf(args);
  const badgeId = await badgeOf(ctx, a.badge_id);
  const f = fields(ctx, a);
  await ctx.sql`
    UPDATE badges SET name = ${f.name}, emoji = ${f.emoji},
      description = ${f.description}, updated_at = ${ctx.now}
    WHERE id = ${badgeId}`;
  return { id: badgeId, ...f };
}

/** Removes a badge, from every profile that has it too. */
export async function remove(ctx: MutationCtx, args: unknown) {
  await requireStaff(ctx);
  const badgeId = await badgeOf(ctx, argsOf(args).badge_id);
  await ctx.sql`DELETE FROM profile_badges WHERE badge_id = ${badgeId}`;
  await ctx.sql`DELETE FROM badges WHERE id = ${badgeId}`;
  return { id: badgeId, deleted: true };
}

/**
 * Gives a badge to the profiles in `give` and takes it from those in
 * `take`. The first badge a profile gets shows by its name until its owner
 * picks otherwise. Answers { holders }, how many have the badge now.
 */
export async function setHolders(ctx: MutationCtx, args: unknown) {
  const { member } = await requireStaff(ctx);
  const a = argsOf(args);
  const badgeId = await badgeOf(ctx, a.badge_id);
  const give = list(ids(ctx, a.give, "give", 1000));
  const take = list(ids(ctx, a.take, "take", 1000));
  await ctx.sql`
    DELETE FROM profile_badges WHERE badge_id = ${badgeId}
      AND profile_id IN (SELECT value FROM json_each(${take}))`;
  await ctx.sql`
    INSERT OR IGNORE INTO profile_badges (profile_id, badge_id, featured, granted_at, granted_by)
    SELECT p.id, ${badgeId},
      NOT EXISTS (SELECT 1 FROM profile_badges o WHERE o.profile_id = p.id),
      ${ctx.now}, ${member}
    FROM profiles p
    WHERE p.deleted_at IS NULL
      AND p.id IN (SELECT value FROM json_each(${give}))`;
  const { rows } = await ctx.sql<{ holders: number }>`
    SELECT count(*) AS holders FROM profile_badges WHERE badge_id = ${badgeId}`;
  return { holders: rows[0]?.holders ?? 0 };
}

/** Picks the badge shown by a profile's name; `badge_id` null shows none. */
export async function feature(ctx: MutationCtx, args: unknown) {
  const a = argsOf(args);
  const profile = await actingProfile(ctx, a.profile_id);
  const badgeId = a.badge_id === null ? null : id(ctx, a.badge_id, "badge_id");
  await ctx.sql`
    UPDATE profile_badges SET featured = 0
    WHERE profile_id = ${profile.id} AND featured = 1`;
  if (badgeId) {
    const { changes } = await ctx.sql`
      UPDATE profile_badges SET featured = 1
      WHERE profile_id = ${profile.id} AND badge_id = ${badgeId}`;
    if (!changes) notFound(ctx, "가지고 있지 않은 뱃지입니다.");
  }
  return { profile_id: profile.id, badge_id: badgeId };
}
