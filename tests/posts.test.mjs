import assert from "node:assert/strict";
import test from "node:test";
import { addProfile, as, community, refusal, VISITOR } from "./helpers.mjs";

const write = (site, member, profile_id, content, extra = {}) =>
  site.mutate("posts:create", { profile_id, content, ...extra }, as(member));

test("members write posts; visitors and non-members cannot", async () => {
  const { site, profiles } = await community();
  assert.equal(
    await refusal(write(site, "m-stranger", profiles.alice, "hi")),
    "not_member",
  );
  assert.equal(
    await refusal(site.mutate("posts:create", { profile_id: profiles.alice, content: "x" }, VISITOR)),
    "signed_out",
  );
  // bob cannot act as alice's profile
  assert.equal(await refusal(write(site, "m-bob", profiles.alice, "hi")), "not_found");
  assert.equal(await refusal(write(site, "m-alice", profiles.alice, "  ")), "empty_post");
  const post = await write(site, "m-alice", profiles.alice, "안녕하세요", {
    content_warning: "스포",
  });
  assert.equal(post.content, "안녕하세요");
  assert.equal(post.content_warning, "스포");
  assert.equal(post.author.username, "alice");
  assert.equal(post.depth, 0);
  assert.deepEqual(post.replies, []);
  assert.match(post.created_at, /^2026-10-16T03:00:00/);
});

test("a muted profile cannot post", async () => {
  const { site, profiles } = await community();
  site.run("UPDATE profiles SET muted_at = ? WHERE id = ?", site.now, profiles.alice);
  assert.equal(await refusal(write(site, "m-alice", profiles.alice, "hi")), "muted");
});

test("the timeline shows root posts with threaded replies, and anyone may read it", async () => {
  const { site, profiles } = await community();
  const root = await write(site, "m-alice", profiles.alice, "root");
  const reply = await write(site, "m-bob", profiles.bob, "reply", { in_reply_to_id: root.id });
  assert.equal(reply.depth, 1);
  assert.equal(reply.root_post_id, root.id);
  site.now += 1000;
  const nested = await write(site, "m-alice", profiles.alice, "nested", { in_reply_to_id: reply.id });
  assert.equal(nested.depth, 2);
  assert.equal(nested.root_post_id, root.id);
  const timeline = await site.query("posts:list", { profile_id: profiles.alice }, VISITOR);
  assert.equal(timeline.data.length, 1);
  assert.equal(timeline.pagination.total_count, undefined);
  const [first] = timeline.data;
  assert.equal(first.reply_count, 2);
  assert.equal(first.replies[0].id, reply.id);
  assert.equal(first.replies[0].replies[0].id, nested.id);
  // Detail: replies and parent thread.
  const detail = await site.query("posts:get", { post_id: nested.id });
  assert.deepEqual(detail.parent_thread.map((p) => p.id), [root.id, reply.id]);
  const replies = await site.query("posts:replies", { post_id: root.id, limit: 1 });
  assert.equal(replies.data[0].id, reply.id);
  assert.equal(replies.pagination.has_more, true);
  const next = await site.query("posts:replies", { post_id: root.id, cursor: replies.pagination.next_cursor });
  assert.deepEqual(next.data.map((p) => p.id), [nested.id]);
});

test("the timeline shows five replies unless show_all_replies, and pages by cursor", async () => {
  const { site, profiles } = await community();
  const root = await write(site, "m-alice", profiles.alice, "root");
  for (let i = 0; i < 7; i++) {
    site.now += 1;
    await write(site, "m-bob", profiles.bob, `r${i}`, { in_reply_to_id: root.id });
  }
  let [post] = (await site.query("posts:list", {})).data;
  assert.equal(post.replies.length, 5);
  assert.equal(post.reply_count, 7);
  assert.equal(post.has_more_replies, true);
  site.run("UPDATE settings SET show_all_replies = 1");
  [post] = (await site.query("posts:list", {})).data;
  assert.equal(post.replies.length, 7);
  assert.equal(post.has_more_replies, false);

  for (let i = 0; i < 3; i++) {
    site.now += 1;
    await write(site, "m-alice", profiles.alice, `p${i}`);
  }
  const first = await site.query("posts:list", { limit: 2 });
  assert.deepEqual(first.data.map((p) => p.content), ["p2", "p1"]);
  const second = await site.query("posts:list", { limit: 2, cursor: first.pagination.next_cursor });
  assert.deepEqual(second.data.map((p) => p.content), ["p0", "root"]);
  assert.equal(second.pagination.has_more, false);
});

