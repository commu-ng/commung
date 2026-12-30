// Badges, for the staff: make, edit and delete them, and choose which
// profiles have each.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { AdminGate, BackToAdmin, PageHeader } from "~/components/admin/ui";
import { type Badge, BadgePill } from "~/components/badges";
import { LoadingState } from "~/components/shared/LoadingState";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { useCommunityProfilesQuery } from "~/hooks/useCommunityProfiles";
import { errorMessage, mutate, query } from "~/lib/naru";

export function meta() {
  return [{ title: "뱃지 관리" }];
}

type AdminBadge = Badge & { profile_ids: string[] };

function useBadgeMutation<A, R>(
  mutationFn: (args: A) => Promise<R>,
  { failed, onSuccess }: { failed: string; onSuccess: (result: R) => void },
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (result: R) => {
      await queryClient.invalidateQueries({ queryKey: ["badges"] });
      onSuccess(result);
    },
    onError: (error: unknown) => toast.error(errorMessage(error, failed)),
  });
}

/** Makes a badge, or edits `badge`. */
function BadgeForm({
  badge,
  onSaved,
  onDeleted,
}: {
  badge: AdminBadge | null;
  onSaved: (badgeId: string) => void;
  onDeleted: () => void;
}) {
  const [emoji, setEmoji] = useState(badge?.emoji ?? "");
  const [name, setName] = useState(badge?.name ?? "");
  const [description, setDescription] = useState(badge?.description ?? "");
  const emojiId = useId();
  const nameId = useId();
  const descriptionId = useId();
  const save = useBadgeMutation(
    () => {
      const fields = { emoji, name, description };
      return badge
        ? mutate<Badge>("badges:update", { badge_id: badge.id, ...fields })
        : mutate<Badge>("badges:create", fields);
    },
    {
      failed: "뱃지를 저장하지 못했습니다",
      onSuccess: (saved) => {
        toast.success(badge ? "저장되었습니다" : "뱃지를 만들었습니다");
        onSaved(saved.id);
      },
    },
  );
  const remove = useBadgeMutation(
    () => mutate("badges:remove", { badge_id: badge?.id }),
    {
      failed: "뱃지를 삭제하지 못했습니다",
      onSuccess: () => {
        toast.success("뱃지를 삭제했습니다");
        onDeleted();
      },
    },
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>{badge ? "뱃지 편집" : "새 뱃지"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined);
          }}
        >
          <div className="grid grid-cols-[5rem_1fr] gap-3">
            <div>
              <Label htmlFor={emojiId}>이모지</Label>
              <Input
                id={emojiId}
                value={emoji}
                onChange={(e) => setEmoji(e.target.value)}
                maxLength={16}
                placeholder="⭐"
              />
            </div>
            <div>
              <Label htmlFor={nameId}>이름</Label>
              <Input
                id={nameId}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={30}
                placeholder="이벤트 우승"
              />
            </div>
          </div>
          <div>
            <Label htmlFor={descriptionId}>설명 (선택)</Label>
            <Input
              id={descriptionId}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="뱃지에 마우스를 올리면 보입니다"
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="submit"
              disabled={!emoji.trim() || !name.trim() || save.isPending}
            >
              {badge ? "저장" : "만들기"}
            </Button>
            {badge && (
              <Button
                type="button"
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => {
                  if (
                    confirm(
                      `"${badge.name}" 뱃지를 삭제하시겠습니까? 가진 프로필 모두에서 사라집니다.`,
                    )
                  )
                    remove.mutate(undefined);
                }}
              >
                <Trash2 className="h-4 w-4" />
                삭제
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** Which profiles have `badge`: the ticks are saved together. */
function Holders({ badge }: { badge: AdminBadge }) {
  const { data: profiles, isLoading } = useCommunityProfilesQuery();
  const [ticked, setTicked] = useState(() => new Set(badge.profile_ids));
  const [filter, setFilter] = useState("");
  const had = new Set(badge.profile_ids);
  const give = [...ticked].filter((id) => !had.has(id));
  const take = [...had].filter((id) => !ticked.has(id));
  const save = useBadgeMutation(
    () =>
      mutate<{ holders: number }>("badges:setHolders", {
        badge_id: badge.id,
        give,
        take,
      }),
    {
      failed: "저장하지 못했습니다",
      onSuccess: ({ holders }) =>
        toast.success(`프로필 ${holders}개가 이 뱃지를 가지고 있습니다`),
    },
  );
  const q = filter.trim().toLowerCase();
  const shown = (profiles ?? []).filter(
    (profile) =>
      !q ||
      profile.name.toLowerCase().includes(q) ||
      profile.username.toLowerCase().includes(q),
  );
  const tick = (profileIds: string[], on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      for (const id of profileIds) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const shownIds = shown.map((profile) => profile.id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>가진 프로필 ({ticked.size})</CardTitle>
        <CardDescription>
          고른 프로필에 뱃지를 주고, 해제한 프로필에서는 뺍니다. 처음 받은
          뱃지는 이름 옆에 바로 보이고, 각자 프로필 페이지에서 바꿀 수 있습니다.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Input
            className="max-w-xs"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="이름 또는 사용자명으로 검색"
            aria-label="프로필 검색"
          />
          <Button variant="outline" onClick={() => tick(shownIds, true)}>
            모두 선택
          </Button>
          <Button variant="outline" onClick={() => tick(shownIds, false)}>
            모두 해제
          </Button>
        </div>
        {isLoading ? (
          <LoadingState asCard={false} />
        ) : (
          <ul className="max-h-96 overflow-y-auto rounded-md border divide-y">
            {shown.map((profile) => (
              <li key={profile.id}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-accent">
                  <input
                    type="checkbox"
                    checked={ticked.has(profile.id)}
                    onChange={(e) => tick([profile.id], e.target.checked)}
                  />
                  <span className="font-medium">{profile.name}</span>
                  <span className="text-muted-foreground">
                    @{profile.username}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <Button
          disabled={save.isPending || (!give.length && !take.length)}
          onClick={() => save.mutate(undefined)}
        >
          저장
        </Button>
      </CardContent>
    </Card>
  );
}

function BadgesPage() {
  const { data: badges, error } = useQuery({
    queryKey: ["badges", "admin"],
    queryFn: () => query<AdminBadge[]>("badges:admin"),
  });
  const [selected, setSelected] = useState<string | null>(null);
  if (error)
    return (
      <p className="text-destructive">
        {errorMessage(error, "뱃지를 불러올 수 없습니다")}
      </p>
    );
  if (!badges) return <LoadingState />;
  const badge = badges.find((b) => b.id === selected) ?? null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {badges.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={b.id === selected}
            onClick={() => setSelected(b.id)}
            className={`inline-flex items-center gap-2 rounded-full border bg-card py-1 pl-1 pr-3 text-xs text-muted-foreground hover:bg-accent ${
              b.id === selected ? "border-primary" : "border-border"
            }`}
          >
            <BadgePill badge={b} />
            {b.profile_ids.length}
          </button>
        ))}
        {badge && (
          <Button size="sm" variant="outline" onClick={() => setSelected(null)}>
            <Plus className="h-4 w-4" />새 뱃지
          </Button>
        )}
      </div>
      <BadgeForm
        key={badge?.id ?? "new"}
        badge={badge}
        onSaved={setSelected}
        onDeleted={() => setSelected(null)}
      />
      {badge && <Holders key={badge.id} badge={badge} />}
    </div>
  );
}

export default function AdminBadges() {
  return (
    <AdminGate need="staff">
      <div className="container mx-auto py-8 px-4 max-w-3xl space-y-6">
        <BackToAdmin />
        <PageHeader
          eyebrow="운영"
          icon={Award}
          title="뱃지"
          description="뱃지를 만들어 프로필에 줍니다"
          tone="butter"
        />
        <BadgesPage />
      </div>
    </AdminGate>
  );
}
