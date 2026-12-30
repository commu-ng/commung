// The owner's reading of members' direct messages: the conversations, each
// opened on its own and put on record, and that record. Members are told
// where they write (OwnerReadsNotice).
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft, MessagesSquare, Search } from "lucide-react";
import { useState } from "react";
import {
  AdminGate,
  BackToAdmin,
  formatDateTime,
  PageHeader,
} from "~/components/admin/ui";
import { ProfileAvatar } from "~/components/profile-avatar";
import { LoadingState } from "~/components/shared/LoadingState";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useAuth } from "~/hooks/useAuth";
import { errorMessage, mutate, query } from "~/lib/naru";
import type { Page } from "~/types/post";

export function meta() {
  return [{ title: "메시지 열람" }];
}

interface Brief {
  id: string;
  name: string;
  username: string;
  profile_picture_url: string | null;
}

interface Pair {
  profile_a: Brief | null;
  profile_b: Brief | null;
  message_count: number;
  last_message_at: string;
}

interface Message {
  id: string;
  content: string;
  created_at: string;
  sender: Brief | null;
  images: { id: string; url: string; filename: string }[];
  reactions: { emoji: string; count: number }[];
}

interface View {
  id: string;
  viewer: Brief | null;
  profile_a: Brief | null;
  profile_b: Brief | null;
  created_at: string;
}

const nameOf = (profile: Brief | null) =>
  profile ? `${profile.name} (@${profile.username})` : "알 수 없음";

const pairName = (pair: Pick<Pair, "profile_a" | "profile_b">) =>
  `${nameOf(pair.profile_a)}, ${nameOf(pair.profile_b)}`;

function Failed({ error, message }: { error: unknown; message: string }) {
  return (
    <p className="text-sm text-destructive">{errorMessage(error, message)}</p>
  );
}