test("bump_on_reply orders the timeline by last reply", async () => {
  const { site, profiles } = await community();
  site.run("UPDATE settings SET bump_on_reply = 1");
  const old = await write(site, "m-alice", profiles.alice, "old");
  site.now += 1000;
  await write(site, "m-alice", profiles.alice, "new");
  site.now += 1000;
  await write(site, "m-bob", profiles.bob, "bump", { in_reply_to_id: old.id });
  const timeline = await site.query("posts:list", { limit: 1 });
  assert.equal(timeline.data[0].content, "old");
  const rest = await site.query("posts:list", { limit: 1, cursor: timeline.pagination.next_cursor });
  assert.equal(rest.data[0].content, "new");
});

test("replies and mentions notify, in rows and in the Naru app, but never yourself", async () => {
  const { site, profiles } = await community({ members: ["alice", "bob", "carol"] });
  const root = await write(site, "m-alice", profiles.alice, "hello @bob");
  assert.deepEqual(site.notifications, [
    {
      members: ["m-bob"],
      title: "ALICE님이 회원님을 언급했습니다",
      body: "hello @bob",
      path: `/@alice/${root.id}`,
    },
  ]);
  site.notifications.length = 0;
  // A reply mentioning the parent's author and carol: alice gets one reply
  // notification only; carol a mention; bob (the writer) nothing.
  const reply = await write(site, "m-bob", profiles.bob, "@alice @carol @bob 봐요", {
    in_reply_to_id: root.id,
  });
  const rows = site.rows(
    "SELECT type, recipient_id, title, message FROM notifications WHERE post_id = ? ORDER BY type",
    reply.id,
  );
  assert.deepEqual(
    rows.map((r) => [r.type, r.recipient_id]),
    [
      ["mention", profiles.carol],
      ["reply", profiles.alice],
    ],
  );
  assert.equal(rows[1].message, "BOB님이 답글을 작성했습니다");
  assert.deepEqual(
    site.notifications.map((n) => [n.title, n.members]),
    [
      ["새로운 답글", ["m-alice"]],
      ["BOB님이 회원님을 언급했습니다", ["m-carol"]],
    ],
  );
  assert.equal(site.rows("SELECT count(*) AS n FROM mentions WHERE post_id = ?", reply.id)[0].n, 2);
});

test("only staff schedule posts; scheduled posts stay hidden until due, then publish", async () => {
  const { site, profiles } = await community();
  const at = new Date(site.now + 3600000).toISOString();
  assert.equal(
    await refusal(write(site, "m-alice", profiles.alice, "later", { scheduled_at: at })),
    "not_moderator",
  );
  assert.equal(
    await refusal(write(site, "m-owner", profiles.owner, "past", { scheduled_at: new Date(site.now - 1).toISOString() })),
    "scheduled_in_past",
  );
  const post = await write(site, "m-owner", profiles.owner, "later @alice", { scheduled_at: at });
  assert.equal(site.notifications.length, 0);
  assert.equal((await site.query("posts:list", {})).data.length, 0);
  assert.equal(await refusal(site.query("posts:get", { post_id: post.id })), "not_found");
  const scheduled = await site.query("posts:scheduled", { profile_id: profiles.owner }, as("m-owner"));
  assert.equal(scheduled.data[0].id, post.id);
  assert.equal(scheduled.data[0].scheduled_at, at);
  assert.equal(await refusal(site.query("posts:scheduled", { profile_id: profiles.owner }, as("m-alice"))), "not_found");

  site.now += 3600000;
  // Due: visible to readers before any mutation marks it.
  assert.equal((await site.query("posts:list", {})).data[0].id, post.id);
  assert.equal((await site.query("posts:scheduled", { profile_id: profiles.owner }, as("m-owner"))).data.length, 0);
  // The next posts mutation publishes it and sends its mentions.
  await write(site, "m-bob", profiles.bob, "something");
  assert.equal(site.rows("SELECT published_at FROM posts WHERE id = ?", post.id)[0].published_at, site.now - 3600000 + 3600000);
  assert.deepEqual(site.notifications.map((n) => n.members), [["m-alice"]]);
});

