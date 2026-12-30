// #tags in a post's text as links to their search (app/lib/markdown-hashtags),
// for the same tags the site indexes.
import assert from "node:assert/strict";
import test from "node:test";
import MarkdownIt from "markdown-it";
import { hashtags } from "../app/lib/markdown-hashtags.ts";

const md = new MarkdownIt({ linkify: true }).use(hashtags);
const tagsIn = (text) =>
  [
    ...md
      .render(text)
      .matchAll(/<a href="\/search\?q=%23([^"]*)"[^>]*>#([^<]*)<\/a>/g),
  ].map((match) => {
    assert.equal(decodeURIComponent(match[1]), match[2]);
    return match[2];
  });

test("tags in a post's text are links to their search", () => {
  assert.deepEqual(tagsIn("#여행 가요 #Rain_1, #끝"), ["여행", "Rain_1", "끝"]);
  assert.deepEqual(tagsIn("첫 줄\n#둘째 줄\n\n- #목록"), ["둘째", "목록"]);
  assert.equal(
    md.render("앞 #여행 뒤").replace(/<[^>]*>/g, ""),
    "앞 #여행 뒤\n",
  );
});

test("what is not a tag stays as it is", () => {
  for (const text of [
    "a#b",
    "**굵게**#태그",
    "# 제목",
    "# ",
    "`#코드`",
    "```\n#코드\n```",
    "[글 #링크](https://example.com)",
    "https://example.com/ #",
    "https://example.com/#hash",
  ])
    assert.deepEqual(tagsIn(text), [], text);
});
