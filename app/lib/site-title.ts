/** The tab's name until the owner sets the site's own (site_title). */
export const APP_TITLE = "커뮹!";

/** The tab's title for a page the app calls `page`, on a site named `site`. */
export function tabTitle(page: string, site: string | null): string {
  // As the browser reads a title back: runs of spaces become one.
  const name = site?.replace(/\s+/g, " ").trim();
  if (!name) return page;
  return page === APP_TITLE || !page ? name : `${page} · ${name}`;
}