test("posts:latest changes with new posts, deletions and scheduled publishes, from index ends", async () => {
  const { site, profiles } = await community();
  const head = () => site.query("posts:latest", null, as("m-alice"));
  const root = await write(site, "m-alice", profiles.alice, "root");
  const first = await head();
  assert.equal(first.top_id, root.id);
  assert.deepEqual(await head(), first);

  site.now += 1000;
  await write(site, "m-bob", profiles.bob, "reply", { in_reply_to_id: root.id });
  const replied = await head();
  assert.equal(replied.top_id, root.id);
  assert.notDeepEqual(replied, first);

  site.now += 1000;
  const other = await write(site, "m-bob", profiles.bob, "other");
  await site.mutate("posts:remove", { post_id: other.id, profile_id: profiles.bob }, as("m-bob"));
  const removed = await head();
  assert.equal(removed.top_id, root.id);
  assert.equal(removed.deleted_at, new Date(site.now).toISOString());

  // Published at its own time, older than the newest post.
  const at = new Date(site.now + 60000).toISOString();
  await write(site, "m-owner", profiles.owner, "later", { scheduled_at: at });
  site.now += 120000;
  await write(site, "m-bob", profiles.bob, "after", { in_reply_to_id: root.id });
  assert.equal((await head()).scheduled_published_at, at);

  // Each part reads an index's end, never the table: it runs again after
  // every write to posts, for every open home page.
  const plan = site
    .rows(`EXPLAIN QUERY PLAN SELECT (SELECT max(published_at) FROM posts),
      (SELECT scheduled_at FROM posts WHERE scheduled_at IS NOT NULL AND published_at IS NOT NULL
        ORDER BY scheduled_at DESC LIMIT 1),
      (SELECT max(deleted_at) FROM posts WHERE deleted_at IS NOT NULL)`)
    .map((row) => row.detail);
  assert.deepEqual(
    plan.filter((detail) => /posts/.test(detail)),
    [
      "SEARCH posts USING COVERING INDEX posts_published",
      "SEARCH posts USING INDEX posts_scheduled (scheduled_at>?)",
      "SEARCH posts USING COVERING INDEX posts_deleted (deleted_at>?)",
    ],
  );
});

test("posts_deleted holds only deleted posts, so live-post reads keep their own indexes", async () => {
  const { site, profiles } = await community();
  await write(site, "m-alice", profiles.alice, "a");
  const plan = (sql) => site.rows(`EXPLAIN QUERY PLAN ${sql}`).map((row) => row.detail).join(" | ");
  assert.doesNotMatch(
    plan("SELECT id FROM posts p WHERE p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 5"),
    /posts_deleted/,
  );
  // posts:scheduled reads the unpublished posts (posts_due or
  // posts_published), a few, never every post the author wrote.
  const scheduled = plan(`SELECT p.* FROM posts p WHERE +p.author_id = 'x' AND p.deleted_at IS NULL
      AND p.published_at IS NULL AND p.scheduled_at > 0 ORDER BY p.id DESC LIMIT 21`);
  assert.match(scheduled, /SEARCH p USING INDEX posts_(due|published)/);
  assert.doesNotMatch(scheduled, /posts_author/);
});

test("only the owner writes announcements; they are listed", async () => {
  const { site, profiles } = await community();
  assert.equal(
    await refusal(write(site, "m-alice", profiles.alice, "공지", { announcement: true })),
    "not_owner",
  );
  const post = await write(site, "m-owner", profiles.owner, "공지", { announcement: true });
  assert.equal(post.announcement, true);
  const list = await site.query("posts:announcements", {}, VISITOR);
  assert.deepEqual(list.map((p) => p.id), [post.id]);
});

