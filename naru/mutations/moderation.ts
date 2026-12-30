// Muting and unmuting profiles (commung's moderation.service), by the
// owner and moderators, each logged in moderation_log; and the owner's
// reading of direct messages, each logged in message_views.
import {
  actingProfile,
  requireMembership,
  requireOwner,
} from "../modules/access.js";
import { logModeration, moderatorProfileId } from "../modules/admin.js";
import {
  argsOf,
  denied,
  id,
  invalid,
  iso,
  limitOf,
  type MutationCtx,
  notFound,
  optionalId,
  optionalText,
  type SqlValue,
  uuidv7,
} from "../modules/core.js";
import {
  briefsById,
  imagesByMessage,
  reactionsByMessage,
} from "../modules/messages.js";

/** The moderator's profile and the target profile, checked as commung did. */
async function moderate(ctx: MutationCtx, args: unknown) {
  const me = await requireMembership(ctx);
  if (me.role !== "owner" && me.role !== "moderator")
    denied(
      ctx,
      "소유자 또는 모더레이터만 이 작업을 수행할 수 있습니다",
      "not_moderator",
    );
  const moderatorId = await moderatorProfileId(ctx, me.member);
  if (!moderatorId) notFound(ctx, "프로필을 찾을 수 없습니다");
  const a = argsOf(args);
  const profileId = id(ctx, a.profile_id, "profile_id");
  const { rows } = await ctx.sql<{
    id: string;
    username: string;
    muted_at: number | null;
  }>`
    SELECT id, username, muted_at FROM profiles
    WHERE id = ${profileId} AND activated_at IS NOT NULL AND deleted_at IS NULL`;
  if (!rows[0]) notFound(ctx, "프로필을 찾을 수 없습니다");
  return { a, moderatorId, profile: rows[0] };
}

/** Mutes a profile, so it cannot post (commung's muteProfile). */
export async function mute(ctx: MutationCtx, args: unknown) {
  const { a, moderatorId, profile } = await moderate(ctx, args);
  if (profile.muted_at !== null)
    ctx.fail("CONFLICT", "프로필이 이미 음소거되었습니다", {
      reason: "already_muted",
    });
  if (moderatorId === profile.id)
    invalid(ctx, "자신의 프로필을 음소거할 수 없습니다", "self");
  const reason = optionalText(ctx, a.reason, "사유", { max: 1000 });
  await ctx.sql`
    UPDATE profiles SET muted_at = ${ctx.now}, muted_by_id = ${moderatorId},
      updated_at = ${ctx.now}
    WHERE id = ${profile.id}`;
  await logModeration(ctx, {
    action: "mute_profile",
    description: reason || `@${profile.username}의 프로필을 음소거했습니다`,
    moderator: moderatorId,
    target_profile_id: profile.id,
  });
  return { message: "프로필이 성공적으로 음소거되었습니다" };
}

/** Unmutes a profile (commung's unmuteProfile). */
export async function unmute(ctx: MutationCtx, args: unknown) {
  const { moderatorId, profile } = await moderate(ctx, args);
  if (profile.muted_at === null)
    invalid(ctx, "프로필이 음소거되지 않았습니다", "not_muted");
  await ctx.sql`
    UPDATE profiles SET muted_at = NULL, muted_by_id = NULL, updated_at = ${ctx.now}
    WHERE id = ${profile.id}`;
  await logModeration(ctx, {
    action: "unmute_profile",
    description: `@${profile.username}의 프로필 음소거를 해제했습니다`,
    moderator: moderatorId,
    target_profile_id: profile.id,
  });
  return { message: "프로필 음소거가 성공적으로 해제되었습니다" };
}

/** How long an opening covers the older pages read after it. */
const VIEW_MS = 60 * 60 * 1000;

/**
 * Two profiles' direct messages, for the community's owner alone: `limit`
 * (50) before `cursor`, oldest first. Only messages whose sender was told
 * that the owner can read them (`owner_notice`), and none deleted for
 * everyone. A mutation, because each opening is written to message_views
 * as `profile_id`, the owner's acting profile, in the same transaction and
 * before anything is read; an older page belongs to an opening of the last
 * hour, or counts as one.
 */
export async function readMessages(ctx: MutationCtx, args: unknown) {
  const { member } = await requireOwner(ctx);
  const a = argsOf(args);
  const viewer = await actingProfile(ctx, a.profile_id);
  const profileA = id(ctx, a.profile_a, "profile_a");
  const profileB = id(ctx, a.profile_b, "profile_b");
  const limit = limitOf(a.limit, 50, 100);
  const cursor = optionalId(ctx, a.cursor, "cursor");
  const profiles = await briefsById(ctx, [profileA, profileB]);
  if (!profiles.has(profileA) || !profiles.has(profileB))
    notFound(ctx, "프로필을 찾을 수 없습니다");
  await ctx.sql`
    INSERT INTO message_views (id, viewer_member, viewer_profile_id, profile_a, profile_b, created_at)
    SELECT ${uuidv7(ctx.now)}, ${member}, ${viewer.id}, ${profileA}, ${profileB}, ${ctx.now}
    WHERE ${cursor} IS NULL OR NOT EXISTS (
      SELECT 1 FROM message_views
      WHERE viewer_member = ${member} AND created_at > ${ctx.now - VIEW_MS}
        AND profile_a IN (${profileA}, ${profileB})
        AND profile_b IN (${profileA}, ${profileB}))`;

  const values: SqlValue[] = [profileA, profileB, profileB, profileA];
  if (cursor) values.push(cursor);
  const { rows: read } = await ctx.sql<{
    id: string;
    content: string;
    sender_id: string;
    read_at: number | null;
    created_at: number;
  }>(
    `SELECT id, content, sender_id, read_at, created_at FROM direct_messages
     WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
       AND deleted_at IS NULL AND owner_notice = 1 ${
         cursor
           ? "AND (created_at, id) < (SELECT created_at, id FROM direct_messages WHERE id = ?)"
           : ""
       }
     ORDER BY created_at DESC, id DESC LIMIT ?`,
    [...values, limit + 1],
  );
  const hasMore = read.length > limit;
  const rows = read.slice(0, limit);
  const messageIds = rows.map((row) => row.id);
  const reactions = await reactionsByMessage(
    ctx,
    "direct_message_reactions",
    messageIds,
  );
  const images = await imagesByMessage(
    ctx,
    "direct_message_images",
    messageIds,
  );
  return {
    data: rows
      .map((row) => ({
        id: row.id,
        content: row.content,
        created_at: iso(row.created_at),
        read_at: iso(row.read_at),
        sender: profiles.get(row.sender_id) ?? null,
        reactions: reactions.get(row.id) ?? [],
        images: images.get(row.id) ?? [],
      }))
      .reverse(),
    pagination: {
      next_cursor: hasMore ? (rows[rows.length - 1]?.id ?? null) : null,
      has_more: hasMore,
    },
  };
}