/** One conversation; showing it is an opening, on record from then on. */
function Conversation({ pair, onClose }: { pair: Pair; onClose: () => void }) {
  const { currentProfile } = useAuth();
  const profileId = currentProfile?.id;
  const {
    data,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
  } = useInfiniteQuery({
    queryKey: ["admin-messages", pair.profile_a?.id, pair.profile_b?.id],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      mutate<Page<Message>>("moderation:readMessages", {
        profile_id: profileId,
        profile_a: pair.profile_a?.id,
        profile_b: pair.profile_b?.id,
        ...(pageParam && { cursor: pageParam }),
      }),
    getNextPageParam: (last) => last.pagination.next_cursor ?? undefined,
    initialPageParam: undefined as string | undefined,
    enabled: !!profileId,
    // Read once each time it is opened, and not again by itself
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });
  // Pages come newest first, the messages in each oldest first
  const messages = [...(data?.pages ?? [])]
    .reverse()
    .flatMap((page) => page.data);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={onClose}>
          <ArrowLeft className="h-4 w-4" />
          목록
        </Button>
        <h2 className="font-semibold text-foreground min-w-0 truncate">
          {pairName(pair)}
        </h2>
      </div>
      <p className="text-xs text-muted-foreground">
        이 대화를 연 것이 열람 기록에 남았습니다. 소유자가 읽을 수 있다는 안내가
        생기기 전에 보낸 메시지는 보이지 않습니다.
      </p>
      {error ? (
        <Failed error={error} message="메시지를 불러오지 못했습니다" />
      ) : isLoading || !data ? (
        <LoadingState message="메시지를 불러오는 중..." asCard={false} />
      ) : (
        <>
          {hasNextPage && (
            <div className="text-center">
              <Button
                variant="outline"
                size="sm"
                disabled={isFetchingNextPage}
                onClick={() => fetchNextPage()}
              >
                {isFetchingNextPage ? "불러오는 중..." : "이전 메시지 보기"}
              </Button>
            </div>
          )}
          {messages.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              볼 수 있는 메시지가 없습니다
            </p>
          )}
          <ul className="space-y-2">
            {messages.map((message) => {
              const fromA = message.sender?.id === pair.profile_a?.id;
              return (
                <li
                  key={message.id}
                  className={`flex ${fromA ? "justify-start" : "justify-end"}`}
                >
                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm text-foreground ${
                      fromA ? "bg-muted" : "bg-primary/15"
                    }`}
                  >
                    <p className="mb-0.5 text-xs font-semibold text-muted-foreground">
                      {message.sender?.name ?? "알 수 없음"}
                    </p>
                    <p className="whitespace-pre-wrap break-words">
                      {message.content}
                    </p>
                    {message.images.map((image) => (
                      <a
                        key={image.id}
                        href={image.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block"
                      >
                        <img
                          src={image.url}
                          alt={image.filename}
                          className="max-h-48 rounded-lg"
                        />
                      </a>
                    ))}
                    {message.reactions.length > 0 && (
                      <p className="mt-1 text-xs">
                        {message.reactions
                          .map((r) => `${r.emoji} ${r.count}`)
                          .join("  ")}
                      </p>
                    )}
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatDateTime(message.created_at)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function Pairs({ onOpen }: { onOpen: (pair: Pair) => void }) {
  const [search, setSearch] = useState("");
  const [username, setUsername] = useState("");
  const { data, error } = useQuery({
    queryKey: ["admin-message-pairs", username],
    queryFn: () =>
      query<{ data: Pair[]; has_more: boolean }>("moderation:messagePairs", {
        limit: 100,
        username,
      }),
  });
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setUsername(search.trim());
        }}
      >
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="@사용자명으로 찾기 (비우면 전체)"
          aria-label="사용자명"
        />
        <Button type="submit" variant="outline">
          <Search className="h-4 w-4" />
          찾기
        </Button>
      </form>
      {error ? (
        <Failed error={error} message="대화를 불러오지 못했습니다" />
      ) : !data ? (
        <LoadingState asCard={false} />
      ) : data.data.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          볼 수 있는 대화가 없습니다. 소유자가 읽을 수 있다는 안내가 생긴 뒤에
          보낸 메시지부터 보입니다.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {data.data.map((pair) => (
            <li key={`${pair.profile_a?.id} ${pair.profile_b?.id}`}>
              <button
                type="button"
                onClick={() => onOpen(pair)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent"
              >
                {[pair.profile_a, pair.profile_b].map(
                  (profile) =>
                    profile && (
                      <ProfileAvatar
                        key={profile.id}
                        profilePictureUrl={profile.profile_picture_url}
                        name={profile.name}
                        username={profile.username}
                        size="sm"
                      />
                    ),
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {pairName(pair)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    메시지 {pair.message_count}개, 마지막{" "}
                    {formatDateTime(pair.last_message_at)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {data?.has_more && (
        <p className="text-center text-xs text-muted-foreground">
          최근 대화 100개만 보입니다. 나머지는 사용자명으로 찾아 주세요.
        </p>
      )}
    </div>
  );
}

function Views() {
  const { data: views, error } = useQuery({
    queryKey: ["admin-message-views"],
    queryFn: () => query<View[]>("moderation:messageViews", { limit: 100 }),
    staleTime: 0,
  });
  if (error)
    return <Failed error={error} message="열람 기록을 불러오지 못했습니다" />;
  if (!views) return <LoadingState asCard={false} />;
  if (views.length === 0)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        아직 열람한 대화가 없습니다
      </p>
    );
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {views.map((view) => (
        <li key={view.id} className="px-4 py-3 text-sm">
          <p className="text-foreground">{pairName(view)}</p>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(view.created_at)}, {nameOf(view.viewer)}
          </p>
        </li>
      ))}
    </ul>
  );
}

const TABS = [
  { value: "pairs", label: "대화" },
  { value: "views", label: "열람 기록" },
] as const;

function MessagesPage() {
  const [tab, setTab] = useState<"pairs" | "views">("pairs");
  const [open, setOpen] = useState<Pair | null>(null);
  if (open) return <Conversation pair={open} onClose={() => setOpen(null)} />;
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {TABS.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={tab === value ? "default" : "outline"}
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {tab === "pairs" ? <Pairs onOpen={setOpen} /> : <Views />}
    </div>
  );
}

export default function AdminMessages() {
  return (
    <AdminGate need="main_owner">
      <div className="container mx-auto py-8 px-4 max-w-3xl space-y-6">
        <BackToAdmin />
        <PageHeader
          eyebrow="운영"
          icon={MessagesSquare}
          title="메시지 열람"
          description="멤버들이 주고받은 1:1 메시지를 읽습니다. 대화를 열 때마다 기록이 남습니다."
          tone="lilac"
        />
        <MessagesPage />
      </div>
    </AdminGate>
  );
}