test("images are the writer's own uploads, in order", async () => {
  const { site, profiles } = await community();
  const register = async (member, name) => {
    site.upload({ member, name, type: "image/png" });
    const [{ id }] = site.rows("SELECT id FROM _naru_uploads ORDER BY rowid DESC LIMIT 1");
    return (await site.mutate("images:register", { upload_id: id, width: 4, height: 3 }, as(member))).id;
  };
  const a = await register("m-alice", "a.png");
  const b = await register("m-alice", "b.png");
  const theirs = await register("m-bob", "c.png");
  assert.equal(
    await refusal(write(site, "m-alice", profiles.alice, "", { image_ids: [theirs] })),
    "invalid_image",
  );
  const post = await write(site, "m-alice", profiles.alice, "", { image_ids: [b, a] });
  assert.deepEqual(post.images.map((i) => i.filename), ["b.png", "a.png"]);
});

test("editing keeps history, only by the author; search follows the edit", async () => {
  const { site, profiles } = await community();
  const post = await write(site, "m-alice", profiles.alice, "첫번째 내용 #태그");
  assert.equal(
    await refusal(site.mutate("posts:update", { post_id: post.id, profile_id: profiles.bob, content: "x" }, as("m-bob"))),
    "not_author",
  );
  const search = (q) => site.query("posts:search", { q }, as("m-bob"));
  assert.equal((await search("첫번째")).data.length, 1);
  assert.equal((await search("#태그")).data.length, 1);
  site.now += 1000;
  const updated = await site.mutate(
    "posts:update",
    { post_id: post.id, profile_id: profiles.alice, content: "고친 내용" },
    as("m-alice"),
  );
  assert.equal(updated.content, "고친 내용");
  assert.equal((await search("첫번째")).data.length, 0);
  assert.equal((await search("고친 내")).data.length, 1);
  assert.equal((await search("고친")).data.length, 1); // two characters: LIKE
  assert.equal((await search("#태그")).data.length, 0);
  const history = await site.query("posts:history", { post_id: post.id });
  assert.equal(history.length, 1);
  assert.equal(history[0].content, "첫번째 내용 #태그");
  assert.equal(history[0].edited_by.username, "alice");
  assert.equal(await refusal(site.query("posts:search", { q: "고친" }, VISITOR)), "signed_out");
  assert.deepEqual(await site.query("search:hashtags", { q: "태" }, as("m-bob")), []);
});

test("search finds replies too, each with what it answers", async () => {
  const { site, profiles } = await community();
  const root = await write(site, "m-alice", profiles.alice, "여행 이야기");
  site.now += 1000;
  const reply = await write(site, "m-bob", profiles.bob, "바다로 가요", { in_reply_to_id: root.id });
  const found = await site.query("posts:search", { q: "바다로" }, as("m-alice"));
  assert.deepEqual(found.data.map((p) => p.id), [reply.id]);
  assert.equal(found.data[0].parent_summary.id, root.id);
  assert.equal(found.data[0].parent_summary.author.username, "alice");
  assert.equal(found.pagination.total_count, 1);
  const [post] = (await site.query("posts:search", { q: "여행" }, as("m-bob"))).data;
  assert.equal(post.id, root.id);
  assert.equal(post.parent_summary, null);
});

test("hashtags are suggested to members, from posts everyone sees", async () => {
  const { site, profiles } = await community();
  const tags = (q, who = as("m-bob")) => site.query("search:hashtags", { q }, who);
  const at = new Date(site.now + 3600000).toISOString();
  await write(site, "m-owner", profiles.owner, "#비밀행사 준비", { scheduled_at: at });
  const gone = await write(site, "m-alice", profiles.alice, "#비밀번호");
  await site.mutate("posts:remove", { post_id: gone.id, profile_id: profiles.alice }, as("m-alice"));
  assert.equal(await refusal(tags("비밀", VISITOR)), "signed_out");
  assert.deepEqual(await tags("비밀"), []);
  site.now += 3600000;
  assert.deepEqual((await tags("비밀")).map((t) => t.tag), ["비밀행사"]);

  // By how many posts carry them; from one character on, or the most used.
  await write(site, "m-alice", profiles.alice, "#비 #Rain");
  await write(site, "m-bob", profiles.bob, "비 온다 #비");
  assert.deepEqual((await tags("#비")).map((t) => [t.tag, t.count]), [["비", 2], ["비밀행사", 1]]);
  assert.deepEqual(await tags("#"), []);
  const popular = (args, who) => site.query("search:popularHashtags", args, who);
  assert.deepEqual((await popular({ limit: 2 }, as("m-bob"))).map((t) => t.tag), ["비", "rain"]);
  assert.equal(await refusal(popular({}, VISITOR)), "signed_out");
});

