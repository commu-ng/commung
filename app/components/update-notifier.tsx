import { useEffect } from "react";
import { toast } from "sonner";

/**
 * Tells people with the site open that it was updated, with a button to
 * reload into the new version; nothing reloads by itself.
 *
 * Every build names its route manifest after a hash of the app
 * (`/assets/manifest-<hash>.js`), and `/index.html` is served as a plain
 * file. So this tab runs the hash in `window.__reactRouterManifest`, and
 * the site's current one is the hash in `/index.html`: when they differ,
 * the site was updated.
 */

const CHECK_EVERY_MS = 5 * 60_000;

declare global {
  interface Window {
    __reactRouterManifest?: { version?: string };
  }
}

async function publishedVersion(): Promise<string | undefined> {
  const response = await fetch("/index.html", { cache: "no-store" });
  if (!response.ok) return undefined;
  const html = await response.text();
  return html.match(/\/assets\/manifest-([0-9a-zA-Z]+)\.js/)?.[1];
}

export function UpdateNotifier() {
  useEffect(() => {
    const running = window.__reactRouterManifest?.version;
    // The dev server has no build to compare with.
    if (!running || import.meta.env.DEV) return;

    let checkedAt = Date.now();
    let told = false;

    // Only while the tab is looked at; coming back to it checks when due.
    async function check() {
      if (told || document.visibilityState !== "visible") return;
      if (Date.now() - checkedAt < CHECK_EVERY_MS) return;
      checkedAt = Date.now();
      const published = await publishedVersion().catch(() => undefined);
      if (told || !published || published === running) return;
      told = true;
      toast("사이트가 업데이트되었어요", {
        id: "site-update",
        description: "쓰던 글이 있다면 저장한 뒤 새로고침해 주세요.",
        duration: Number.POSITIVE_INFINITY,
        action: { label: "새로고침", onClick: () => window.location.reload() },
        cancel: { label: "나중에", onClick: () => {} },
      });
    }

    const timer = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  return null;
}
