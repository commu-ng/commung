import {
  type InfiniteData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "~/hooks/useAuth";
import { useCurrentInstance } from "~/hooks/useCurrentInstance";
import { query } from "~/lib/naru";
import type { Page, Post } from "~/types/post";
import { PostCard } from "./post-card";
import { EmptyState } from "./shared/EmptyState";
import { LoadingState } from "./shared/LoadingState";
import { PostCardSkeleton } from "./skeletons/PostCardSkeleton";

export interface PostListRef {
  /** Reloads every page shown, after the reader's own change. */
  refresh: () => void;
  /**
   * Shows that the timeline changed elsewhere, for one request at most: the
   * first page alone is reloaded, the later ones dropped (they load again on
   * scrolling), unless the reader has scrolled down, who is offered the
   * change instead. Reloading every page shown, in every open tab, on every
   * post and reply, was most of a busy community's requests (2026-12-04).
   */
  showChanges: () => void;
}

// How far down the reader may be and still have the timeline reload under
// them: past it, the pages below would vanish while being read.
const NEAR_TOP = 400;

interface PostListProps {
  /** The posts alone, newest first, without their replies. */
  rootsOnly?: boolean;
}

export const PostList = forwardRef<PostListRef, PostListProps>(
  ({ rootsOnly = false }, ref) => {
    const { currentProfile } = useAuth();
    const { isOwner: isCommunityOwner, isModerator } = useCurrentInstance();
    const POSTS_PER_PAGE = 20;
    const [_newPostIds, setNewPostIds] = useState<Set<string>>(new Set());
    const [_deletingPostIds, setDeletingPostIds] = useState<Set<string>>(
      new Set(),
    );
    const previousPostIdsRef = useRef<Set<string>>(new Set());
    const queryClient = useQueryClient();
    const [hasChanges, setHasChanges] = useState(false);

    // The home tab's key is the one prefetched (usePrefetchRoutes).
    const queryKey = useMemo(
      () =>
        rootsOnly
          ? ["posts", currentProfile?.id, "roots"]
          : ["posts", currentProfile?.id],
      [rootsOnly, currentProfile?.id],
    );

    // Fetch posts with infinite query
    const {
      data,
      fetchNextPage,
      hasNextPage,
      isFetchingNextPage,
      isLoading,
      isError,
      error,
      refetch,
    } = useInfiniteQuery({
      queryKey,
      queryFn: async ({ pageParam }: { pageParam: string | undefined }) => {
        return query<Page<Post>>("posts:list", {
          limit: POSTS_PER_PAGE,
          ...(pageParam && { cursor: pageParam }),
          ...(currentProfile?.id && { profile_id: currentProfile.id }),
          ...(rootsOnly && { roots_only: true }),
        });
      },
      getNextPageParam: (lastPage) => {
        // Use cursor from API response
        return lastPage.pagination.has_more
          ? lastPage.pagination.next_cursor
          : undefined;
      },
      initialPageParam: undefined as string | undefined,
      enabled: !!currentProfile?.id,
      staleTime: 2 * 60 * 1000, // 2 minutes - posts are dynamic but can be cached briefly
      gcTime: 10 * 60 * 1000, // 10 minutes - keep in cache for navigation back
      refetchOnMount: true, // Refetch on mount to get new posts
    });

    // Flatten all posts from all pages
    const allPosts = data?.pages.flatMap((page) => page.data) ?? [];

    // Detect new posts when data changes
    useEffect(() => {
      if (allPosts.length > 0) {
        const currentPostIds = new Set(allPosts.map((post) => post.id));
        const newIds = new Set<string>();

        // Find posts that are in current but not in previous
        for (const postId of currentPostIds) {
          if (!previousPostIdsRef.current.has(postId)) {
            newIds.add(postId);
          }
        }

        // Update new posts state
        if (newIds.size > 0) {
          setNewPostIds(newIds);
          // Clear new status after animation duration (2 seconds)
          setTimeout(() => {
            setNewPostIds(new Set());
          }, 2000);
        }

        // Update previous posts reference
        previousPostIdsRef.current = currentPostIds;
      }
    }, [allPosts]);

    // Ref for the sentinel element at the bottom of the list
    const sentinelRef = useRef<HTMLDivElement>(null);

    // Intersection Observer for infinite scroll
    useEffect(() => {
      const sentinel = sentinelRef.current;
      if (!sentinel) return;

      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          // Load more when sentinel is visible and we have more pages
          if (entry?.isIntersecting && hasNextPage && !isFetchingNextPage) {
            fetchNextPage();
          }
        },
        {
          // Trigger when sentinel is 200px from viewport
          rootMargin: "200px",
          threshold: 0,
        },
      );

      observer.observe(sentinel);

      return () => {
        observer.disconnect();
      };
    }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

    // Handle post deletion with animation
    const handlePostDelete = useCallback(
      (postId: string) => {
        // Add to deleting set to trigger fade-out animation
        setDeletingPostIds((prev) => new Set(prev).add(postId));

        // Wait for animation to complete, then refetch
        setTimeout(() => {
          refetch();
          // Remove from deleting set after refetch
          setDeletingPostIds((prev) => {
            const next = new Set(prev);
            next.delete(postId);
            return next;
          });
        }, 300); // 300ms for fade-out animation
      },
      [refetch],
    );

    // The first page alone, fresh: the cached pages after it are dropped first,
    // since refetching an infinite query fetches every page it holds.
    const reloadFirstPage = useCallback(() => {
      setHasChanges(false);
      queryClient.setQueryData<InfiniteData<Page<Post>, string | undefined>>(
        queryKey,
        (old) =>
          old && old.pages.length > 1
            ? {
                pages: old.pages.slice(0, 1),
                pageParams: old.pageParams.slice(0, 1),
              }
            : old,
      );
      return refetch();
    }, [queryClient, queryKey, refetch]);

    const showChanges = useCallback(() => {
      if ((data?.pages.length ?? 0) <= 1) {
        setHasChanges(false);
        refetch();
      } else if (window.scrollY < NEAR_TOP) reloadFirstPage();
      else setHasChanges(true);
    }, [data?.pages.length, refetch, reloadFirstPage]);

    useImperativeHandle(ref, () => ({
      refresh: () => {
        setHasChanges(false);
        refetch();
      },
      showChanges,
    }));

    if (isLoading || !currentProfile?.id) {
      return (
        <div className="space-y-4">
          {Array.from({ length: 3 }, () => (
            <PostCardSkeleton key={crypto.randomUUID()} />
          ))}
        </div>
      );
    }

    if (isError) {
      return (
        <div className="space-y-4">
          <EmptyState
            iconElement={
              <div className="w-16 h-16 bg-destructive/15 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-2xl">❌</span>
              </div>
            }
            title="오류가 발생했습니다"
            description={
              error instanceof Error
                ? error.message
                : "게시물을 가져오는 데 실패했습니다"
            }
            actions={
              <button
                type="button"
                onClick={() => refetch()}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
              >
                다시 시도
              </button>
            }
          />
        </div>
      );
    }

    return (
      <div>
        {allPosts.length === 0 ? (
          <EmptyState
            iconElement={<span className="text-2xl">📝</span>}
            title="아직 게시물이 없습니다"
            description="첫 번째 게시물을 작성해보세요!"
          />
        ) : (
          <>
            {hasChanges && (
              <div className="sticky top-16 md:top-4 z-30 flex h-0 justify-center">
                <button
                  type="button"
                  onClick={() => {
                    reloadFirstPage();
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="mt-2 h-fit px-4 py-1.5 rounded-full bg-primary text-primary-foreground text-sm font-semibold shadow-marsh hover:shadow-marsh-lg transition-shadow"
                >
                  새 글 보기
                </button>
              </div>
            )}
            <div>
              {allPosts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  currentProfileId={currentProfile?.id}
                  onDelete={() => handlePostDelete(post.id)}
                  onRefresh={() => handlePostDelete(post.id)}
                  isCommunityOwner={isCommunityOwner}
                  isModerator={isModerator}
                />
              ))}
            </div>

            {/* Sentinel element for Intersection Observer */}
            <div ref={sentinelRef} className="h-px" aria-hidden="true" />

            {/* Loading indicator for infinite scroll */}
            {isFetchingNextPage && (
              <LoadingState message="더 많은 게시물을 불러오는 중..." />
            )}

            {/* End of content indicator */}
            {!hasNextPage && allPosts.length > 0 && (
              <div className="bg-background border-b border-border p-6 text-center">
                <p className="text-muted-foreground text-sm">
                  모든 게시물을 확인했습니다
                </p>
              </div>
            )}
          </>
        )}
      </div>
    );
  },
);