test("search keeps to one profile's, or to posts or replies", async () => {
  const { site, profiles } = await community();
  const next = (...args) => {
    site.now += 1000;
    return write(site, ...args);
  };
  const root = await next("m-alice", profiles.alice, "바다로 가요 #여행");
  const reply = await next("m-bob", profiles.bob, "바다로 좋아요", { in_reply_to_id: root.id });
  const other = await next("m-bob", profiles.bob, "산으로 100%");
  const found = async (q, kind) => {
    const { data, pagination } = await site.query("posts:search", { q, kind }, as("m-alice"));
    assert.equal(pagination.total_count, data.length);
    return data.map((p) => p.id);
  };
  assert.deepEqual(await found("바다로"), [reply.id, root.id]);
  assert.deepEqual(await found("바다로", "posts"), [root.id]);
  assert.deepEqual(await found("바다로", "replies"), [reply.id]);
  assert.deepEqual(await found("@bob"), [other.id, reply.id]);
  assert.deepEqual(await found("@BOB 바다로"), [reply.id]);
  assert.deepEqual(await found("@bob 산"), [other.id]);
  assert.deepEqual(await found("@bob %"), [other.id]);
  assert.deepEqual(await found("@alice #여행"), [root.id]);
  assert.deepEqual(await found("@bob #여행"), []);
  assert.deepEqual(await found("@nobody 바다로"), []);
});

test("a scheduled post is edited once it is published, not while it waits", async () => {
  const { site, profiles } = await community();
  const at = new Date(site.now + 3600000).toISOString();
  const post = await write(site, "m-owner", profiles.owner, "오타", { scheduled_at: at });
  const edit = () =>
    site.mutate("posts:update", { post_id: post.id, profile_id: profiles.owner, content: "고침" }, as("m-owner"));
  assert.equal(await refusal(edit()), "not_found");
  site.now += 3600000;
  assert.equal((await edit()).content, "고침");
  assert.equal((await site.query("posts:history", { post_id: post.id }))[0].content, "오타");
});

test("authors delete their posts; moderators delete others' and it is logged", async () => {
  const { site, profiles } = await community({ members: ["alice", "bob", "mod"] });
  site.run("UPDATE members SET role = 'moderator' WHERE member = 'm-mod'");
  const post = await write(site, "m-alice", profiles.alice, "삭제될 글");
  assert.equal(
    await refusal(site.mutate("posts:remove", { post_id: post.id, profile_id: profiles.bob }, as("m-bob"))),
    "not_allowed",
  );
  const removed = await site.mutate("posts:remove", { post_id: post.id, profile_id: profiles.mod }, as("m-mod"));
  assert.deepEqual(removed, { id: post.id, deleted: true });
  const [log] = site.rows("SELECT * FROM moderation_log");
  assert.equal(log.action, "delete_post");
  assert.equal(log.moderator, profiles.mod);
  assert.equal(log.target_post_id, post.id);
  assert.equal(log.description, '@alice의 게시물을 삭제했습니다: "삭제될 글"');
  assert.equal(site.rows("SELECT count(*) AS n FROM posts_search")[0].n, 0);
  const own = await write(site, "m-bob", profiles.bob, "mine");
  await site.mutate("posts:remove", { post_id: own.id, profile_id: profiles.bob }, as("m-bob"));
  assert.equal(site.rows("SELECT count(*) AS n FROM moderation_log")[0].n, 1);
});

