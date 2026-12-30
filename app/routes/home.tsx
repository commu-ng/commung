import { Users } from "lucide-react";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { FrontGate } from "~/components/front-gate";
import { LoginButton } from "~/components/LoginButton";
import { MessageSender } from "~/components/message-sender";
import { PostList, type PostListRef } from "~/components/post-list";
import {
  ScheduledPostsList,
  type ScheduledPostsListRef,
} from "~/components/scheduled-posts-list";
import { EmptyState } from "~/components/shared/EmptyState";
import { useAuth } from "~/hooks/useAuth";
import { useCurrentInstance } from "~/hooks/useCurrentInstance";
import { subscribe } from "~/lib/naru";

/** posts:latest: what the timeline shows has changed when this does. */
type TimelineHead = {
  top_id: string | null;
  top_bumped_at: string | null;
  published_at: string | null;
  scheduled_published_at: string | null;
  deleted_at: string | null;
};

const THROTTLE_MS = 2000;

export default function Home() {
  const postListRef = useRef<PostListRef>(null);
  const scheduledPostsRef = useRef<ScheduledPostsListRef>(null);
  const location = useLocation();
  const {
    isLoading,
    isAuthenticated,
    belongsToCurrentInstance,
    consoleUrl,
    currentProfile,
  } = useAuth();
  const { currentInstance } = useCurrentInstance();

  const handlePostSuccess = () => {
    postListRef.current?.refresh();
    scheduledPostsRef.current?.refresh();
  };

  // Refetch posts when navigating to the page or switching profiles
  // biome-ignore lint/correctness/useExhaustiveDependencies: We want to refetch when profile changes
  useEffect(() => {
    if (isAuthenticated && belongsToCurrentInstance) {
      postListRef.current?.refresh();
    }
  }, [isAuthenticated, belongsToCurrentInstance, currentProfile?.id]);

  // Refetch posts when navigating back from deleted post
  useEffect(() => {
    if (location.state?.refetch) {
      postListRef.current?.refresh();
      // Clear the state
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  // Show the timeline's changes (a new post, a reply, a deletion) as
  // posts:latest reports them, instead of commung's polling every minute
  // while the header showed: at most once in THROTTLE_MS, the changes in
  // between shown together, and none while the tab is hidden, which catches
  // up when it shows again. Scheduled posts reload only when one publishes.
  useEffect(() => {
    if (!isAuthenticated || !belongsToCurrentInstance) return;
    let last: TimelineHead | null = null;
    let timeline = false;
    let scheduled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let shownAt = 0;
    const show = () => {
      timer = null;
      if (document.visibilityState === "hidden") return;
      shownAt = Date.now();
      if (timeline) postListRef.current?.showChanges();
      if (scheduled) scheduledPostsRef.current?.refresh();
      timeline = false;
      scheduled = false;
    };
    const later = () => {
      if (timer) return;
      timer = setTimeout(show, Math.max(0, shownAt + THROTTLE_MS - Date.now()));
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible" && (timeline || scheduled))
        later();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const close = subscribe<TimelineHead>("posts:latest", null, (head) => {
      if (last !== null) {
        if (JSON.stringify(head) !== JSON.stringify(last)) timeline = true;
        if (head.scheduled_published_at !== last.scheduled_published_at)
          scheduled = true;
        if (timeline || scheduled) later();
      }
      last = head;
    });
    return () => {
      close();
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer) clearTimeout(timer);
    };
  }, [isAuthenticated, belongsToCurrentInstance]);

  if (!isAuthenticated && !isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center py-12">
        <div className="w-full max-w-md mx-auto px-4">
          <FrontGate
            action={<LoginButton />}
            fallback={
              <EmptyState
                icon={Users}
                title="로그인이 필요합니다"
                description="이 커뮤에 참여하려면 로그인해주세요."
                actions={<LoginButton />}
              />
            }
          />
        </div>
      </div>
    );
  }

  if (!belongsToCurrentInstance && !isLoading) {
    const applyButton = (
      <a
        href={consoleUrl}
        className="inline-flex items-center justify-center px-7 py-3 bg-primary text-primary-foreground font-semibold rounded-full shadow-marsh hover:shadow-marsh-lg hover:-translate-y-px transition-all"
      >
        가입 신청하기
      </a>
    );

    return (
      <div className="flex min-h-screen items-center justify-center py-12">
        <div className="w-full max-w-md mx-auto px-4">
          <FrontGate
            action={applyButton}
            fallback={
              <EmptyState
                icon={Users}
                title="가입 신청이 필요합니다"
                description="이 커뮤에 가입하려면 신청이 필요합니다."
                actions={applyButton}
              />
            }
          />
        </div>
      </div>
    );
  }

  return (
    <main className="py-4">
      <div className="space-y-0">
        {/* Message Composer */}
        <div className="border-b border-border/70">
          <MessageSender
            key={currentProfile?.id || "no-profile"}
            onPostSuccess={handlePostSuccess}
          />
        </div>

        {/* Scheduled Posts */}
        <ScheduledPostsList ref={scheduledPostsRef} />

        {/* Posts Feed */}
        <div>
          <PostList ref={postListRef} />
        </div>
      </div>
    </main>
  );
}
