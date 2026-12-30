import { useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { AnnouncementBar } from "~/components/announcement-bar";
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

// The tab the reader last chose, kept in this browser.
const TAB_KEY = "timeline-tab";
type Tab = "home" | "posts";
const TABS: { value: Tab; label: string }[] = [
  { value: "home", label: "홈" },
  { value: "posts", label: "게시물" },
];

function savedTab(): Tab {
  try {
    return localStorage.getItem(TAB_KEY) === "posts" ? "posts" : "home";
  } catch {
    return "home";
  }
}

/** 홈: posts with their replies; 게시물: the posts alone, newest first. */
function TimelineTabs({
  tab,
  onChange,
}: {
  tab: Tab;
  onChange: (tab: Tab) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="타임라인"
      className="flex border-b border-border/70"
    >
      {TABS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={tab === value}
          onClick={() => onChange(value)}
          className={`flex-1 h-11 text-sm border-b-2 transition-colors ${
            tab === value
              ? "border-primary text-foreground font-semibold"
              : "border-transparent text-muted-foreground hover:text-foreground hover:bg-accent/50"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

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
  const [tab, setTab] = useState<Tab>(savedTab);
  const queryClient = useQueryClient();
  const changeTab = (next: Tab) => {
    // The other tab's list may have missed what changed under this one.
    queryClient.invalidateQueries({
      queryKey: ["posts"],
      refetchType: "none",
    });
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Storage is off: the choice lasts until the page closes.
    }
  };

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
      {belongsToCurrentInstance && <AnnouncementBar />}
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

        <TimelineTabs tab={tab} onChange={changeTab} />

        {/* Posts Feed */}
        <div>
          <PostList key={tab} ref={postListRef} rootsOnly={tab === "posts"} />
        </div>
      </div>
    </main>
  );
}
