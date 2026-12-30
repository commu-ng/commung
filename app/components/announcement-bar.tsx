import { Megaphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  isUnseenAnnouncement,
  markAnnouncementsSeen,
} from "~/lib/announcements-seen";
import { subscribe } from "~/lib/naru";

/** What `posts:latestAnnouncement` answers; null while there is none. */
export interface LatestAnnouncement {
  id: string;
  username: string;
  text: string;
  shown_at: string;
  count: number;
}

/** The first line of a post as plain text, for one line of the page. */
function firstLine(text: string) {
  const line = text
    .split("\n")
    .map((part) => part.trim())
    .find(Boolean);
  return (line ?? "")
    .replace(/^(#+|>|[-*+])\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|`)/g, "");
}

/**
 * The newest announcement in one line atop the timeline, with a dot until
 * the reader opens it, and the way to all of them. Live: a new one shows
 * without a reload.
 */
export function AnnouncementBar() {
  const [latest, setLatest] = useState<LatestAnnouncement | null>(null);
  useEffect(
    () =>
      subscribe<LatestAnnouncement | null>(
        "posts:latestAnnouncement",
        null,
        setLatest,
      ),
    [],
  );
  if (!latest) return null;
  const unseen = isUnseenAnnouncement(latest.shown_at);

  return (
    <div className="mx-4 mb-3 flex h-10 items-center gap-3 rounded-xl border border-border bg-card px-3">
      <Link
        to={`/@${latest.username}/${latest.id}`}
        onClick={() => markAnnouncementsSeen(latest.shown_at)}
        className="flex min-w-0 flex-1 items-center gap-3 text-sm text-foreground hover:text-primary"
      >
        <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-primary">
          <span className="relative">
            <Megaphone className="h-4 w-4" />
            {unseen && (
              <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-destructive ring-2 ring-card" />
            )}
          </span>
          {unseen ? "새 공지" : "공지"}
        </span>
        <span className="min-w-0 truncate">
          {firstLine(latest.text) || "공지사항"}
        </span>
      </Link>
      <Link
        to="/announcements"
        className="shrink-0 text-xs text-muted-foreground hover:text-primary"
      >
        전체 {latest.count}
      </Link>
    </div>
  );
}
