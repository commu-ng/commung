import type MarkdownIt from "markdown-it";

// The tags the site indexes (hashtagsIn in naru/modules/posts.ts): a `#`
// that starts a word, then letters, digits and underscores.
const HASHTAG = /(^|\s)#([\p{L}\p{N}_]+)/gu;

/** Where a tag leads: the search for it. */
export const hashtagHref = (tag: string) =>
  `/search?q=${encodeURIComponent(`#${tag}`)}`;

/**
 * Makes `#tags` in a post's text links to their search, except inside links
 * and code (code is never a text token).
 */
export function hashtags(md: MarkdownIt) {
  md.core.ruler.after("linkify", "hashtag", (state) => {
    const text = (content: string) => {
      const token = new state.Token("text", "", 0);
      token.content = content;
      return token;
    };
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) continue;
      const out: typeof block.children = [];
      let inLink = 0;
      let previous = "";
      for (const token of block.children) {
        if (token.type === "link_open") inLink++;
        if (token.type === "link_close") inLink--;
        // "**bold**#tag" is no tag: only at a line's start does a token's
        // first character start a word.
        const starts = !previous || previous.endsWith("break");
        previous = token.type;
        if (token.type !== "text" || inLink > 0) {
          out.push(token);
          continue;
        }
        const { content } = token;
        let last = 0;
        for (const match of content.matchAll(HASHTAG)) {
          const lead = match[1] ?? "";
          const tag = match[2] ?? "";
          if (!lead && !starts) continue;
          const at = match.index + lead.length;
          if (at > last) out.push(text(content.slice(last, at)));
          const open = new state.Token("link_open", "a", 1);
          open.attrs = [
            ["href", hashtagHref(tag)],
            ["class", "text-primary hover:text-primary/80 font-medium"],
          ];
          const close = new state.Token("link_close", "a", -1);
          out.push(open, text(`#${tag}`), close);
          last = at + tag.length + 1;
        }
        if (!last) out.push(token);
        else if (last < content.length) out.push(text(content.slice(last)));
      }
      block.children = out;
    }
  });
}
