import assert from "node:assert/strict";
import test from "node:test";
import { as, community, refusal, VISITOR } from "./helpers.mjs";

async function withBadges() {
  const c = await community();
  const make = (name, emoji) => {
    c.site.now += 1;
    return c.site.mutate("badges:create", { name, emoji }, as("m-owner"));
  };
  const set = (badge, args, who = "m-owner") => {
    c.site.now += 1;
    return c.site.mutate(
      "badges:setHolders",
      { badge_id: badge.id, ...args },
      as(who),
    );
  };
  const shown = async () =>
    Object.fromEntries(
      Object.entries(
        await c.site.query("badges:featured", null, as("m-bob")),
      ).map(([id, b]) => [id, b.name]),
    );
  return {
    ...c,
    star: await make("별", "⭐"),
    moon: await make("달", "🌙"),
    set,
    shown,
  };
}

test("the staff make badges and give them; the first one shows by the name", async () => {
  const { site, profiles, star, moon, set, shown } = await withBadges();
  const { alice, bob } = profiles;
  assert.deepEqual(await set(star, { give: [alice, bob] }), { holders: 2 });
  assert.deepEqual(await set(moon, { give: [alice] }), { holders: 1 });
  assert.deepEqual(await shown(), { [alice]: "별", [bob]: "별" });
  assert.deepEqual(
    (
      await site.query("badges:ofProfile", { profile_id: alice }, as("m-bob"))
    ).map((b) => [b.name, b.featured]),
    [
      ["별", true],
      ["달", false],
    ],
  );
  // Giving again changes nothing; taking leaves the others.
  assert.deepEqual(await set(star, { give: [bob], take: [alice] }), {
    holders: 1,
  });
  assert.deepEqual(await shown(), { [bob]: "별" });
  assert.deepEqual(
    (await site.query("badges:admin", null, as("m-owner"))).map((b) => [
      b.name,
      b.profile_ids,
    ]),
    [
      ["별", [bob]],
      ["달", [alice]],
    ],
  );

  const edited = {
    badge_id: star.id,
    name: "샛별",
    emoji: "🌟",
    description: "새벽에",
  };
  await site.mutate("badges:update", edited, as("m-owner"));
  assert.deepEqual(await shown(), { [bob]: "샛별" });
  await site.mutate("badges:remove", { badge_id: star.id }, as("m-owner"));
  assert.deepEqual(await shown(), {});
  assert.equal(await refusal(set(star, { give: [bob] })), "not_found");
});

test("each picks the badge that shows, of their own", async () => {
  const { site, profiles, star, moon, set, shown } = await withBadges();
  const { alice, bob } = profiles;
  await set(star, { give: [alice, bob] });
  await set(moon, { give: [alice] });
  const feature = (profile_id, badge_id, who) =>
    site.mutate("badges:feature", { profile_id, badge_id }, as(who));
  await feature(alice, moon.id, "m-alice");
  assert.deepEqual(await shown(), { [alice]: "달", [bob]: "별" });
  assert.equal(await refusal(feature(alice, star.id, "m-bob")), "not_found");
  assert.equal(await refusal(feature(bob, moon.id, "m-bob")), "not_found");
  await feature(alice, null, "m-alice");
  assert.equal((await shown())[alice], undefined);
});

test("only the staff manage badges, and only members see them", async () => {
  const { site, profiles, star, set } = await withBadges();
  assert.equal(
    await refusal(set(star, { give: [profiles.alice] }, "m-alice")),
    "not_moderator",
  );
  assert.equal(
    await refusal(site.query("badges:admin", null, as("m-alice"))),
    "not_moderator",
  );
  assert.equal(
    await refusal(
      site.mutate("badges:create", { name: "x", emoji: "x" }, as("m-alice")),
    ),
    "not_moderator",
  );
  assert.equal(
    await refusal(site.query("badges:featured", null, VISITOR)),
    "signed_out",
  );
  assert.equal(
    await refusal(
      site.query("badges:ofProfile", { profile_id: profiles.alice }, VISITOR),
    ),
    "signed_out",
  );
});
