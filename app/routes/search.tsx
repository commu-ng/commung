import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Clock, Hash, Search, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { LoginButton } from "~/components/LoginButton";
import { PostCard } from "~/components/post-card";
import { FullPostContext } from "~/components/post/PostCardContent";
import { ProfileAvatar } from "~/components/profile-avatar";
import { ReplyContext } from "~/components/reply-context";
import { EmptyState } from "~/components/shared/EmptyState";
import { LoadingState } from "~/components/shared/LoadingState";
import { Spinner } from "~/components/ui/spinner";
import { useAuth } from "~/hooks/useAuth";
import { useCommunityProfilesQuery } from "~/hooks/useCommunityProfiles";
import { useCurrentInstance } from "~/hooks/useCurrentInstance";
import { query } from "~/lib/naru";
import type { Page, Post } from "~/types/post";

type SearchKind = "all" | "posts" | "replies";

const KINDS: { value: SearchKind; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "posts", label: "게시물" },
  { value: "replies", label: "답글" },
];

// The last searches made in this browser, newest first
const RECENT_KEY = "commung-recent-searches";
const RECENT_MAX = 8;

function readRecent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

function writeRecent(recent: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Without storage, nothing is remembered.
  }
}

/**
 * Marks `words` in the text under `root` with the search-match highlight
 * (app.css), leaving the page's elements as they are: the CSS Custom
 * Highlight API. A browser without it shows no marks.
 */
function markWords(root: HTMLElement, words: string) {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.toLowerCase() ?? "";
    let at = text.indexOf(words);
    // Lowercasing can change a text's length ("İ"), so mind its end
    while (at >= 0 && at + words.length <= (node.textContent?.length ?? 0)) {
      const range = new Range();
      range.setStart(node, at);
      range.setEnd(node, at + words.length);
      ranges.push(range);
      at = text.indexOf(words, at + words.length);
    }
  }
  CSS.highlights.set("search-match", new Highlight(...ranges));
}

