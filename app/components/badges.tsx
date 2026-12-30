// Badges (naru/queries/badges.ts): the one a profile shows by its name, and
// all it has, where its owner picks which to show.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "~/hooks/useAuth";
import { errorMessage, mutate, query } from "~/lib/naru";
import { cn } from "~/lib/utils";

export interface Badge {
  id: string;
  name: string;
  emoji: string;
  description: string | null;
}

/** A badge as a small pill; `className` colours it. */
export function BadgePill({
  badge,
  className,
}: {
  badge: Badge;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary",
        className,
      )}
      title={
        badge.description ? `${badge.name}: ${badge.description}` : badge.name
      }
    >
      <span aria-hidden="true">{badge.emoji}</span>
      <span className="truncate">{badge.name}</span>
    </span>
  );
}

/** The badge a profile shows by its name, if any (members see them). */
export function FeaturedBadge({
  profileId,
  className,
}: {
  profileId: string;
  className?: string;
}) {
  const { belongsToCurrentInstance } = useAuth();
  // One call for every name on the page
  const { data } = useQuery({
    queryKey: ["badges", "featured"],
    queryFn: () => query<Record<string, Badge>>("badges:featured"),
    staleTime: 5 * 60000,
    enabled: belongsToCurrentInstance,
  });
  const badge = data?.[profileId];
  return badge ? <BadgePill badge={badge} className={className} /> : null;
}

/** One of the badges on a profile's page; a button with `onPress`. */
function ProfileBadge({
  badge,
  onPress,
  disabled,
}: {
  badge: Badge & { featured: boolean };
  onPress?: () => void;
  disabled: boolean;
}) {
  const pill = (
    <BadgePill
      badge={badge}
      className={
        badge.featured ? "bg-white text-slate-800" : "bg-white/20 text-white"
      }
    />
  );
  if (!onPress) return pill;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={badge.featured}
      onClick={onPress}
      className="max-w-full rounded-full transition-opacity hover:opacity-80"
    >
      {pill}
    </button>
  );
}

/**
 * The badges on a profile's page, over its coloured header. `own`: pressing
 * one shows it by the name, and pressing that one again shows none.
 */
export function ProfileBadges({
  profileId,
  own,
}: {
  profileId: string;
  own: boolean;
}) {
  const { belongsToCurrentInstance } = useAuth();
  const queryClient = useQueryClient();
  const { data: badges = [] } = useQuery({
    queryKey: ["badges", "profile", profileId],
    queryFn: () =>
      query<(Badge & { featured: boolean })[]>("badges:ofProfile", {
        profile_id: profileId,
      }),
    enabled: belongsToCurrentInstance,
  });
  const feature = useMutation({
    mutationFn: (badgeId: string | null) =>
      mutate("badges:feature", { profile_id: profileId, badge_id: badgeId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["badges"] }),
    onError: (error) =>
      toast.error(errorMessage(error, "뱃지를 바꾸지 못했습니다")),
  });
  if (badges.length === 0) return null;
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-1.5">
        {badges.map((badge) => (
          <ProfileBadge
            key={badge.id}
            badge={badge}
            onPress={
              own
                ? () => feature.mutate(badge.featured ? null : badge.id)
                : undefined
            }
            disabled={feature.isPending}
          />
        ))}
      </div>
      {own && (
        <p className="mt-1.5 text-xs text-white/80">
          누른 뱃지가 이름 옆에 보입니다.
        </p>
      )}
    </div>
  );
}
