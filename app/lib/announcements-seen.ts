/**
 * Which announcements this browser has seen: when the newest one the
 * reader opened came out. Each reader's own, kept in localStorage.
 */
const KEY = "announcements-seen-at";

/** Whether an announcement that came out at `shownAt` is new to the reader. */
export function isUnseenAnnouncement(shownAt: string): boolean {
  try {
    return Date.parse(shownAt) > Date.parse(localStorage.getItem(KEY) ?? "0");
  } catch {
    return false;
  }
}

/** Marks everything up to `shownAt` as seen. */
export function markAnnouncementsSeen(shownAt: string) {
  if (!isUnseenAnnouncement(shownAt)) return;
  try {
    localStorage.setItem(KEY, shownAt);
  } catch {
    // Storage is off: the mark cannot be kept.
  }
}