export function meta() {
  return [{ title: "검색" }, { name: "description", content: "게시물 검색" }];
}

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    isAuthenticated,
    belongsToCurrentInstance,
    currentProfile,
    isLoading: authLoading,
    consoleUrl,
  } = useAuth();
  const { isOwner: isCommunityOwner, isModerator } = useCurrentInstance();
  const POSTS_PER_PAGE = 20;

  // Get query from URL or empty string
  const urlQuery = searchParams.get("q") || "";
  const [inputValue, setInputValue] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);
  const [kind, setKind] = useState<SearchKind>("all");

  // The query this page last put in the URL, to tell it from one that a
  // #tag in the results or the back button put there
  const ownQuery = useRef(urlQuery);
  useEffect(() => {
    if (urlQuery === ownQuery.current) return;
    ownQuery.current = urlQuery;
    setInputValue(urlQuery);
    setDebouncedQuery(urlQuery);
  }, [urlQuery]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      const q = inputValue.trim();
      setDebouncedQuery(q);
      // Update URL with search query
      if (q === ownQuery.current) return;
      ownQuery.current = q;
      setSearchParams(q ? { q } : {}, { replace: true });
    }, 500);

    return () => clearTimeout(timer);
  }, [inputValue, setSearchParams]);

  // Recent searches
  const [recent, setRecent] = useState(readRecent);
  useEffect(() => {
    if (debouncedQuery.length < 2) return;
    setRecent((list) =>
      [debouncedQuery, ...list.filter((q) => q !== debouncedQuery)].slice(
        0,
        RECENT_MAX,
      ),
    );
  }, [debouncedQuery]);
  useEffect(() => writeRecent(recent), [recent]);

  const canSearch = !!isAuthenticated && !!belongsToCurrentInstance;

  // The most used tags, offered while there is nothing to search for
  const { data: popularTags = [] } = useQuery({
    queryKey: ["popular-hashtags"],
    queryFn: () =>
      query<{ tag: string; count: number }[]>("search:popularHashtags"),
    staleTime: 5 * 60000,
    enabled: canSearch && debouncedQuery.length < 2,
  });

  // Profiles whose name or username holds the words, from the list the app
  // keeps anyway
  const { data: profiles } = useCommunityProfilesQuery(canSearch);
  const foundProfiles = useMemo(() => {
    const words = debouncedQuery.replace(/^@/, "").toLowerCase();
    if (!words || words.startsWith("#")) return [];
    return (profiles ?? [])
      .filter(
        (profile) =>
          profile.name.toLowerCase().includes(words) ||
          profile.username.toLowerCase().includes(words),
      )
      .slice(0, 8);
  }, [profiles, debouncedQuery]);

  // Fetch search results with infinite query
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isError,
    refetch,
  } = useInfiniteQuery({
    queryKey: ["search", debouncedQuery, kind, currentProfile?.id],
    queryFn: async ({ pageParam }: { pageParam: string | undefined }) => {
      if (!debouncedQuery || debouncedQuery.length < 2) {
        return {
          data: [] as Post[],
          pagination: { next_cursor: null, has_more: false, total_count: 0 },
        };
      }

      return query<Page<Post>>("posts:search", {
        q: debouncedQuery,
        ...(kind !== "all" && { kind }),
        limit: POSTS_PER_PAGE,
        ...(pageParam && { cursor: pageParam }),
        ...(currentProfile?.id && { profile_id: currentProfile.id }),
      });
    },
    getNextPageParam: (lastPage) => {
      return lastPage.pagination.has_more
        ? (lastPage.pagination.next_cursor ?? undefined)
        : undefined;
    },
    initialPageParam: undefined as string | undefined,
    enabled: canSearch && debouncedQuery.length >= 2,
  });

  const searchResults =
    data?.pages.flatMap((page: { data: Post[] }) => page.data) ?? [];
  const totalCount = data?.pages[0]?.pagination.total_count;

  // Mark the words in the results, again whenever their text changes (more
  // of them, a content warning opened)
  const [resultsElement, setResultsElement] = useState<HTMLDivElement | null>(
    null,
  );
  useEffect(() => {
    const words = debouncedQuery.replace(/^@[A-Za-z0-9_]+\s*/, "");
    if (!resultsElement || !words || !("highlights" in CSS)) return;
    const mark = () => markWords(resultsElement, words.toLowerCase());
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(resultsElement, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => {
      observer.disconnect();
      CSS.highlights.delete("search-match");
    };
  }, [resultsElement, debouncedQuery]);

  // Infinite scroll trigger
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Scroll event listener for infinite scroll
  useEffect(() => {
    const handleScroll = () => {
      const scrollTop =
        document.documentElement.scrollTop || document.body.scrollTop;
      const scrollHeight =
        document.documentElement.scrollHeight || document.body.scrollHeight;
      const clientHeight =
        document.documentElement.clientHeight || window.innerHeight;

      if (scrollHeight - scrollTop - clientHeight < 200) {
        loadMore();
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [loadMore]);

  if (!isAuthenticated && !authLoading) {
    return (
      <div className="flex items-center justify-center min-h-[80vh]">
        <div className="max-w-md mx-auto px-4">
          <EmptyState
            icon={Users}
            title="로그인이 필요합니다"
            description="게시물을 검색하려면 로그인해주세요."
            actions={<LoginButton />}
          />
        </div>
      </div>
    );
  }

  if (!belongsToCurrentInstance && !authLoading) {
    const applyUrl = consoleUrl;

    return (
      <div className="flex items-center justify-center min-h-[80vh]">
        <div className="max-w-md mx-auto px-4">
          <EmptyState
            icon={Users}
            title="가입 신청이 필요합니다"
            description="이 커뮤의 게시물을 검색하려면 가입이 필요합니다."
            actions={
              <a
                href={applyUrl}
                className="inline-flex items-center justify-center px-6 py-3 bg-primary text-primary-foreground font-medium rounded-lg hover:bg-primary/90 transition-colors"
              >
                가입 신청하기
              </a>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      <main className="max-w-4xl mx-auto px-4 py-8">
        <div className="max-w-2xl mx-auto">
          {/* Search Input */}
          <div className="bg-card rounded-2xl shadow-marsh border border-border p-4 mb-6">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="게시물, 답글, 프로필 검색..."
                className="w-full pl-10 pr-10 py-3 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-foreground placeholder:text-muted-foreground"
              />
              {inputValue && (
                <button
                  type="button"
                  onClick={() => setInputValue("")}
                  aria-label="검색어 지우기"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="mt-3 flex items-center gap-1">
              {KINDS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={kind === item.value}
                  onClick={() => setKind(item.value)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    kind === item.value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              #태그로 찾거나, @사용자명을 앞에 써서 그 프로필의 글만 찾을 수
              있습니다.
            </p>
          </div>

          {/* Profiles */}
          {foundProfiles.length > 0 && (
            <div className="mb-6">
              <h2 className="text-sm font-medium text-muted-foreground mb-2">
                프로필
              </h2>
              <div className="flex flex-wrap gap-2">
                {foundProfiles.map((profile) => (
                  <Link
                    key={profile.id}
                    to={`/@${profile.username}`}
                    className="inline-flex items-center gap-2 max-w-full pl-1 pr-3 py-1 bg-card border border-border rounded-full text-sm hover:bg-accent transition-colors"
                  >
                    <ProfileAvatar
                      profilePictureUrl={profile.profile_picture_url}
                      name={profile.name}
                      username={profile.username}
                      size="sm"
                    />
                    <span className="font-medium text-foreground truncate">
                      {profile.name}
                    </span>
                    <span className="text-muted-foreground truncate">
                      @{profile.username}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Before a search: popular tags and recent searches */}
          {debouncedQuery.length < 2 &&
            (popularTags.length > 0 || recent.length > 0) && (
              <div className="bg-card rounded-2xl shadow-marsh border border-border p-4 mb-6 space-y-4">
                {popularTags.length > 0 && (
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground mb-2">
                      <Hash className="h-4 w-4" />
                      많이 쓴 태그
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {popularTags.map((item) => (
                        <button
                          key={item.tag}
                          type="button"
                          onClick={() => setInputValue(`#${item.tag}`)}
                          className="inline-flex items-center gap-1.5 max-w-full px-3 py-1 border border-border rounded-full text-sm hover:bg-accent transition-colors"
                        >
                          <span className="font-medium text-foreground truncate">
                            #{item.tag}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {item.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {recent.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h2 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                        <Clock className="h-4 w-4" />
                        최근 검색어
                      </h2>
                      <button
                        type="button"
                        onClick={() => setRecent([])}
                        className="text-xs text-muted-foreground hover:text-foreground"
                      >
                        모두 지우기
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {recent.map((q) => (
                        <span
                          key={q}
                          className="inline-flex items-center gap-1 max-w-full pl-3 pr-2 py-1 border border-border rounded-full text-sm"
                        >
                          <button
                            type="button"
                            onClick={() => setInputValue(q)}
                            className="text-foreground hover:text-primary truncate"
                          >
                            {q}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setRecent((list) => list.filter((x) => x !== q))
                            }
                            aria-label={`${q} 지우기`}
                            className="text-muted-foreground hover:text-foreground"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

          {/* Search Results */}
          {!debouncedQuery || debouncedQuery.length < 2 ? (
            <EmptyState
              icon={Search}
              title="검색어를 입력해주세요"
              description="최소 2자 이상 입력하여 게시물을 검색할 수 있습니다."
            />
          ) : isLoading ? (
            <div className="text-center py-12">
              <Spinner className="h-8 w-8 mx-auto mb-4" />
              <p className="text-muted-foreground">검색 중...</p>
            </div>
          ) : isError ? (
            <div className="text-center py-12">
              <div className="w-16 h-16 bg-destructive/15 rounded-full flex items-center justify-center mx-auto mb-4">
                <Search className="h-8 w-8 text-destructive" />
              </div>
              <h2 className="text-lg font-semibold text-foreground mb-2">
                오류가 발생했습니다
              </h2>
              <p className="text-muted-foreground mb-4">
                검색 중 오류가 발생했습니다
              </p>
              <button
                type="button"
                onClick={() => refetch()}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
              >
                다시 시도
              </button>
            </div>
          ) : searchResults.length === 0 ? (
            <EmptyState
              icon={Search}
              title="검색 결과가 없습니다"
              description={`"${debouncedQuery}"에 대한 검색 결과를 찾을 수 없습니다.`}
              actions={
                <Link
                  to="/"
                  className="text-primary hover:text-primary/90 font-medium"
                >
                  홈으로 이동
                </Link>
              }
            />
          ) : (
            <div className="space-y-4">
              <div className="bg-card rounded-2xl shadow-marsh border border-border p-4 mb-6">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Search className="h-4 w-4" />
                  <span>검색 결과 {totalCount ?? searchResults.length}개</span>
                </div>
              </div>

              {/* In full, so the words found are never below the cut */}
              <FullPostContext.Provider value={true}>
                <div className="space-y-4" ref={setResultsElement}>
                  {searchResults.map((post: Post) => (
                    <div key={post.id}>
                      <ReplyContext parent={post.parent_summary} />
                      <PostCard
                        post={post}
                        // A found reply reads as a post of its own.
                        displayDepth={0}
                        currentProfileId={currentProfile?.id}
                        onDelete={() => refetch()}
                        isCommunityOwner={isCommunityOwner}
                        isModerator={isModerator}
                      />
                    </div>
                  ))}
                </div>
              </FullPostContext.Provider>

              {/* Loading indicator for infinite scroll */}
              {isFetchingNextPage && (
                <div className="mt-6">
                  <LoadingState message="더 많은 결과를 불러오는 중..." />
                </div>
              )}

              {/* End of content indicator */}
              {!hasNextPage && searchResults.length > 0 && (
                <div className="bg-background rounded-2xl border border-border p-6 text-center mt-6">
                  <p className="text-muted-foreground text-sm">
                    모든 검색 결과를 확인했습니다
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