test("reactions notify the author once; bookmarks list with the viewer", async () => {
  const { site, profiles } = await community();
  const post = await write(site, "m-alice", profiles.alice, "글");
  site.notifications.length = 0;
  const react = { post_id: post.id, profile_id: profiles.bob, emoji: "👍" };
  const result = await site.mutate("posts:react", react, as("m-bob"));
  assert.equal(result.emoji, "👍");
  assert.equal(await refusal(site.mutate("posts:react", react, as("m-bob"))), "already_reacted");
  assert.deepEqual(site.notifications, [
    {
      members: ["m-alice"],
      title: "새로운 반응",
      body: "BOB님이 게시물에 👍 반응을 남겼습니다",
      path: `/@alice/${post.id}`,
    },
  ]);
  let [shown] = (await site.query("posts:list", {})).data;
  assert.deepEqual(shown.reactions, [
    { emoji: "👍", user: { id: profiles.bob, username: "bob", name: "BOB" } },
  ]);
  await site.mutate("posts:unreact", react, as("m-bob"));
  assert.equal(await refusal(site.mutate("posts:unreact", react, as("m-bob"))), "not_found");

  const mark = { post_id: post.id, profile_id: profiles.bob };
  await site.mutate("posts:bookmark", mark, as("m-bob"));
  assert.equal(await refusal(site.mutate("posts:bookmark", mark, as("m-bob"))), "already_bookmarked");
  [shown] = (await site.query("posts:list", { profile_id: profiles.bob }, as("m-bob"))).data;
  assert.equal(shown.is_bookmarked, true);
  // Naming someone else's profile shows no bookmarks.
  [shown] = (await site.query("posts:list", { profile_id: profiles.bob }, as("m-alice"))).data;
  assert.equal(shown.is_bookmarked, false);
  const marks = await site.query("posts:bookmarks", { profile_id: profiles.bob }, as("m-bob"));
  assert.equal(marks.data[0].id, post.id);
  assert.equal(marks.data[0].is_bookmarked, true);
  await site.mutate("posts:unbookmark", mark, as("m-bob"));
  assert.equal((await site.query("posts:bookmarks", { profile_id: profiles.bob }, as("m-bob"))).data.length, 0);
});

test("reactions are refused once the community has ended", async () => {
  const { site, profiles } = await community();
  const post = await write(site, "m-alice", profiles.alice, "글");
  site.now += 40 * 86400000;
  assert.equal(
    await refusal(site.mutate("posts:react", { post_id: post.id, profile_id: profiles.bob, emoji: "👍" }, as("m-bob"))),
    "community_ended",
  );
  assert.equal(await refusal(write(site, "m-alice", profiles.alice, "늦음")), "community_ended");
});

test("a profile's page lists pinned posts first, at most three pinned", async () => {
  const { site, profiles } = await community();
  const posts = [];
  for (let i = 0; i < 5; i++) {
    site.now += 1;
    posts.push(await write(site, "m-alice", profiles.alice, `p${i}`));
  }
  const pin = (post, member = "m-alice", profile_id = profiles.alice) =>
    site.mutate("posts:pin", { post_id: post.id, profile_id }, as(member));
  assert.equal(await refusal(pin(posts[0], "m-bob", profiles.bob)), "not_author");
  await pin(posts[0]);
  await pin(posts[1]);
  await pin(posts[2]);
  assert.equal(await refusal(pin(posts[3])), "too_many_pinned");
  assert.equal(await refusal(pin(posts[0])), "already_pinned");
  await site.mutate("posts:unpin", { post_id: posts[2].id, profile_id: profiles.alice }, as("m-alice"));

  // A millisecond later: posts in one millisecond are ordered by their random ID bits.
  site.now += 1;
  const reply = await write(site, "m-alice", profiles.alice, "a reply", { in_reply_to_id: posts[4].id });
  const pages = [];
  let cursor;
  do {
    const page = await site.query("posts:byProfile", { username: "@alice", limit: 2, cursor });
    pages.push(...page.data);
    cursor = page.pagination.next_cursor;
    if (!page.pagination.has_more) break;
  } while (cursor);
  assert.deepEqual(
    pages.map((p) => p.content),
    ["p1", "p0", "a reply", "p4", "p3", "p2"],
  );
  const replyShown = pages.find((p) => p.id === reply.id);
  assert.equal(replyShown.parent_summary.content_excerpt, "p4");
  assert.equal(await refusal(site.query("posts:byProfile", { username: "nobody" })), "not_found");
});

