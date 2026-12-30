import { useEffect, useRef } from "react";
import { useCurrentInstance } from "~/hooks/useCurrentInstance";
import { tabTitle } from "~/lib/site-title";

// The page's head has these from the start (naru/modules/look.ts).
const NAME_ID = "site-name";
const ICONS = [
  { id: "site-icon", rel: "icon" },
  { id: "site-touch-icon", rel: "apple-touch-icon" },
];

/**
 * The site's own name and icon in the browser's tab, once the owner set
 * them (community:setAppearance). Routes go on naming their pages; the
 * site's name is added after, whenever the title changes.
 */
export function SiteIdentity() {
  const { siteTitle, iconImageUrl, lookLoaded } = useCurrentInstance();
  const name = lookLoaded
    ? siteTitle
    : typeof document === "undefined"
      ? null
      : (document.querySelector<HTMLMetaElement>(`#${NAME_ID}`)?.content ??
        null);
  // What the page called itself, and what the tab was given for it.
  const last = useRef<{ page: string; tab: string } | null>(null);

  useEffect(() => {
    const apply = () => {
      const page =
        last.current && document.title === last.current.tab
          ? last.current.page
          : document.title;
      const tab = tabTitle(page, name);
      last.current = { page, tab };
      if (document.title !== tab) document.title = tab;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [name]);

  useEffect(() => {
    if (!lookLoaded) return;
    for (const { id, rel } of ICONS) {
      const existing = document.getElementById(id) as HTMLLinkElement | null;
      if (!iconImageUrl) existing?.remove();
      else if (existing) existing.href = iconImageUrl;
      else {
        const link = document.createElement("link");
        link.id = id;
        link.rel = rel;
        link.href = iconImageUrl;
        document.head.appendChild(link);
      }
    }
  }, [lookLoaded, iconImageUrl]);

  return null;
}