test("reports are kept and sent to the staff", async () => {
  const { site, profiles } = await community();
  const post = await write(site, "m-alice", profiles.alice, "신고할 글");
  site.notifications.length = 0;
  const result = await site.mutate(
    "posts:report",
    { post_id: post.id, profile_id: profiles.bob, reason: "스팸" },
    as("m-bob"),
  );
  assert.deepEqual(result, { success: true });
  assert.equal(site.rows("SELECT reason FROM post_reports")[0].reason, "스팸");
  assert.deepEqual(site.notifications.map((n) => n.members), [["m-owner"]]);
});

test("a shared profile's other owner hears of replies to it", async () => {
  const { site, profiles } = await community();
  site.run(
    "INSERT INTO profile_owners (profile_id, member, role, created_at, created_by) VALUES (?, 'm-bob', 'admin', ?, 'm-alice')",
    profiles.alice,
    site.now,
  );
  addProfile(site, "m-bob", "bobby", { primary: false });
  const post = await write(site, "m-alice", profiles.alice, "shared");
  site.notifications.length = 0;
  await write(site, "m-bob", profiles.bob, "reply", { in_reply_to_id: post.id });
  // bob wrote it, so only alice is notified though bob also owns the profile.
  assert.deepEqual(site.notifications.map((n) => n.members), [["m-alice"]]);
});

test("the posts tab: posts alone, newest first, whatever bumps", async () => {
  const { site, profiles } = await community();
  site.run("UPDATE settings SET bump_on_reply = 1");
  const write = async (who, content, parent) => {
    site.now += 1000;
    return site.mutate(
      "posts:create",
      { profile_id: profiles[who], content, ...(parent && { in_reply_to_id: parent.id }) },
      as(`m-${who}`),
    );
  };
  const first = await write("alice", "첫 글");
  const second = await write("alice", "둘째 글");
  await write("bob", "답글", first);
  const list = (args) =>
    site.query("posts:list", { profile_id: profiles.alice, ...args }, as("m-alice"));
  assert.deepEqual((await list()).data.map((p) => p.id), [first.id, second.id]);
  const roots = await list({ roots_only: true });
  assert.deepEqual(roots.data.map((p) => p.id), [second.id, first.id]);
  assert.deepEqual(roots.data[1].replies, []);
  assert.equal(roots.data[1].reply_count, 1);
  const page = await list({ roots_only: true, limit: 1 });
  const next = await list({ roots_only: true, limit: 1, cursor: page.pagination.next_cursor });
  assert.deepEqual(next.data.map((p) => p.id), [first.id]);
});

test("the home page's bar: the newest announcement, for members", async () => {
  const { site, profiles } = await community();
  const latest = (who = as("m-alice")) => site.query("posts:latestAnnouncement", null, who);
  assert.equal(await latest(), null);
  assert.equal(await refusal(latest(VISITOR)), "signed_out");
  const announce = async (args) => {
    site.now += 1000;
    return site.mutate(
      "posts:create",
      { profile_id: profiles.owner, announcement: true, ...args },
      as("m-owner"),
    );
  };
  await announce({ content: "첫 공지" });
  const second = await announce({ content: "# 둘째 공지" });
  let bar = await latest();
  assert.equal(bar.id, second.id);
  assert.equal(bar.username, "owner");
  assert.equal(bar.text, "# 둘째 공지");
  assert.equal(bar.count, 2);
  // A warning stands in for what it covers.
  await announce({ content: "비밀", content_warning: "스포일러" });
  bar = await latest();
  assert.equal(bar.text, "스포일러");
  // One waiting for its time is not out yet.
  await announce({
    content: "예약 공지",
    scheduled_at: new Date(site.now + 3600_000).toISOString(),
  });
  assert.equal((await latest()).text, "스포일러");
  site.now += 3600_001;
  bar = await latest();
  assert.equal(bar.text, "예약 공지");
  assert.equal(bar.count, 4);
});
